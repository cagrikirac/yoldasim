// Bekleyen bildirimleri (notification_outbox) Expo Push ile gönderir.
// Tetikleme: Database Webhook (notification_outbox INSERT) ve/veya dakikada bir zamanlanmış çağrı.
// Güvenlik: yalnızca doğru gizli başlığı taşıyan çağrılar kabul edilir; service role anahtarı sunucudan çıkmaz.
//
// Gerekli ortam değişkenleri (supabase secrets set ...):
//   PUSH_WEBHOOK_SECRET  : webhook/cron çağrısında "x-webhook-secret" başlığı olarak gönderilecek uzun rastgele değer
// SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY Supabase tarafından otomatik sağlanır.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { decide, type Kind, type Prefs } from '../_shared/policy.ts';

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH = 100;

type Row = { id: number; user_id: string; kind: Kind; title: string; body: string; data: Record<string, unknown>; created_at: string; attempts: number };

Deno.serve(async (req) => {
  const secret = Deno.env.get('PUSH_WEBHOOK_SECRET');
  if (!secret || req.headers.get('x-webhook-secret') !== secret) {
    return new Response('unauthorized', { status: 401 });
  }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const { data: rows, error } = await db
    .from('notification_outbox')
    .select('id,user_id,kind,title,body,data,created_at,attempts')
    .is('sent_at', null)
    .lt('attempts', 5)
    .order('id')
    .limit(BATCH);
  if (error) return new Response(error.message, { status: 500 });
  if (!rows?.length) return Response.json({ sent: 0 });

  const userIds = [...new Set((rows as Row[]).map((r) => r.user_id))];
  const [{ data: prefRows }, { data: tokenRows }] = await Promise.all([
    db.from('notification_preferences').select('*').in('user_id', userIds),
    db.from('notification_tokens').select('user_id,token').in('user_id', userIds),
  ]);
  const prefs = new Map<string, Prefs>((prefRows ?? []).map((p: any) => [p.user_id, p]));
  const tokens = new Map<string, string[]>();
  for (const t of tokenRows ?? []) tokens.set(t.user_id, [...(tokens.get(t.user_id) ?? []), t.token]);

  const now = new Date();
  const done: { id: number; error: string | null }[] = [];
  const messages: { to: string; title: string; body: string; data: unknown; sound: 'default'; channelId: string }[] = [];
  const owner: { id: number; token: string }[] = [];

  for (const r of rows as Row[]) {
    const decision = decide(r.kind, prefs.get(r.user_id) ?? null, new Date(r.created_at), now);
    if (decision === 'defer') continue; // sessiz saat: bir sonraki çalıştırmada tekrar denenir
    if (decision !== 'send') { done.push({ id: r.id, error: decision === 'skip' ? 'kapalı' : 'süresi doldu' }); continue; }
    const list = tokens.get(r.user_id) ?? [];
    if (!list.length) { done.push({ id: r.id, error: 'cihaz kaydı yok' }); continue; }
    for (const token of list) {
      messages.push({ to: token, title: r.title, body: r.body, data: { ...r.data, kind: r.kind }, sound: 'default', channelId: 'default' });
      owner.push({ id: r.id, token });
    }
    done.push({ id: r.id, error: null });
  }

  const invalidTokens = new Set<string>();
  for (let i = 0; i < messages.length; i += BATCH) {
    const res = await fetch(EXPO_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(messages.slice(i, i + BATCH)),
    });
    if (!res.ok) {
      // Gönderim başarısız: bu partideki kayıtları "gönderilmedi" bırak, deneme sayısını artır.
      for (const o of owner.slice(i, i + BATCH)) {
        const d = done.find((x) => x.id === o.id);
        if (d) d.error = `expo ${res.status}`;
      }
      continue;
    }
    const { data: tickets } = await res.json();
    (tickets ?? []).forEach((t: any, k: number) => {
      if (t?.status === 'error' && t?.details?.error === 'DeviceNotRegistered') invalidTokens.add(owner[i + k].token);
    });
  }

  if (invalidTokens.size) await db.from('notification_tokens').delete().in('token', [...invalidTokens]);

  for (const d of done) {
    const failed = d.error?.startsWith('expo ');
    await db
      .from('notification_outbox')
      .update(failed ? { attempts: (rows as Row[]).find((r) => r.id === d.id)!.attempts + 1, error: d.error } : { sent_at: now.toISOString(), error: d.error })
      .eq('id', d.id);
  }
  return Response.json({ processed: done.length, pushes: messages.length });
});
