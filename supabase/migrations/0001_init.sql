-- Yoldaşım: temel şema, güvenlik kuralları (RLS) ve ortak seri mantığı.
-- Supabase Dashboard > SQL Editor içinde bir kerede çalıştırılabilir.

-- Gün sınırı: Türkiye UTC+3, gün 03:00'te biter -> UTC takvim günü ile birebir aynı.
create or replace function public.current_day() returns date
language sql stable as $$ select (now() at time zone 'utc')::date $$;

-- ---------------------------------------------------------------- tablolar
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (char_length(username) between 3 and 24),
  bio text not null default '' check (char_length(bio) <= 280),
  avatar_url text,
  available_times text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.categories (
  id text primary key,
  name text not null
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  category_id text not null references public.categories (id),
  title text not null check (char_length(title) between 3 and 200),
  level text not null check (level in ('Başlangıç', 'Orta', 'İleri')),
  status text not null default 'open' check (status in ('open', 'matched', 'closed')),
  created_at timestamptz not null default now()
);
create index goals_open_idx on public.goals (category_id) where status = 'open';

create table public.partner_requests (
  id uuid primary key default gen_random_uuid(),
  from_goal uuid not null references public.goals (id) on delete cascade,
  to_goal uuid not null references public.goals (id) on delete cascade,
  from_user uuid not null references public.profiles (id) on delete cascade,
  to_user uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (from_goal, to_goal),
  check (from_user <> to_user)
);

create table public.partnerships (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  goal_a uuid not null references public.goals (id),
  goal_b uuid not null references public.goals (id),
  category_id text not null references public.categories (id),
  title text not null,
  status text not null default 'active' check (status in ('active', 'ended')),
  -- ortak seri durumu (kurallar: src/lib/streak.ts ile aynı)
  streak int not null default 0,
  best_streak int not null default 0,
  both_miss_run int not null default 0,
  miss_run_a int not null default 0,
  miss_run_b int not null default 0,
  carry_from_a int not null default 0,
  carry_from_b int not null default 0,
  total_check_ins int not null default 0,
  last_settled_day date not null default (public.current_day() - 1),
  created_at timestamptz not null default now(),
  check (user_a <> user_b)
);

create table public.check_ins (
  id uuid primary key default gen_random_uuid(),
  partnership_id uuid not null references public.partnerships (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null default public.current_day(),
  note text check (note is null or char_length(note) <= 280),
  created_at timestamptz not null default now(),
  unique (partnership_id, user_id, day)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  partnership_id uuid not null references public.partnerships (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index messages_thread_idx on public.messages (partnership_id, created_at);

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  created_at timestamptz not null default now()
);

insert into public.categories (id, name) values
  ('study', 'Ders'), ('sport', 'Spor'), ('code', 'Kodlama'), ('lang', 'Dil'), ('book', 'Kitap');

-- ---------------------------------------------------------------- yardımcılar
create or replace function public.is_member(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.partnerships
    where id = pid and auth.uid() in (user_a, user_b)
  )
$$;

-- İki kullanıcı arasında (herhangi bir yönde) engel var mı? RLS'i aşması gerekiyor,
-- çünkü kullanıcı "beni engelleyenleri" normalde göremez.
create or replace function public.is_blocked_pair(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.blocks
    where (blocker_id = x and blocked_id = y) or (blocker_id = y and blocked_id = x)
  )
$$;

-- ---------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.goals enable row level security;
alter table public.partner_requests enable row level security;
alter table public.partnerships enable row level security;
alter table public.check_ins enable row level security;
alter table public.messages enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;

create policy "profiller giriş yapanlara açık" on public.profiles
  for select to authenticated using (true);
create policy "kendi profilini ekler" on public.profiles
  for insert to authenticated with check (id = auth.uid());
create policy "kendi profilini günceller" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "kategoriler açık" on public.categories
  for select to authenticated using (true);

create policy "açık hedefler ve kendi hedeflerin görünür" on public.goals
  for select to authenticated using (
    user_id = auth.uid()
    or (status = 'open' and not public.is_blocked_pair(auth.uid(), user_id))
  );
create policy "kendi hedefini ekler" on public.goals
  for insert to authenticated with check (user_id = auth.uid());
create policy "kendi hedefini günceller" on public.goals
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "kendi hedefini siler" on public.goals
  for delete to authenticated using (user_id = auth.uid());

create policy "istekler sadece taraflara görünür" on public.partner_requests
  for select to authenticated using (auth.uid() in (from_user, to_user));

create policy "ortaklıklar sadece üyelere görünür" on public.partnerships
  for select to authenticated using (auth.uid() in (user_a, user_b));

create policy "check-in'ler sadece üyelere görünür" on public.check_ins
  for select to authenticated using (public.is_member(partnership_id));

create policy "mesajlar sadece üyelere görünür" on public.messages
  for select to authenticated using (public.is_member(partnership_id));
create policy "üye kendi adına mesaj yazar" on public.messages
  for insert to authenticated with check (sender_id = auth.uid() and public.is_member(partnership_id));

create policy "engellerini görür" on public.blocks
  for select to authenticated using (blocker_id = auth.uid());
create policy "engel ekler" on public.blocks
  for insert to authenticated with check (blocker_id = auth.uid());
create policy "engeli kaldırır" on public.blocks
  for delete to authenticated using (blocker_id = auth.uid());

create policy "şikayet gönderir" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());

-- ---------------------------------------------------------------- işlemler (RPC)
-- İstek gönder
create or replace function public.send_request(p_from_goal uuid, p_to_goal uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_from public.goals;
  v_to public.goals;
  v_id uuid;
begin
  select * into v_from from goals where id = p_from_goal and user_id = auth.uid() and status = 'open';
  select * into v_to from goals where id = p_to_goal and status = 'open';
  if v_from.id is null or v_to.id is null then raise exception 'Hedef bulunamadı'; end if;
  if v_from.user_id = v_to.user_id then raise exception 'Kendine istek gönderemezsin'; end if;
  if public.is_blocked_pair(auth.uid(), v_to.user_id) then raise exception 'İstek gönderilemiyor'; end if;

  insert into partner_requests (from_goal, to_goal, from_user, to_user)
  values (p_from_goal, p_to_goal, v_from.user_id, v_to.user_id)
  returning id into v_id;
  return v_id;
end $$;

-- İsteği kabul et: ortaklık oluşur, iki hedef de 'matched' olur
create or replace function public.accept_request(p_request uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r public.partner_requests;
  g public.goals;
  v_id uuid;
begin
  select * into r from partner_requests where id = p_request and to_user = auth.uid() and status = 'pending' for update;
  if r.id is null then raise exception 'İstek bulunamadı'; end if;
  select * into g from goals where id = r.to_goal;

  update partner_requests set status = 'accepted' where id = r.id;
  update goals set status = 'matched' where id in (r.from_goal, r.to_goal);
  update partner_requests set status = 'declined'
    where status = 'pending' and id <> r.id and (from_goal in (r.from_goal, r.to_goal) or to_goal in (r.from_goal, r.to_goal));

  insert into partnerships (user_a, user_b, goal_a, goal_b, category_id, title)
  values (r.from_user, r.to_user, r.from_goal, r.to_goal, g.category_id, g.title)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.decline_request(p_request uuid) returns void
language sql security definer set search_path = public as $$
  update partner_requests set status = 'declined'
  where id = p_request and to_user = auth.uid() and status = 'pending'
$$;

-- Bugünün check-in'i (aynı gün ikinci kez basılırsa sessizce geçer)
create or replace function public.check_in(p_partnership uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_rows int;
begin
  if not public.is_member(p_partnership) then raise exception 'Yetkin yok'; end if;
  if not exists (select 1 from partnerships where id = p_partnership and status = 'active') then
    raise exception 'Ortaklık aktif değil';
  end if;
  insert into check_ins (partnership_id, user_id, note)
  values (p_partnership, auth.uid(), p_note)
  on conflict (partnership_id, user_id, day) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    update partnerships set total_check_ins = total_check_ins + 1 where id = p_partnership;
  end if;
end $$;

-- ---------------------------------------------------------------- gün sonu (03:00 TR = 00:00 UTC)
-- Biten günleri seriye işler; cron kaçırırsa eksik günleri sırayla yakalar.
-- Kurallar src/lib/streak.ts içindeki settleDay ile birebir aynı olmalı.
create or replace function public.settle_all() returns void
language plpgsql security definer set search_path = public as $$
declare
  p public.partnerships;
  d date;
  yesterday date := public.current_day() - 1;
  a_done boolean; b_done boolean; any_done boolean;
  run_a int; run_b int; from_a int; from_b int; both_run int;
  broken boolean;
begin
  for p in
    select * from partnerships where status = 'active' and last_settled_day < yesterday for update
  loop
    d := p.last_settled_day + 1;
    while d <= yesterday loop
      a_done := exists (select 1 from check_ins where partnership_id = p.id and user_id = p.user_a and day = d);
      b_done := exists (select 1 from check_ins where partnership_id = p.id and user_id = p.user_b and day = d);
      any_done := a_done or b_done;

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

    update partnerships set
      streak = p.streak, best_streak = p.best_streak, both_miss_run = p.both_miss_run,
      miss_run_a = p.miss_run_a, miss_run_b = p.miss_run_b,
      carry_from_a = p.carry_from_a, carry_from_b = p.carry_from_b,
      last_settled_day = yesterday
    where id = p.id;
  end loop;
end $$;

-- settle_all yalnızca cron/sunucu tarafından çağrılmalı; istemciler çağıramasın.
revoke execute on function public.settle_all() from public, anon, authenticated;
grant execute on function public.send_request(uuid, uuid) to authenticated;
grant execute on function public.accept_request(uuid) to authenticated;
grant execute on function public.decline_request(uuid) to authenticated;
grant execute on function public.check_in(uuid, text) to authenticated;

-- Sohbet gerçek zamanlı akışı
alter publication supabase_realtime add table public.messages;
