// Süresi dolan (ya da yarım kalmış) fotoğrafları depodan fiilen siler.
// Erişim, süre dolar dolmaz veritabanı kurallarıyla (RLS) zaten kapanır; bu işlev dosyaların kalıntısını temizler.
// (SQL ile storage.objects satırı silmek dosyayı depodan silmez, bu yüzden Storage API kullanılır.)
//
// Tetikleme: Supabase Dashboard › Integrations › Cron: saatte bir "Edge Function" görevi.
// Güvenlik: yalnızca doğru gizli başlığı taşıyan çağrılar kabul edilir. service_role anahtarı sunucudan çıkmaz.
//   PUSH_WEBHOOK_SECRET ile aynı sırrı kullanabilirsin ya da ayrı bir PURGE_SECRET tanımla.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const BATCH = 100;

Deno.serve(async (req) => {
  const secret = Deno.env.get('PURGE_SECRET') ?? Deno.env.get('PUSH_WEBHOOK_SECRET');
  if (!secret || req.headers.get('x-webhook-secret') !== secret) {
    return new Response('unauthorized', { status: 401 });
  }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const { data, error } = await db.rpc('photos_to_purge');
  if (error) return new Response(error.message, { status: 500 });
  const paths: string[] = (data ?? []).map((r: { path: string }) => r.path);
  if (!paths.length) return Response.json({ purged: 0 });

  const removed: string[] = [];
  for (let i = 0; i < paths.length; i += BATCH) {
    const chunk = paths.slice(i, i + BATCH);
    const { error: rmError } = await db.storage.from('photos').remove(chunk);
    if (rmError) {
      console.error('silme hatası', rmError.message); // başarısızlar işaretlenmez, sonraki çalıştırmada tekrar denenir
      continue;
    }
    removed.push(...chunk);
  }

  // Yalnızca gerçekten silinenler işaretlenir; kayıt tutma süresi dolan satırlar da burada temizlenir.
  const { error: markError } = await db.rpc('mark_photos_purged', { p_paths: removed });
  if (markError) return new Response(markError.message, { status: 500 });
  return Response.json({ purged: removed.length, failed: paths.length - removed.length });
});
