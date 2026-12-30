-- FAZ 3-7 veritabanı tarafı: Geç, müsaitlik, hedef yaşam döngüsü, ortaklığı bitirme, şikayet/moderasyon,
-- bildirim kuyruğu, hatırlatma, hesap silme. Mevcut tablolar korunur.

-- ------------------------------------------------------------- 0) küçük düzeltmeler ve tablolar
alter table public.profiles add column if not exists suspended_at timestamptz;

create table public.admins (user_id uuid primary key references public.profiles (id) on delete cascade);
alter table public.admins enable row level security; -- politika yok: API üzerinden kimse okuyamaz/yazamaz

alter table public.partner_requests drop constraint partner_requests_status_check;
alter table public.partner_requests add constraint partner_requests_status_check
  check (status in ('pending', 'accepted', 'declined', 'cancelled'));

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

create or replace function public.is_suspended() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and suspended_at is not null)
$$;

-- ------------------------------------------------------------- 1) müsaitlik (hedef bazında)
create table public.goal_availability (
  id bigint generated always as identity primary key,
  goal_id uuid not null references public.goals (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6), -- 0 = Pazartesi
  start_min smallint not null check (start_min between 0 and 1439),
  end_min smallint not null check (end_min between 1 and 1440),
  check (end_min > start_min),
  unique (goal_id, weekday, start_min)
);
alter table public.goal_availability enable row level security;
-- Bir hedefin müsaitliğini, o hedefi görebilen herkes okur (hedef RLS'i uygulanır).
create policy "müsaitlik, hedefi görebilene açık" on public.goal_availability
  for select to authenticated using (exists (select 1 from public.goals g where g.id = goal_id));

create or replace function public.set_goal_availability(p_goal uuid, p_slots jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from goals where id = p_goal and user_id = auth.uid()) then
    raise exception 'Hedef bulunamadı';
  end if;
  if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) > 28 then
    raise exception 'Müsaitlik bilgisi geçersiz';
  end if;
  delete from goal_availability where goal_id = p_goal;
  insert into goal_availability (goal_id, weekday, start_min, end_min)
  select p_goal, (e->>'weekday')::smallint, (e->>'start_min')::smallint, (e->>'end_min')::smallint
  from jsonb_array_elements(p_slots) e;
  if exists (
    select 1 from goal_availability a
    join goal_availability b on a.goal_id = b.goal_id and a.weekday = b.weekday and a.id < b.id
      and a.start_min < b.end_min and b.start_min < a.end_min
    where a.goal_id = p_goal
  ) then raise exception 'Saat aralıkları çakışıyor'; end if;
end $$;

-- İki hedefin haftalık ortak müsait dakikası (çağıranın görebildiği veriyle).
create or replace function public.availability_overlap(goal_x uuid, goal_y uuid) returns int
language sql stable set search_path = public as $$
  select coalesce(sum(greatest(0, least(a.end_min, b.end_min) - greatest(a.start_min, b.start_min))), 0)::int
  from goal_availability a
  join goal_availability b on a.weekday = b.weekday
  where a.goal_id = goal_x and b.goal_id = goal_y
$$;

-- ------------------------------------------------------------- 2) "Geç"
create table public.goal_skips (
  user_id uuid not null references public.profiles (id) on delete cascade,
  goal_id uuid not null references public.goals (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, goal_id)
);
alter table public.goal_skips enable row level security;
create policy "geçtiklerini görür" on public.goal_skips for select to authenticated using (user_id = auth.uid());
create policy "hedef geçer" on public.goal_skips for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.goals g where g.id = goal_id));
create policy "geçmeyi geri alır" on public.goal_skips for delete to authenticated using (user_id = auth.uid());

-- ------------------------------------------------------------- 3) Keşfet (sunucu tarafı filtre)
-- Geçilenler, bekleyen istekler, mevcut partnerler, engelliler (RLS), aktif olmayan hedefler ve
-- kısıtlanmış kullanıcılar listelenmez. Sıralama: ortak müsaitlik, aynı seviye, yenilik.
create or replace function public.discover_goals(
  p_category text default null,
  p_query text default null,
  p_include_skipped boolean default false
) returns table (
  goal_id uuid, owner_id uuid, category_id text, title text, level text,
  username text, bio text, overlap_minutes int, same_level boolean, availability jsonb, created_at timestamptz
)
language sql stable security invoker set search_path = public as $$
  select g.id, g.user_id, g.category_id, g.title, g.level, p.username, p.bio,
    coalesce((select max(public.availability_overlap(m.id, g.id)) from goals m
              where m.user_id = auth.uid() and m.status = 'active' and m.category_id = g.category_id), 0) as overlap_minutes,
    exists (select 1 from goals m where m.user_id = auth.uid() and m.status = 'active'
            and m.category_id = g.category_id and m.level = g.level) as same_level,
    coalesce((select jsonb_agg(jsonb_build_object('weekday', a.weekday, 'start_min', a.start_min, 'end_min', a.end_min)
                               order by a.weekday, a.start_min)
              from goal_availability a where a.goal_id = g.id), '[]'::jsonb) as availability,
    g.created_at
  from goals g
  join profiles p on p.id = g.user_id
  where g.status = 'active'
    and g.user_id <> auth.uid()
    and p.suspended_at is null
    and (p_category is null or g.category_id = p_category)
    and (coalesce(p_query, '') = '' or g.title ilike '%' || p_query || '%' or p.username ilike '%' || p_query || '%')
    and (p_include_skipped or not exists (select 1 from goal_skips s where s.user_id = auth.uid() and s.goal_id = g.id))
    and not exists (
      select 1 from partner_requests r
      where r.status = 'pending'
        and ((r.from_user = auth.uid() and r.to_user = g.user_id) or (r.from_user = g.user_id and r.to_user = auth.uid()))
    )
    and not exists (
      select 1 from partnerships pt
      where pt.status = 'active' and auth.uid() in (pt.user_a, pt.user_b) and g.user_id in (pt.user_a, pt.user_b)
    )
  order by overlap_minutes desc, same_level desc, g.created_at desc
  limit 100
$$;

-- ------------------------------------------------------------- 4) hedef yaşam döngüsü
-- Hedef değişiklikleri yalnızca bu fonksiyonlarla yapılır (doğrudan güncelleme politikası kaldırılır).
drop policy "kendi hedefini günceller" on public.goals;
drop policy "kendi hedefini siler" on public.goals;
drop policy "kendi hedefini ekler" on public.goals;
create policy "kendi hedefini ekler" on public.goals for insert to authenticated
  with check (user_id = auth.uid() and status = 'active' and completed_at is null and not public.is_suspended());
create policy "kullanılmamış hedefini siler" on public.goals for delete to authenticated
  using (user_id = auth.uid() and status in ('active', 'paused'));

create or replace function public.goals_limit() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.goals
      where user_id = new.user_id and status in ('active', 'paused', 'matched')) >= 10 then
    raise exception 'En fazla 10 açık hedefin olabilir';
  end if;
  return new;
end $$;
create trigger goals_before_insert before insert on public.goals
  for each row execute function public.goals_limit();

create or replace function public.update_goal(p_goal uuid, p_title text, p_level text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if char_length(trim(coalesce(p_title, ''))) < 3 or char_length(p_title) > 200 then
    raise exception 'Hedef açıklaması 3-200 karakter olmalı';
  end if;
  if p_level not in ('Başlangıç', 'Orta', 'İleri') then raise exception 'Seviye geçersiz'; end if;
  update goals set title = trim(p_title), level = p_level
    where id = p_goal and user_id = auth.uid() and status in ('active', 'paused', 'matched');
  if not found then raise exception 'Hedef bulunamadı'; end if;
end $$;

create or replace function public.set_goal_status(p_goal uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare
  g public.goals;
  v_pid uuid;
begin
  select * into g from goals where id = p_goal and user_id = auth.uid() for update;
  if g.id is null then raise exception 'Hedef bulunamadı'; end if;

  if p_status = 'paused' then
    if g.status <> 'active' then raise exception 'Sadece aktif hedef duraklatılabilir'; end if;
  elsif p_status = 'active' then
    if g.status <> 'paused' then raise exception 'Sadece duraklatılmış hedef yeniden başlatılabilir'; end if;
  elsif p_status = 'completed' then
    if g.status not in ('active', 'paused', 'matched') then raise exception 'Bu hedef tamamlanamaz'; end if;
    if g.status = 'matched' then
      select id into v_pid from partnerships where status = 'active' and p_goal in (goal_a, goal_b);
      if v_pid is not null then perform public.end_partnership_internal(v_pid, auth.uid(), 'goal_completed'); end if;
    end if;
  elsif p_status = 'archived' then
    if g.status not in ('active', 'paused', 'completed') then
      raise exception 'Eşleşmiş hedefi arşivlemeden önce ortaklığı bitirmelisin';
    end if;
  else
    raise exception 'Geçersiz durum';
  end if;

  update goals set status = p_status,
    completed_at = case when p_status = 'completed' then now() else completed_at end
    where id = p_goal;
  if p_status <> 'active' then
    update partner_requests set status = 'declined'
      where status = 'pending' and (from_goal = p_goal or to_goal = p_goal);
  end if;
end $$;

-- ------------------------------------------------------------- 5) ortaklığı bitir, isteği geri çek
create or replace function public.end_partnership(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_id) then raise exception 'Yetkin yok'; end if;
  perform public.end_partnership_internal(p_id, auth.uid(), 'user');
end $$;

create or replace function public.cancel_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update partner_requests set status = 'cancelled'
    where id = p_request and from_user = auth.uid() and status = 'pending';
  if not found then raise exception 'İstek bulunamadı'; end if;
end $$;

-- send_request: kısıtlanmış kullanıcı istek gönderemez (diğer kurallar 0004 ile aynı).
create or replace function public.send_request(p_from_goal uuid, p_to_goal uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_from public.goals;
  v_to public.goals;
  v_id uuid;
begin
  if public.is_suspended() then raise exception 'Hesabın kısıtlanmış'; end if;
  select * into v_from from goals where id = p_from_goal and user_id = auth.uid() and status = 'active';
  select * into v_to from goals where id = p_to_goal and status = 'active';
  if v_from.id is null or v_to.id is null then raise exception 'Hedef bulunamadı ya da artık müsait değil'; end if;
  if v_from.user_id = v_to.user_id then raise exception 'Kendine istek gönderemezsin'; end if;
  if v_from.category_id <> v_to.category_id then raise exception 'Hedefler aynı kategoride olmalı'; end if;
  if public.is_blocked_pair(auth.uid(), v_to.user_id) then raise exception 'İstek gönderilemiyor'; end if;
  if exists (select 1 from profiles where id = v_to.user_id and suspended_at is not null) then
    raise exception 'Hedef bulunamadı ya da artık müsait değil';
  end if;

  if exists (
    select 1 from partner_requests
    where status = 'pending'
      and ((from_goal = p_from_goal and to_goal = p_to_goal) or (from_goal = p_to_goal and to_goal = p_from_goal))
  ) then raise exception 'Bu hedefler için zaten bekleyen bir istek var'; end if;

  if exists (select 1 from partner_requests where from_goal = p_from_goal and to_user = v_to.user_id and status = 'pending') then
    raise exception 'Bu kişiye zaten istek gönderdin';
  end if;

  if (select count(*) from partner_requests where from_user = auth.uid() and status = 'pending') >= 20 then
    raise exception 'Çok fazla bekleyen isteğin var. Biraz bekle';
  end if;

  insert into partner_requests (from_goal, to_goal, from_user, to_user)
  values (p_from_goal, p_to_goal, v_from.user_id, v_to.user_id)
  returning id into v_id;
  return v_id;
end $$;

-- Mesaj: kısıtlanmış kullanıcı yazamaz.
drop policy "üye kendi adına mesaj yazar" on public.messages;
create policy "üye kendi adına mesaj yazar" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid()
    and public.is_active_member(partnership_id)
    and not public.partnership_blocked(partnership_id)
    and not public.is_suspended()
  );

-- ------------------------------------------------------------- 6) şikayet ve moderasyon
alter table public.reports drop constraint reports_reason_check;
alter table public.reports rename column reason to description;
alter table public.reports alter column description set default '';
alter table public.reports add constraint reports_description_check check (char_length(description) <= 500);
alter table public.reports
  add column category text not null default 'other'
    check (category in ('harassment', 'spam', 'inappropriate', 'fraud', 'other')),
  add column message_id uuid references public.messages (id) on delete set null,
  add column goal_id uuid references public.goals (id) on delete set null,
  add column partnership_id uuid references public.partnerships (id) on delete set null,
  add column status text not null default 'pending'
    check (status in ('pending', 'reviewing', 'resolved', 'rejected')),
  add column resolved_at timestamptz,
  add column resolved_by uuid references public.profiles (id) on delete set null,
  add column admin_note text;

drop policy "şikayet gönderir" on public.reports;
-- Şikayet edilen mesaj/hedef/ortaklık, şikayet edenin gerçekten görebildiği bir kayıt olmalı.
create policy "şikayet gönderir" on public.reports for insert to authenticated with check (
  reporter_id = auth.uid() and reported_id <> auth.uid()
  and status = 'pending' and resolved_at is null and resolved_by is null and admin_note is null
  and (message_id is null or exists (select 1 from public.messages m where m.id = message_id))
  and (goal_id is null or exists (select 1 from public.goals g where g.id = goal_id))
  and (partnership_id is null or public.is_member(partnership_id))
);
create policy "kendi şikayetlerini görür" on public.reports for select to authenticated using (reporter_id = auth.uid());

create or replace function public.reports_limit() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.reports
      where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Bugün çok fazla şikayet gönderdin. Yarın tekrar dene';
  end if;
  return new;
end $$;
create trigger reports_before_insert before insert on public.reports
  for each row execute function public.reports_limit();

create or replace function public.admin_list_reports(p_status text default 'pending')
returns table (
  id uuid, category text, description text, status text, created_at timestamptz,
  reporter_username text, reported_id uuid, reported_username text, reported_suspended boolean,
  message_body text, goal_title text, partnership_id uuid, admin_note text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Yetkin yok'; end if;
  return query
  select r.id, r.category, r.description, r.status, r.created_at,
         pr.username, r.reported_id, pd.username, pd.suspended_at is not null,
         m.body, g.title, r.partnership_id, r.admin_note
  from reports r
  left join profiles pr on pr.id = r.reporter_id
  left join profiles pd on pd.id = r.reported_id
  left join messages m on m.id = r.message_id
  left join goals g on g.id = r.goal_id
  where p_status is null or r.status = p_status
  order by r.created_at desc
  limit 200;
end $$;

create or replace function public.admin_resolve_report(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Yetkin yok'; end if;
  if p_status not in ('reviewing', 'resolved', 'rejected') then raise exception 'Geçersiz durum'; end if;
  update reports set status = p_status, admin_note = p_note,
    resolved_at = case when p_status in ('resolved', 'rejected') then now() else null end,
    resolved_by = auth.uid()
    where id = p_id;
  if not found then raise exception 'Şikayet bulunamadı'; end if;
end $$;

-- Kısıtlama: kullanıcı keşiften kalkar, istek/mesaj gönderemez; mevcut ortaklıklar biter.
create or replace function public.admin_set_suspended(p_user uuid, p_suspended boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_admin() then raise exception 'Yetkin yok'; end if;
  if p_user = auth.uid() then raise exception 'Kendini kısıtlayamazsın'; end if;
  update profiles set suspended_at = case when p_suspended then now() else null end where id = p_user;
  if not found then raise exception 'Kullanıcı bulunamadı'; end if;
  if p_suspended then
    for v in select id from partnerships where status = 'active' and p_user in (user_a, user_b) loop
      perform public.end_partnership_internal(v, auth.uid(), 'suspended');
    end loop;
    update partner_requests set status = 'declined'
      where status = 'pending' and (from_user = p_user or to_user = p_user);
  end if;
end $$;

-- ------------------------------------------------------------- 7) bildirimler
create table public.notification_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique check (char_length(token) between 10 and 300),
  platform text not null check (platform in ('ios', 'android', 'web')),
  updated_at timestamptz not null default now()
);
alter table public.notification_tokens enable row level security; -- yalnızca RPC ile

create table public.notification_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  requests boolean not null default true,
  messages boolean not null default true,
  checkins boolean not null default true,
  streak_alerts boolean not null default true,
  partner_activity boolean not null default true,
  quiet_start smallint check (quiet_start between 0 and 1439),
  quiet_end smallint check (quiet_end between 0 and 1439),
  updated_at timestamptz not null default now()
);
alter table public.notification_preferences enable row level security;
create policy "tercihlerini görür" on public.notification_preferences for select to authenticated using (user_id = auth.uid());
create policy "tercihlerini ekler" on public.notification_preferences for insert to authenticated with check (user_id = auth.uid());
create policy "tercihlerini günceller" on public.notification_preferences for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table public.notification_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('request', 'request_accepted', 'message', 'partner_checkin', 'checkin_reminder', 'streak_danger', 'nudge')),
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts smallint not null default 0,
  error text
);
create index notification_outbox_pending_idx on public.notification_outbox (id) where sent_at is null;
alter table public.notification_outbox enable row level security; -- politika yok: yalnızca service_role (Edge Function)

create table public.nudges (
  partnership_id uuid not null references public.partnerships (id) on delete cascade,
  from_user uuid not null references public.profiles (id) on delete cascade,
  day date not null default public.current_day(),
  primary key (partnership_id, from_user, day)
);
alter table public.nudges enable row level security;

create or replace function public.register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Yetkin yok'; end if;
  -- Aynı cihaz başka bir hesapla giriş yapınca token yeni hesaba taşınır.
  insert into notification_tokens (user_id, token, platform) values (auth.uid(), p_token, p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;

create or replace function public.remove_push_token(p_token text) returns void
language sql security definer set search_path = public as $$
  delete from notification_tokens where token = p_token and user_id = auth.uid()
$$;

create or replace function public.enqueue_notification(
  p_user uuid, p_kind text, p_title text, p_body text, p_data jsonb default '{}'::jsonb, p_dedupe text default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  insert into notification_outbox (user_id, kind, title, body, data, dedupe_key)
  values (p_user, p_kind, p_title, p_body, p_data, p_dedupe)
  on conflict do nothing;
end $$;

create or replace function public.notify_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if tg_op = 'INSERT' then
    select username into who from profiles where id = new.from_user;
    perform public.enqueue_notification(new.to_user, 'request', 'Yeni partner isteği',
      coalesce(who, 'Biri') || ' hedefin için partner olmak istiyor', jsonb_build_object('request_id', new.id));
  elsif new.status = 'accepted' and old.status = 'pending' then
    select username into who from profiles where id = new.to_user;
    perform public.enqueue_notification(new.from_user, 'request_accepted', 'İsteğin kabul edildi',
      coalesce(who, 'Biri') || ' partner olmayı kabul etti', jsonb_build_object('request_id', new.id));
  end if;
  return new;
end $$;
create trigger partner_requests_notify after insert or update of status on public.partner_requests
  for each row execute function public.notify_request();

create or replace function public.notify_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.partnerships; other uuid; who text;
begin
  select * into p from partnerships where id = new.partnership_id;
  other := case when new.sender_id = p.user_a then p.user_b else p.user_a end;
  if other is null then return new; end if;
  -- Okunmamış bir bildirim zaten bekliyorsa yenisini ekleme (mesaj yağmuru olmasın).
  if exists (select 1 from notification_outbox where user_id = other and kind = 'message'
             and sent_at is null and data->>'partnership_id' = new.partnership_id::text) then
    return new;
  end if;
  select username into who from profiles where id = new.sender_id;
  perform public.enqueue_notification(other, 'message', coalesce(who, 'Yoldaşın'), 'Yeni mesaj gönderdi',
    jsonb_build_object('partnership_id', new.partnership_id));
  return new;
end $$;
create trigger messages_notify after insert on public.messages
  for each row execute function public.notify_message();

create or replace function public.notify_checkin() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.partnerships; other uuid; who text;
begin
  select * into p from partnerships where id = new.partnership_id;
  other := case when new.user_id = p.user_a then p.user_b else p.user_a end;
  select username into who from profiles where id = new.user_id;
  perform public.enqueue_notification(other, 'partner_checkin', coalesce(who, 'Yoldaşın') || ' check-in yaptı',
    coalesce(nullif(new.note, ''), 'Sıra sende!'), jsonb_build_object('partnership_id', new.partnership_id),
    'partner_checkin:' || new.partnership_id || ':' || new.user_id || ':' || new.day);
  return new;
end $$;
create trigger check_ins_notify after insert on public.check_ins
  for each row execute function public.notify_checkin();

create or replace function public.nudge_partner(p_partnership uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.partnerships; other uuid; who text;
begin
  select * into p from partnerships where id = p_partnership;
  if p.id is null or auth.uid() not in (p.user_a, p.user_b) then raise exception 'Yetkin yok'; end if;
  if p.status <> 'active' or public.partnership_blocked(p.id) then raise exception 'Ortaklık aktif değil'; end if;
  other := case when auth.uid() = p.user_a then p.user_b else p.user_a end;
  if exists (select 1 from check_ins where partnership_id = p.id and user_id = other and day = public.current_day()) then
    raise exception 'Yoldaşın bugün zaten check-in yaptı';
  end if;
  begin
    insert into nudges (partnership_id, from_user) values (p.id, auth.uid());
  exception when unique_violation then
    raise exception 'Bugün zaten hatırlatma gönderdin';
  end;
  select username into who from profiles where id = auth.uid();
  perform public.enqueue_notification(other, 'nudge', coalesce(who, 'Yoldaşın') || ' seni hatırlattı',
    'Bugünkü check-in''ini unutma', jsonb_build_object('partnership_id', p.id));
end $$;

-- Zamanlanmış hatırlatmalar. 'reminder': check-in yapmamış herkese (seri risk altındaysa uyarı tonuyla);
-- 'last_call': sadece seri o gün bozulabilecek kişilere. Aynı gün ikinci kez çalıştırmak tekrar bildirim üretmez.
create or replace function public.enqueue_daily_reminders(p_mode text) returns int
language plpgsql security definer set search_path = public as $$
declare
  today date := public.current_day();
  p public.partnerships;
  u uuid;
  other uuid;
  my_run int; my_from int; danger boolean; before_count bigint;
begin
  if p_mode not in ('reminder', 'last_call') then raise exception 'Geçersiz mod'; end if;
  select count(*) into before_count from notification_outbox;
  for p in select * from partnerships where status = 'active' loop
    foreach u in array array[p.user_a, p.user_b] loop
      continue when u is null;
      continue when exists (select 1 from check_ins where partnership_id = p.id and user_id = u and day = today);
      other := case when u = p.user_a then p.user_b else p.user_a end;
      my_run := case when u = p.user_a then p.miss_run_a else p.miss_run_b end;
      my_from := case when u = p.user_a then p.carry_from_a else p.carry_from_b end;
      danger := (p.both_miss_run >= 1
                 and not exists (select 1 from check_ins where partnership_id = p.id and user_id = other and day = today))
             or (my_run >= 1 and my_run + 1 >= case when my_from >= 5 then 7 else 3 end);
      if danger then
        perform public.enqueue_notification(u, 'streak_danger', 'Serin tehlikede',
          'Bugün check-in yapmazsan ortak serin bozulabilir', jsonb_build_object('partnership_id', p.id),
          'streak_danger:' || p.id || ':' || u || ':' || today || ':' || p_mode);
      elsif p_mode = 'reminder' then
        perform public.enqueue_notification(u, 'checkin_reminder', 'Bugünkü check-in',
          'Hedefin için bugün check-in yapmayı unutma', jsonb_build_object('partnership_id', p.id),
          'checkin_reminder:' || p.id || ':' || u || ':' || today);
      end if;
    end loop;
  end loop;
  return (select count(*) from notification_outbox)::int - before_count::int; -- bu çalıştırmada eklenen bildirim sayısı
end $$;

-- ------------------------------------------------------------- 8) hesap silme
-- Kişisel veri silinir (profil, hedefler, istekler, mesajlar, check-in'ler, tercihler, tokenlar).
-- Partnerin görebildiği ortaklık kaydı (sayaçlar) kullanıcı kimliği boşaltılarak korunur.
-- Şikayet kayıtları moderasyon için tutulur, kişi bağlantısı boşalır.
alter table public.partnerships alter column user_a drop not null, alter column user_b drop not null,
  alter column goal_a drop not null, alter column goal_b drop not null;
alter table public.partnerships
  drop constraint partnerships_user_a_fkey, drop constraint partnerships_user_b_fkey,
  drop constraint partnerships_goal_a_fkey, drop constraint partnerships_goal_b_fkey;
alter table public.partnerships
  add constraint partnerships_user_a_fkey foreign key (user_a) references public.profiles (id) on delete set null,
  add constraint partnerships_user_b_fkey foreign key (user_b) references public.profiles (id) on delete set null,
  add constraint partnerships_goal_a_fkey foreign key (goal_a) references public.goals (id) on delete set null,
  add constraint partnerships_goal_b_fkey foreign key (goal_b) references public.goals (id) on delete set null;

alter table public.reports alter column reporter_id drop not null, alter column reported_id drop not null;
alter table public.reports
  drop constraint reports_reporter_id_fkey, drop constraint reports_reported_id_fkey;
alter table public.reports
  add constraint reports_reporter_id_fkey foreign key (reporter_id) references public.profiles (id) on delete set null,
  add constraint reports_reported_id_fkey foreign key (reported_id) references public.profiles (id) on delete set null;

-- Silme için yakın zamanda (10 dk) kimlik doğrulanmış olmalı: istemci silmeden hemen önce şifreyi/sağlayıcıyı yeniden doğrular.
create or replace function public.delete_my_account(p_confirm text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid; v_iat bigint;
begin
  if auth.uid() is null then raise exception 'Yetkin yok'; end if;
  if p_confirm is distinct from 'HESABIMI SİL' then raise exception 'Onay metni hatalı'; end if;
  v_iat := nullif(auth.jwt() ->> 'iat', '')::bigint;
  if v_iat is null or v_iat < extract(epoch from now())::bigint - 600 then
    raise exception 'Güvenlik için önce kimliğini yeniden doğrulamalısın';
  end if;
  for v in select id from partnerships where status = 'active' and auth.uid() in (user_a, user_b) loop
    perform public.end_partnership_internal(v, auth.uid(), 'account_deleted');
  end loop;
  delete from auth.users where id = auth.uid(); -- profiles ve bağlı kayıtlar zincirleme silinir
end $$;

-- ------------------------------------------------------------- 9) yetkiler
revoke execute on function
  public.is_admin(), public.is_suspended(),
  public.set_goal_availability(uuid, jsonb), public.availability_overlap(uuid, uuid),
  public.discover_goals(text, text, boolean),
  public.update_goal(uuid, text, text), public.set_goal_status(uuid, text),
  public.end_partnership(uuid), public.cancel_request(uuid),
  public.admin_list_reports(text), public.admin_resolve_report(uuid, text, text), public.admin_set_suspended(uuid, boolean),
  public.register_push_token(text, text), public.remove_push_token(text),
  public.enqueue_notification(uuid, text, text, text, jsonb, text),
  public.nudge_partner(uuid), public.enqueue_daily_reminders(text), public.delete_my_account(text),
  public.goals_limit(), public.reports_limit(),
  public.notify_request(), public.notify_message(), public.notify_checkin()
from public, anon, authenticated;

grant execute on function
  public.is_admin(), public.is_suspended(),
  public.set_goal_availability(uuid, jsonb), public.availability_overlap(uuid, uuid),
  public.discover_goals(text, text, boolean),
  public.update_goal(uuid, text, text), public.set_goal_status(uuid, text),
  public.end_partnership(uuid), public.cancel_request(uuid),
  public.admin_list_reports(text), public.admin_resolve_report(uuid, text, text), public.admin_set_suspended(uuid, boolean),
  public.register_push_token(text, text), public.remove_push_token(text),
  public.nudge_partner(uuid), public.delete_my_account(text)
to authenticated;

-- ------------------------------------------------------------- 10) engellenenler listesi
-- Engellenen kişinin profili RLS gereği gizlidir; listede adını gösterebilmek için engelleyene özel fonksiyon.
create or replace function public.my_blocks()
returns table (blocked_id uuid, username text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.blocked_id, p.username, b.created_at
  from blocks b join profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by b.created_at desc
$$;
revoke execute on function public.my_blocks() from public, anon, authenticated;
grant execute on function public.my_blocks() to authenticated;
