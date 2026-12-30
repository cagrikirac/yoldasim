-- Güvenlik sıkılaştırması: fonksiyonlar varsayılan olarak herkese (anon dahil) açık yaratılır.
-- Yalnızca giriş yapmış kullanıcılar çağırabilsin ve engel bilgisi sızmasın.

-- Engel sorgusu sadece çağıran kişiyi ilgilendiren çiftler için cevap verir.
-- (Başkalarının arasındaki engel bilgisi artık öğrenilemez.)
create or replace function public.is_blocked_pair(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() in (x, y) and exists (
    select 1 from public.blocks
    where (blocker_id = x and blocked_id = y) or (blocker_id = y and blocked_id = x)
  )
$$;

revoke execute on function
  public.send_request(uuid, uuid),
  public.accept_request(uuid),
  public.decline_request(uuid),
  public.check_in(uuid, text),
  public.is_member(uuid),
  public.is_blocked_pair(uuid, uuid)
from public, anon;

grant execute on function
  public.send_request(uuid, uuid),
  public.accept_request(uuid),
  public.decline_request(uuid),
  public.check_in(uuid, text),
  public.is_member(uuid),
  public.is_blocked_pair(uuid, uuid)
to authenticated;
