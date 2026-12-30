-- Fotoğraflı check-in ve sohbet fotoğrafı.
-- Tasarım ilkeleri: küçük dosya (sunucu sınırı 500 KB, JPEG), özel depolama, sadece ortaklığın iki üyesi görür,
-- 48 saat sonra erişim kapanır ve dosya silinir (veri minimizasyonu), şikayet edilen fotoğraf inceleme bitene kadar saklanır.

-- ------------------------------------------------------------- 1) yaş onayı (fotoğraf özellikleri için)
alter table public.profiles add column if not exists adult_confirmed_at timestamptz;

create or replace function public.is_adult() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and adult_confirmed_at is not null)
$$;

create or replace function public.confirm_adult() returns void
language sql security definer set search_path = public as $$
  update public.profiles set adult_confirmed_at = coalesce(adult_confirmed_at, now()) where id = auth.uid()
$$;

-- ------------------------------------------------------------- 2) depolama kovası ve medya kayıtları
-- Kova özeldir (herkese açık adres yok), sadece JPEG ve en fazla 500 KB kabul eder (Storage API bunu zorlar).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 512000, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 512000, allowed_mime_types = array['image/jpeg'];

-- Fotoğrafın görünür kaldığı süre (tek yerde). İstemci sabiti src/lib/photoRules.ts ile aynı olmalı (test eder).
create or replace function public.photo_ttl() returns interval
language sql immutable as $$ select interval '48 hours' $$;

create table public.media (
  id uuid primary key default gen_random_uuid(),
  partnership_id uuid not null references public.partnerships (id) on delete cascade,
  uploader_id uuid references public.profiles (id) on delete set null, -- hesap silinince boşalır
  kind text not null check (kind in ('checkin', 'chat')),
  path text not null unique,
  size_bytes int not null check (size_bytes between 1 and 512000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  purged_at timestamptz -- dosya depodan fiilen silindiğinde dolar
);
create index media_purge_idx on public.media (expires_at) where purged_at is null;
alter table public.media enable row level security;
create policy "medya, süresi dolmamışsa üyelere görünür" on public.media
  for select to authenticated using (
    purged_at is null and expires_at > now()
    and public.is_member(partnership_id) and not public.partnership_blocked(partnership_id)
  );

-- Yetkili moderatör, silinmemiş her medya kaydını inceleme için görebilir (depolama okuma politikası bu tabloya dayanır).
create policy "moderatör medya kaydını görür" on public.media
  for select to authenticated using (purged_at is null and public.is_admin());

alter table public.check_ins add column if not exists photo_path text, add column if not exists has_photo boolean not null default false;

-- Sohbet: fotoğraflı mesajda yazı isteğe bağlı olur; fotoğraf da yazı da yoksa mesaj geçersizdir.
alter table public.messages add column if not exists photo_path text;
alter table public.messages drop constraint messages_body_check;
alter table public.messages add constraint messages_body_check
  check (char_length(body) <= 2000 and (photo_path is not null or char_length(body) >= 1));

-- ------------------------------------------------------------- 3) depolama yolu ve erişim politikaları
-- Yol düzeni: {ortaklık_kimliği}/{yükleyen_kimliği}/{rastgele}.jpg
create or replace function public.storage_path_partnership(p_name text) returns uuid
language plpgsql immutable set search_path = public as $$
begin
  return (string_to_array(p_name, '/'))[1]::uuid;
exception when others then
  return null; -- geçersiz yol: hata sızdırmadan reddedilir
end $$;

create or replace function public.storage_path_owner(p_name text) returns text
language sql immutable as $$ select (string_to_array(p_name, '/'))[2] $$;

-- Yükleme: aktif ortaklığın üyesi, yalnızca kendi klasörüne, 18+ onaylı ve kısıtlı olmayan kullanıcı.
create policy "foto yükleme: ortaklık üyesi, kendi klasörüne" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'photos'
    and public.storage_path_owner(name) = auth.uid()::text
    and public.is_active_member(public.storage_path_partnership(name))
    and not public.partnership_blocked(public.storage_path_partnership(name))
    and public.is_adult()
    and not public.is_suspended()
  );

-- Okuma (imzalı adres üretimi dahil): yalnızca süresi dolmamış medya ve yalnızca ortaklık üyeleri.
-- Yetkili moderatör, silinmemiş her medyayı inceleme için görebilir.
create policy "foto okuma: süresi dolmamış, üye ya da moderatör" on storage.objects
  for select to authenticated using (
    bucket_id = 'photos'
    and exists (
      select 1 from public.media m
      where m.path = name and m.purged_at is null
        and (
          (m.expires_at > now() and public.is_member(m.partnership_id) and not public.partnership_blocked(m.partnership_id))
          or public.is_admin()
        )
    )
  );
-- Güncelleme ve silme politikası yoktur: dosyaları yalnızca sunucu (service role, purge-media) siler.

-- ------------------------------------------------------------- 4) fotoğrafı kayda geçirme (sadece sunucu içi)
create or replace function public.register_media(p_partnership uuid, p_path text, p_kind text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_obj storage.objects;
  v_size int;
  v_id uuid;
begin
  if not public.is_active_member(p_partnership) or public.partnership_blocked(p_partnership) then raise exception 'Yetkin yok'; end if;
  if not public.is_adult() then raise exception 'Fotoğraf paylaşmak için 18 yaşından büyük olduğunu onaylamalısın'; end if;
  if public.is_suspended() then raise exception 'Hesabın kısıtlanmış'; end if;
  if public.storage_path_partnership(p_path) is distinct from p_partnership
     or public.storage_path_owner(p_path) is distinct from auth.uid()::text then
    raise exception 'Fotoğraf yolu geçersiz';
  end if;

  select * into v_obj from storage.objects where bucket_id = 'photos' and name = p_path;
  if v_obj.id is null then raise exception 'Fotoğraf yüklenemedi, tekrar dene'; end if;
  v_size := coalesce((v_obj.metadata ->> 'size')::int, 0);
  if v_size < 1 or v_size > 512000 then raise exception 'Fotoğraf çok büyük'; end if;

  if (select count(*) from media where uploader_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Bugün en fazla 10 fotoğraf paylaşabilirsin';
  end if;

  begin
    insert into media (partnership_id, uploader_id, kind, path, size_bytes, expires_at)
    values (p_partnership, auth.uid(), p_kind, p_path, v_size, now() + public.photo_ttl())
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Bu fotoğraf zaten kullanıldı';
  end;
  return v_id;
end $$;

-- check_in: isteğe bağlı fotoğraf yolu eklendi (eski çağrılar aynen çalışır).
drop function public.check_in(uuid, text);
create function public.check_in(p_partnership uuid, p_note text default null, p_photo_path text default null) returns void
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

  -- Fotoğraf sonradan da eklenebilir (aynı gün, bir kez). Herhangi bir hata tüm işlemi geri alır.
  if p_photo_path is not null then
    if exists (select 1 from check_ins where partnership_id = p_partnership and user_id = auth.uid()
               and day = public.current_day() and photo_path is not null) then
      raise exception 'Bugünkü check-in''ine zaten fotoğraf eklendi';
    end if;
    perform public.register_media(p_partnership, p_photo_path, 'checkin');
    update check_ins set photo_path = p_photo_path, has_photo = true
      where partnership_id = p_partnership and user_id = auth.uid() and day = public.current_day();
  end if;
end $$;

create or replace function public.send_photo_message(p_partnership uuid, p_path text, p_caption text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public.register_media(p_partnership, p_path, 'chat');
  insert into messages (partnership_id, sender_id, body, photo_path)
  values (p_partnership, auth.uid(), left(trim(coalesce(p_caption, '')), 500), p_path)
  returning id into v_id;
  return v_id;
end $$;

-- Mesaj tablosuna doğrudan fotoğraflı satır eklenemez (kayıt ve yetki kontrolü için tek yol send_photo_message).
drop policy "üye kendi adına mesaj yazar" on public.messages;
create policy "üye kendi adına mesaj yazar" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid()
    and photo_path is null
    and public.is_active_member(partnership_id)
    and not public.partnership_blocked(partnership_id)
    and not public.is_suspended()
  );

-- ------------------------------------------------------------- 5) şikayet: fotoğraf kanıtı
alter table public.reports
  add column if not exists media_id uuid references public.media (id) on delete set null,
  add column if not exists check_in_id uuid references public.check_ins (id) on delete set null;

drop policy "şikayet gönderir" on public.reports;
create policy "şikayet gönderir" on public.reports for insert to authenticated with check (
  reporter_id = auth.uid() and reported_id <> auth.uid()
  and status = 'pending' and resolved_at is null and resolved_by is null and admin_note is null
  and (message_id is null or exists (select 1 from public.messages m where m.id = message_id))
  and (check_in_id is null or exists (select 1 from public.check_ins c where c.id = check_in_id))
  and (goal_id is null or exists (select 1 from public.goals g where g.id = goal_id))
  and (partnership_id is null or public.is_member(partnership_id))
);

-- Şikayet edilen mesaj/check-in fotoğraflıysa medya kaydına bağlanır; böylece inceleme bitene kadar silinmez.
create or replace function public.reports_fill_media() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.media_id := null; -- istemci bu alanı belirleyemez; yalnızca aşağıdaki bağlantıdan gelir
  if new.message_id is not null then
    select m.id into new.media_id from media m join messages ms on ms.photo_path = m.path
      where ms.id = new.message_id and m.purged_at is null;
  end if;
  if new.media_id is null and new.check_in_id is not null then
    select m.id into new.media_id from media m join check_ins c on c.photo_path = m.path
      where c.id = new.check_in_id and m.purged_at is null;
  end if;
  return new;
end $$;
create trigger reports_before_insert_media before insert on public.reports
  for each row execute function public.reports_fill_media();

drop function public.admin_list_reports(text);
create function public.admin_list_reports(p_status text default 'pending')
returns table (
  id uuid, category text, description text, status text, created_at timestamptz,
  reporter_username text, reported_id uuid, reported_username text, reported_suspended boolean,
  message_body text, goal_title text, partnership_id uuid, admin_note text, photo_path text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Yetkin yok'; end if;
  return query
  select r.id, r.category, r.description, r.status, r.created_at,
         pr.username, r.reported_id, pd.username, pd.suspended_at is not null,
         m.body, g.title, r.partnership_id, r.admin_note,
         (select md.path from media md where md.id = r.media_id and md.purged_at is null)
  from reports r
  left join profiles pr on pr.id = r.reporter_id
  left join profiles pd on pd.id = r.reported_id
  left join messages m on m.id = r.message_id
  left join goals g on g.id = r.goal_id
  where p_status is null or r.status = p_status
  order by r.created_at desc
  limit 200;
end $$;

-- ------------------------------------------------------------- 6) süre dolunca silme (Edge Function: purge-media)
-- Erişim, expires_at geçer geçmez RLS ile kapanır. Fiziksel silme Storage API ile yapılır
-- (SQL ile storage.objects satırı silmek dosyayı depodan silmez); bu fonksiyon silinecek yolları listeler.
create or replace function public.photos_to_purge() returns table (path text)
language sql security definer set search_path = public as $$
  select m.path from media m
  where m.purged_at is null and m.expires_at <= now()
    and not exists (select 1 from reports r where r.media_id = m.id and r.status in ('pending', 'reviewing'))
  union
  -- yüklenip hiç kayda geçmemiş (yarım kalan) dosyalar
  select o.name from storage.objects o
  where o.bucket_id = 'photos' and o.created_at < now() - interval '1 day'
    and not exists (select 1 from media m where m.path = o.name)
  limit 500
$$;

create or replace function public.mark_photos_purged(p_paths text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  update media set purged_at = now() where path = any (p_paths) and purged_at is null;
  -- silinmiş kayıtlar 30 gün sonra tamamen temizlenir (açık şikayete bağlı olanlar hariç)
  delete from media m
  where m.purged_at < now() - interval '30 days'
    and not exists (select 1 from reports r where r.media_id = m.id and r.status in ('pending', 'reviewing'));
end $$;

-- ------------------------------------------------------------- 7) hesap silme: kullanıcının fotoğrafları hemen süresi dolmuş sayılır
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
  update media set expires_at = now() where uploader_id = auth.uid() and purged_at is null; -- dosyalar bir sonraki temizlikte silinir
  delete from auth.users where id = auth.uid();
end $$;

-- ------------------------------------------------------------- 8) yetkiler
revoke execute on function
  public.is_adult(), public.confirm_adult(), public.photo_ttl(),
  public.storage_path_partnership(text), public.storage_path_owner(text),
  public.register_media(uuid, text, text),
  public.check_in(uuid, text, text), public.send_photo_message(uuid, text, text),
  public.reports_fill_media(),
  public.admin_list_reports(text),
  public.photos_to_purge(), public.mark_photos_purged(text[])
from public, anon, authenticated;

grant execute on function
  public.is_adult(), public.confirm_adult(), public.photo_ttl(),
  public.storage_path_partnership(text), public.storage_path_owner(text),
  public.check_in(uuid, text, text), public.send_photo_message(uuid, text, text),
  public.admin_list_reports(text)
to authenticated;

-- Temizlik fonksiyonları yalnızca sunucu (Edge Function, service role) içindir.
grant execute on function public.photos_to_purge(), public.mark_photos_purged(text[]) to service_role;
