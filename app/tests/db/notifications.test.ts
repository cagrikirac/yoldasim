// Bildirim kuyruğu, tokenlar, tercihler, dürtme, hatırlatmalar ve hesap silme.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A, B, C, createDb, fails, makePartnership, mkGoal, one, q, setIat, twoGoals } from './harness.ts';

const outbox = (db: any, where = '') => q(db, 'admin', `select * from notification_outbox ${where} order by id`);

// ------------------------------------------------------------------ kuyruk tetikleyicileri
test('istek gönderilince alıcıya, kabul edilince gönderene bildirim düşer', async () => {
  const db = await createDb();
  const { ga, gb } = await twoGoals(db);
  const req = one(await q(db, A, 'select send_request($1, $2) as id', [ga, gb])).id;
  let rows = await outbox(db);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].user_id, rows[0].kind], [B, 'request']);
  assert.match(rows[0].body, /ali_test/);
  await q(db, B, 'select accept_request($1)', [req]);
  rows = await outbox(db, "where kind = 'request_accepted'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, A);
  assert.match(rows[0].body, /veli_test/);
});

test('mesaj bildirimi karşı üyeye gider, içerik taşımaz, okunmamış varken tekrarlanmaz', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, 'admin', 'delete from notification_outbox');
  await q(db, A, "insert into messages (partnership_id, sender_id, body) values ($1, $2, 'çok özel mesaj')", [pid, A]);
  await q(db, A, "insert into messages (partnership_id, sender_id, body) values ($1, $2, 'ikinci mesaj')", [pid, A]);
  const rows = await outbox(db, "where kind = 'message'");
  assert.equal(rows.length, 1, 'mesaj yağmuru oluştu');
  assert.equal(rows[0].user_id, B);
  assert.doesNotMatch(JSON.stringify(rows[0]), /özel|ikinci/, 'bildirim mesaj içeriği taşımamalı');
  await q(db, 'admin', 'update notification_outbox set sent_at = now()');
  await q(db, A, "insert into messages (partnership_id, sender_id, body) values ($1, $2, 'üçüncü')", [pid, A]);
  assert.equal((await outbox(db, "where kind = 'message'")).length, 2, 'gönderildikten sonra yenisi düşmeli');
  // B yazarsa A'ya gider
  await q(db, B, "insert into messages (partnership_id, sender_id, body) values ($1, $2, 'cevap')", [pid, B]);
  assert.equal((await outbox(db, "where kind = 'message' and user_id = $1".replace('$1', `'${A}'`))).length, 1);
});

test('check-in partnere bildirim gönderir (notla birlikte), tekrar basmak ikinci bildirim üretmez', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, 'admin', 'delete from notification_outbox');
  await q(db, A, "select check_in($1, '2 saat türev çalıştım')", [pid]);
  await q(db, A, "select check_in($1, 'tekrar')", [pid]);
  const rows = await outbox(db, "where kind = 'partner_checkin'");
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].user_id, rows[0].body], [B, '2 saat türev çalıştım']);
  await q(db, B, 'select check_in($1, null)', [pid]);
  assert.equal(one(await outbox(db, `where user_id = '${A}' and kind = 'partner_checkin'`)).body, 'Sıra sende!');
});

test('kuyruğa istemciden erişilemez: okuma, yazma, silme', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, A, 'select check_in($1, null)', [pid]);
  assert.ok((await outbox(db)).length > 0);
  for (const who of [A, B, C, null]) {
    assert.equal((await q(db, who, 'select * from notification_outbox')).length, 0, 'kuyruk okunabildi');
  }
  assert.ok(await fails(db, A, "insert into notification_outbox (user_id, kind, title, body) values ($1, 'nudge', 'sahte', 'sahte')", [B]));
  await q(db, A, 'delete from notification_outbox');
  await q(db, A, "update notification_outbox set title = 'hack'");
  assert.ok((await outbox(db)).every((r) => r.title !== 'hack'));
  assert.match((await fails(db, A, "select enqueue_notification($1, 'nudge', 'x', 'y')", [B])) ?? 'BAŞARILI', /permission denied/);
});

// ------------------------------------------------------------------ tokenlar ve tercihler
test('push token: kaydolur, cihaz başka hesapla açılınca taşınır, sadece sahibi siler, doğrudan erişim yok', async () => {
  const db = await createDb();
  const token = 'ExponentPushToken[abcdefghijklmnop]';
  await q(db, A, "select register_push_token($1, 'ios')", [token]);
  await q(db, A, "select register_push_token($1, 'ios')", [token]); // tekrar: zararsız
  assert.equal((await q(db, 'admin', 'select * from notification_tokens')).length, 1);
  await q(db, B, "select register_push_token($1, 'android')", [token]); // aynı cihaz, başka hesap
  const t = one(await q(db, 'admin', 'select user_id, platform from notification_tokens'));
  assert.deepEqual([t.user_id, t.platform], [B, 'android']);
  await q(db, A, 'select remove_push_token($1)', [token]); // A artık sahibi değil
  assert.equal((await q(db, 'admin', 'select * from notification_tokens')).length, 1);
  await q(db, B, 'select remove_push_token($1)', [token]);
  assert.equal((await q(db, 'admin', 'select * from notification_tokens')).length, 0);
  assert.ok(await fails(db, A, "select register_push_token('kısa', 'ios')"));
  assert.ok(await fails(db, A, "select register_push_token($1, 'nokia')", [token]));
  assert.match((await fails(db, null, "select register_push_token($1, 'ios')", [token])) ?? 'BAŞARILI', /permission denied/);
  await q(db, A, "select register_push_token($1, 'ios')", [token]);
  assert.equal((await q(db, B, 'select * from notification_tokens')).length, 0, 'token satırları API ile okunamaz');
  assert.ok(await fails(db, A, "insert into notification_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[zzzzzzzzzz]', 'ios')", [A]));
});

test('bildirim tercihleri: sadece kendi satırı, aralık doğrulanır', async () => {
  const db = await createDb();
  await q(db, A, 'insert into notification_preferences (user_id, messages, quiet_start, quiet_end) values ($1, false, 1380, 420)', [A]);
  assert.ok(await fails(db, A, 'insert into notification_preferences (user_id) values ($1)', [B]), 'başkası adına');
  assert.equal((await q(db, B, 'select * from notification_preferences')).length, 0);
  await q(db, A, 'update notification_preferences set requests = false where user_id = $1', [A]);
  await q(db, B, 'update notification_preferences set requests = true where user_id = $1', [A]); // etkisiz
  assert.equal(one(await q(db, 'admin', 'select requests from notification_preferences')).requests, false);
  assert.ok(await fails(db, A, 'update notification_preferences set quiet_start = 2000 where user_id = $1', [A]));
});

// ------------------------------------------------------------------ dürtme
test('dürtme: günde bir kez, sadece yapmamış partnere, sadece üye ve aktif ortaklıkta', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, 'admin', 'delete from notification_outbox');
  assert.match((await fails(db, C, 'select nudge_partner($1)', [pid])) ?? 'BAŞARILI', /Yetkin yok/);
  await q(db, A, 'select nudge_partner($1)', [pid]);
  const rows = await outbox(db, "where kind = 'nudge'");
  assert.deepEqual([rows.length, rows[0].user_id], [1, B]);
  assert.match((await fails(db, A, 'select nudge_partner($1)', [pid])) ?? 'BAŞARILI', /zaten hatırlatma/);
  await q(db, B, 'select nudge_partner($1)', [pid]); // karşılıklı serbest
  await q(db, B, 'select check_in($1, null)', [pid]);
  await q(db, 'admin', 'delete from nudges');
  assert.match((await fails(db, A, 'select nudge_partner($1)', [pid])) ?? 'BAŞARILI', /zaten check-in yaptı/);
  await q(db, A, 'select end_partnership($1)', [pid]);
  assert.match((await fails(db, A, 'select nudge_partner($1)', [pid])) ?? 'BAŞARILI', /aktif değil/);
  assert.equal((await q(db, A, 'select * from nudges')).length, 0, 'nudges tablosu API ile okunamaz');
});

// ------------------------------------------------------------------ zamanlanmış hatırlatmalar
test('hatırlatma: yapmayan herkese gider, yapana gitmez, ikinci çalıştırma tekrar üretmez', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, 'admin', 'delete from notification_outbox');
  assert.equal(one(await q(db, 'admin', "select enqueue_daily_reminders('reminder') as n")).n, 2);
  assert.deepEqual((await outbox(db)).map((r) => r.kind), ['checkin_reminder', 'checkin_reminder']);
  assert.equal(one(await q(db, 'admin', "select enqueue_daily_reminders('reminder') as n")).n, 0, 'tekrar çalıştırma yeni bildirim üretti');

  await q(db, 'admin', 'delete from notification_outbox');
  await q(db, 'admin', 'delete from nudges');
  await q(db, A, 'select check_in($1, null)', [pid]);
  await q(db, 'admin', 'delete from notification_outbox');
  await q(db, 'admin', "select enqueue_daily_reminders('reminder')");
  const rows = await outbox(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, B, 'check-in yapan hatırlatma almamalı');
});

test('hatırlatma: seri riskteyse uyarı tonu, last_call sadece riskli kişilere', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, 'admin', 'delete from notification_outbox');
  // dün ikisi de yapmadı -> bugün de yapmazlarsa seri bozulur
  await q(db, 'admin', 'update partnerships set both_miss_run = 1, miss_run_a = 1, miss_run_b = 1, carry_from_a = 3, carry_from_b = 3 where id = $1', [pid]);
  assert.equal(one(await q(db, 'admin', "select enqueue_daily_reminders('last_call') as n")).n, 2);
  assert.deepEqual((await outbox(db)).map((r) => r.kind), ['streak_danger', 'streak_danger']);

  // riskte değilse last_call kimseye gitmez
  await q(db, 'admin', 'delete from notification_outbox');
  await q(db, 'admin', 'update partnerships set both_miss_run = 0, miss_run_a = 0, miss_run_b = 0 where id = $1', [pid]);
  assert.equal(one(await q(db, 'admin', "select enqueue_daily_reminders('last_call') as n")).n, 0);

  // partner uzun süredir yok: bugün de kaçırırsa sınır dolacak (seri 5+ iken 6. gün)
  await q(db, 'admin', 'update partnerships set miss_run_b = 6, carry_from_b = 8 where id = $1', [pid]);
  await q(db, A, 'select check_in($1, null)', [pid]);
  await q(db, 'admin', 'delete from notification_outbox');
  await q(db, 'admin', "select enqueue_daily_reminders('last_call')");
  const rows = await outbox(db);
  assert.deepEqual(rows.map((r) => [r.user_id, r.kind]), [[B, 'streak_danger']]);
  assert.match((await fails(db, 'admin', "select enqueue_daily_reminders('yanlis')")) ?? 'BAŞARILI', /Geçersiz mod/);
  assert.match((await fails(db, A, "select enqueue_daily_reminders('reminder')")) ?? 'BAŞARILI', /permission denied/);
});

test('hatırlatma: bitmiş ortaklık için bildirim üretilmez', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, A, 'select end_partnership($1)', [pid]);
  await q(db, 'admin', 'delete from notification_outbox');
  assert.equal(one(await q(db, 'admin', "select enqueue_daily_reminders('reminder') as n")).n, 0);
});

// ------------------------------------------------------------------ hesap silme
test('hesap silme: onay metni ve yakın zamanlı kimlik doğrulaması şart', async () => {
  const db = await createDb();
  await mkGoal(db, A, 'A hedefi');
  assert.match((await fails(db, A, "select delete_my_account('evet')")) ?? 'BAŞARILI', /Onay metni/);
  setIat(3600); // oturum 1 saat önce açılmış
  assert.match((await fails(db, A, "select delete_my_account('HESABIMI SİL')")) ?? 'BAŞARILI', /yeniden doğrulamalısın/);
  setIat(null);
  assert.match((await fails(db, null, "select delete_my_account('HESABIMI SİL')")) ?? 'BAŞARILI', /permission denied/);
  assert.equal((await q(db, 'admin', 'select * from profiles where id = $1', [A])).length, 1, 'hesap yanlışlıkla silindi');
});

test('hesap silme: kişisel veri silinir, partnerin görebildiği kayıtlar ve şikayetler korunur', async () => {
  const db = await createDb();
  const { pid, ga, gb } = await makePartnership(db);
  await q(db, A, "select check_in($1, 'A notu')", [pid]);
  await q(db, B, "select check_in($1, 'B notu')", [pid]);
  await q(db, A, "insert into messages (partnership_id, sender_id, body) values ($1, $2, 'A mesajı')", [pid, A]);
  await q(db, B, "insert into messages (partnership_id, sender_id, body) values ($1, $2, 'B mesajı')", [pid, B]);
  await q(db, A, "select register_push_token('ExponentPushToken[aaaaaaaaaaaa]', 'ios')");
  await q(db, A, 'insert into notification_preferences (user_id) values ($1)', [A]);
  await q(db, B, "insert into reports (reporter_id, reported_id, category, description) values ($1, $2, 'spam', 'şikayet')", [B, A]);
  await q(db, A, "insert into blocks (blocker_id, blocked_id) values ($1, $2)", [A, C]);

  await q(db, A, "select delete_my_account('HESABIMI SİL')");

  assert.equal((await q(db, 'admin', 'select * from auth.users where id = $1', [A])).length, 0);
  assert.equal((await q(db, 'admin', 'select * from profiles where id = $1', [A])).length, 0);
  for (const t of ['notification_tokens', 'notification_preferences', 'blocks']) {
    assert.equal((await q(db, 'admin', `select * from ${t}`)).length, 0, `${t} kalıntısı`);
  }
  assert.equal((await q(db, 'admin', 'select * from goals where id = $1', [ga])).length, 0, 'silinen kullanıcının hedefi kaldı');
  assert.equal((await q(db, 'admin', 'select * from goals where id = $1', [gb])).length, 1);
  assert.equal(one(await q(db, 'admin', 'select status from goals where id = $1', [gb])).status, 'active', 'partnerin hedefi tekrar aktif olmalı');
  assert.deepEqual((await q(db, 'admin', 'select body from messages')).map((m) => m.body), ['B mesajı'], 'sadece silinenin mesajları gider');
  assert.deepEqual((await q(db, 'admin', 'select note from check_ins')).map((c) => c.note), ['B notu']);

  // ortaklık kaydı partner için korunur, silinen kullanıcı kimliği boşalır
  const p = one(await q(db, 'admin', 'select status, end_reason, user_a, user_b from partnerships where id = $1', [pid]));
  assert.deepEqual([p.status, p.end_reason, p.user_a, p.user_b], ['ended', 'account_deleted', null, B]);
  assert.equal((await q(db, B, 'select * from partnerships where id = $1', [pid])).length, 1, 'partner kaydı hâlâ görebilmeli');
  // moderasyon kaydı korunur, kişi bağlantısı boşalır
  const r = one(await q(db, 'admin', 'select reporter_id, reported_id, description from reports'));
  assert.deepEqual([r.reporter_id, r.reported_id, r.description], [B, null, 'şikayet']);
});

test('hesap silme: başkasının verisine dokunmaz', async () => {
  const db = await createDb();
  await mkGoal(db, B, 'B hedefi');
  await mkGoal(db, C, 'C hedefi');
  await q(db, A, "select delete_my_account('HESABIMI SİL')");
  assert.equal((await q(db, 'admin', 'select * from profiles')).length, 2);
  assert.equal((await q(db, 'admin', 'select * from goals')).length, 2);
});
