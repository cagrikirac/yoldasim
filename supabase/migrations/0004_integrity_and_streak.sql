-- FAZ 2: veri bütünlüğü, yetkilendirme ve seri işlemenin sağlamlaştırılması.
-- Mevcut tablolar korunur; sadece eksik kısıtlar, durumlar ve fonksiyonlar eklenir/güncellenir.

-- ------------------------------------------------------------- 1) hedef durumları
-- open -> active, closed -> archived; paused ve completed eklenir.
alter table public.goals drop constraint goals_status_check;
update public.goals set status = 'active' where status = 'open';
update public.goals set status = 'archived' where status = 'closed';
alter table public.goals add constraint goals_status_check
  check (status in ('active', 'matched', 'paused', 'completed', 'archived'));
alter table public.goals alter column status set default 'active';
alter table public.goals add column if not exists completed_at timestamptz;

drop index if exists public.goals_open_idx;
create index goals_active_idx on public.goals (category_id) where status = 'active';

-- ortaklık kapanış bilgileri
alter table public.partnerships
  add column if not exists ended_at timestamptz,
  add column if not exists ended_by uuid references public.profiles (id) on delete set null,
  add column if not exists end_reason text;

create index if not exists blocks_blocked_idx on public.blocks (blocked_id);

-- ------------------------------------------------------------- 2) yardımcılar
create or replace function public.is_active_member(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.partnerships
    where id = pid and status = 'active' and auth.uid() in (user_a, user_b)
  )
$$;

-- Ortaklığın iki üyesi arasında (herhangi yönde) engel var mı? Sadece çağıran üye ise cevap verir.
create or replace function public.partnership_blocked(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.partnerships p
    join public.blocks b
      on (b.blocker_id = p.user_a and b.blocked_id = p.user_b)
      or (b.blocker_id = p.user_b and b.blocked_id = p.user_a)
    where p.id = pid and auth.uid() in (p.user_a, p.user_b)
  )
$$;

-- ------------------------------------------------------------- 3) RLS güncellemeleri
drop policy "açık hedefler ve kendi hedeflerin görünür" on public.goals;
create policy "aktif hedefler ve kendi hedeflerin görünür" on public.goals
  for select to authenticated using (
    user_id = auth.uid()
    or (status = 'active' and not public.is_blocked_pair(auth.uid(), user_id))
  );

-- Engellenen ya da engelleyen kişinin profili de görünmez.
drop policy "profiller giriş yapanlara açık" on public.profiles;
create policy "profiller (engel çiftleri hariç) açık" on public.profiles
  for select to authenticated using (id = auth.uid() or not public.is_blocked_pair(auth.uid(), id));

-- Mesajlar: sadece üyeler, engel yokken okur; sadece aktif ortaklıkta ve engel yokken yazar.
drop policy "mesajlar sadece üyelere görünür" on public.messages;
drop policy "üye kendi adına mesaj yazar" on public.messages;
create policy "mesajlar sadece üyelere görünür" on public.messages
  for select to authenticated using (public.is_member(partnership_id) and not public.partnership_blocked(partnership_id));
create policy "üye kendi adına mesaj yazar" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid()
    and public.is_active_member(partnership_id)
    and not public.partnership_blocked(partnership_id)
  );

-- ------------------------------------------------------------- 4) yinelenen kayıtları engelle
-- Aynı hedeften aynı kişiye aynı anda tek bekleyen istek.
create unique index partner_requests_pending_person
  on public.partner_requests (from_goal, to_user) where status = 'pending';

-- Bir hedef aynı anda yalnızca bir aktif ortaklıkta olabilir (goal_a/goal_b çapraz durumu dahil).
create or replace function public.partnerships_guard() returns trigger
language plpgsql as $$
begin
  if exists (
    select 1 from public.partnerships p
    where p.status = 'active'
      and (p.goal_a in (new.goal_a, new.goal_b) or p.goal_b in (new.goal_a, new.goal_b))
  ) then
    raise exception 'Bu hedef zaten aktif bir ortaklıkta';
  end if;
  return new;
end $$;
create trigger partnerships_before_insert before insert on public.partnerships
  for each row execute function public.partnerships_guard();

-- ------------------------------------------------------------- 5) istek akışı
create or replace function public.send_request(p_from_goal uuid, p_to_goal uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_from public.goals;
  v_to public.goals;
  v_id uuid;
begin
  select * into v_from from goals where id = p_from_goal and user_id = auth.uid() and status = 'active';
  select * into v_to from goals where id = p_to_goal and status = 'active';
  if v_from.id is null or v_to.id is null then raise exception 'Hedef bulunamadı ya da artık müsait değil'; end if;
  if v_from.user_id = v_to.user_id then raise exception 'Kendine istek gönderemezsin'; end if;
  if v_from.category_id <> v_to.category_id then raise exception 'Hedefler aynı kategoride olmalı'; end if;
  if public.is_blocked_pair(auth.uid(), v_to.user_id) then raise exception 'İstek gönderilemiyor'; end if;

  if exists (
    select 1 from partner_requests
    where status = 'pending'
      and ((from_goal = p_from_goal and to_goal = p_to_goal) or (from_goal = p_to_goal and to_goal = p_from_goal))
  ) then raise exception 'Bu hedefler için zaten bekleyen bir istek var'; end if;

  if exists (select 1 from partner_requests where from_goal = p_from_goal and to_user = v_to.user_id and status = 'pending') then
    raise exception 'Bu kişiye zaten istek gönderdin';
  end if;

  -- basit kötüye kullanım sınırı
  if (select count(*) from partner_requests where from_user = auth.uid() and status = 'pending') >= 20 then
    raise exception 'Çok fazla bekleyen isteğin var. Biraz bekle';
  end if;

  insert into partner_requests (from_goal, to_goal, from_user, to_user)
  values (p_from_goal, p_to_goal, v_from.user_id, v_to.user_id)
  returning id into v_id;
  return v_id;
end $$;

-- İsteği kabul et. İki hedef de hâlâ aktif değilse istek reddedilmiş sayılır ve NULL döner.
create or replace function public.accept_request(p_request uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r public.partner_requests;
  gf public.goals;
  gt public.goals;
  v_id uuid;
begin
  select * into r from partner_requests where id = p_request and to_user = auth.uid() and status = 'pending' for update;
  if r.id is null then raise exception 'İstek bulunamadı'; end if;

  perform 1 from goals where id in (r.from_goal, r.to_goal) order by id for update;
  select * into gf from goals where id = r.from_goal;
  select * into gt from goals where id = r.to_goal;

  if gf.status <> 'active' or gt.status <> 'active' or public.is_blocked_pair(r.from_user, r.to_user) then
    update partner_requests set status = 'declined' where id = r.id;
    return null;
  end if;

  update partner_requests set status = 'accepted' where id = r.id;
  update goals set status = 'matched' where id in (r.from_goal, r.to_goal);
  update partner_requests set status = 'declined'
    where status = 'pending' and id <> r.id
      and (from_goal in (r.from_goal, r.to_goal) or to_goal in (r.from_goal, r.to_goal));

  insert into partnerships (user_a, user_b, goal_a, goal_b, category_id, title)
  values (r.from_user, r.to_user, r.from_goal, r.to_goal, gt.category_id, gt.title)
  returning id into v_id;
  return v_id;
end $$;

-- ------------------------------------------------------------- 6) check-in
create or replace function public.check_in(p_partnership uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  p public.partnerships;
  v_goal uuid;
  v_rows int;
begin
  select * into p from partnerships where id = p_partnership;
  if p.id is null or auth.uid() not in (p.user_a, p.user_b) then raise exception 'Yetkin yok'; end if;
  if p.status <> 'active' then raise exception 'Ortaklık aktif değil'; end if;
  if public.partnership_blocked(p.id) then raise exception 'Yetkin yok'; end if;

  v_goal := case when auth.uid() = p.user_a then p.goal_a else p.goal_b end;
  if not exists (select 1 from goals where id = v_goal and user_id = auth.uid() and status = 'matched') then
    raise exception 'Bu ortaklığın hedefi artık aktif değil';
  end if;

  insert into check_ins (partnership_id, user_id, note)
  values (p_partnership, auth.uid(), p_note)
  on conflict (partnership_id, user_id, day) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    update partnerships set total_check_ins = total_check_ins + 1 where id = p_partnership;
  end if;
end $$;

-- ------------------------------------------------------------- 7) gün kapanışı (idempotent)
-- Tek ortaklığı verilen güne kadar işler. last_settled_day ilerlediği için aynı gün ikinci kez işlenmez.
-- Kurallar src/lib/streak.ts içindeki settleDay ile birebir aynıdır.
create or replace function public.settle_partnership(p_id uuid, p_through date) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  p public.partnerships;
  d date;
  created_day date;
  a_done boolean; b_done boolean; any_done boolean;
  run_a int; run_b int; from_a int; from_b int; both_run int;
  broken boolean;
  changed boolean := false;
begin
  select * into p from partnerships where id = p_id and status = 'active' for update;
  if p.id is null then return false; end if;

  created_day := (p.created_at at time zone 'utc')::date;
  d := p.last_settled_day + 1;

  while d <= p_through loop
    a_done := exists (select 1 from check_ins where partnership_id = p.id and user_id = p.user_a and day = d);
    b_done := exists (select 1 from check_ins where partnership_id = p.id and user_id = p.user_b and day = d);
    any_done := a_done or b_done;
    changed := true;

    -- Kuruluş günü kimse check-in yapmadıysa gün sayılmaz (ortaklık günün ortasında kurulmuş olabilir).
    if d = created_day and not any_done then
      d := d + 1;
      continue;
    end if;

    if a_done then run_a := 0; from_a := 0;
    else run_a := p.miss_run_a + 1; from_a := case when p.miss_run_a = 0 then p.streak else p.carry_from_a end;
    end if;
    if b_done then run_b := 0; from_b := 0;
    else run_b := p.miss_run_b + 1; from_b := case when p.miss_run_b = 0 then p.streak else p.carry_from_b end;
    end if;
    both_run := case when any_done then 0 else p.both_miss_run + 1 end;

    broken := both_run >= 2
      or (run_a > 0 and run_a >= case when from_a >= 5 then 7 else 3 end)
      or (run_b > 0 and run_b >= case when from_b >= 5 then 7 else 3 end);

    if broken then
      p.streak := 0; p.both_miss_run := 0;
      p.miss_run_a := 0; p.miss_run_b := 0; p.carry_from_a := 0; p.carry_from_b := 0;
    else
      if any_done then p.streak := p.streak + 1; end if;
      p.best_streak := greatest(p.best_streak, p.streak);
      p.both_miss_run := both_run;
      p.miss_run_a := run_a; p.miss_run_b := run_b;
      p.carry_from_a := from_a; p.carry_from_b := from_b;
    end if;
    d := d + 1;
  end loop;

  if changed then
    update partnerships set
      streak = p.streak, best_streak = p.best_streak, both_miss_run = p.both_miss_run,
      miss_run_a = p.miss_run_a, miss_run_b = p.miss_run_b,
      carry_from_a = p.carry_from_a, carry_from_b = p.carry_from_b,
      last_settled_day = p_through
    where id = p.id;
  end if;
  return changed;
end $$;

-- Cron tarafından çağrılır. Bir ortaklıktaki hata diğerlerini durdurmaz; tekrar çalıştırmak güvenlidir.
drop function public.settle_all();
create function public.settle_all() returns int
language plpgsql security definer set search_path = public as $$
declare
  yesterday date := public.current_day() - 1;
  v_id uuid;
  n int := 0;
begin
  for v_id in
    select id from partnerships where status = 'active' and last_settled_day < yesterday order by id
  loop
    begin
      if public.settle_partnership(v_id, yesterday) then n := n + 1; end if;
    exception when others then
      raise warning 'settle_partnership % başarısız: %', v_id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------- 8) ortaklığı kapatma ve engelleme
-- Önce biten günleri işler (istatistikler güncel kalsın), sonra ortaklığı bitirir; hedefler tekrar aktif olur.
create or replace function public.end_partnership_internal(p_id uuid, p_by uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.partnerships;
begin
  perform public.settle_partnership(p_id, public.current_day() - 1);
  update partnerships
    set status = 'ended', ended_at = now(), ended_by = p_by, end_reason = p_reason
    where id = p_id and status = 'active'
    returning * into p;
  if p.id is null then return; end if;
  update goals set status = 'active' where id in (p.goal_a, p.goal_b) and status = 'matched';
end $$;

-- Engelleme ne yolla yapılırsa yapılsın mevcut ortaklık biter ve bekleyen istekler reddedilir.
create or replace function public.blocks_end_partnerships() returns trigger
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  for v in
    select id from partnerships
    where status = 'active'
      and ((user_a = new.blocker_id and user_b = new.blocked_id) or (user_a = new.blocked_id and user_b = new.blocker_id))
  loop
    perform public.end_partnership_internal(v, new.blocker_id, 'blocked');
  end loop;
  update partner_requests set status = 'declined'
    where status = 'pending'
      and ((from_user = new.blocker_id and to_user = new.blocked_id) or (from_user = new.blocked_id and to_user = new.blocker_id));
  return new;
end $$;
create trigger blocks_after_insert after insert on public.blocks
  for each row execute function public.blocks_end_partnerships();

-- ------------------------------------------------------------- 9) yetkiler
-- Fonksiyonlar varsayılan olarak herkese açık yaratılır; sadece gerekenler giriş yapmış kullanıcıya verilir.
revoke execute on function
  public.is_active_member(uuid),
  public.partnership_blocked(uuid),
  public.send_request(uuid, uuid),
  public.accept_request(uuid),
  public.check_in(uuid, text),
  public.settle_partnership(uuid, date),
  public.settle_all(),
  public.end_partnership_internal(uuid, uuid, text)
from public, anon, authenticated;

grant execute on function
  public.is_active_member(uuid),
  public.partnership_blocked(uuid),
  public.send_request(uuid, uuid),
  public.accept_request(uuid),
  public.check_in(uuid, text)
to authenticated;
