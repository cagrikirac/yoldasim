// 0005: Keşfet, müsaitlik, hedef yaşam döngüsü, ortaklığı bitirme, şikayet/admin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A, B, C, createDb, D, fails, makePartnership, mkGoal, mkUser, one, q } from './harness.ts';

const slots = (...s: [number, number, number][]) => JSON.stringify(s.map(([weekday, start_min, end_min]) => ({ weekday, start_min, end_min })));
const discover = (db: any, who: string, ...args: unknown[]) =>
  q(db, who, 'select * from discover_goals($1, $2, $3)', [args[0] ?? null, args[1] ?? null, args[2] ?? false]);

// ------------------------------------------------------------------ Keşfet
test('Keşfet: kendi hedeflerin, aktif olmayanlar ve kısıtlı kullanıcılar listelenmez', async () => {
  const db = await createDb();
  await mkGoal(db, A, 'A benim');
  const gb = await mkGoal(db, B, 'B aktif');
  await mkGoal(db, B, 'B duraklı', { status: 'paused' });
  await mkGoal(db, B, 'B tamam', { status: 'completed' });
  await mkGoal(db, C, 'C aktif');
  await q(db, 'admin', 'update profiles set suspended_at = now() where id = $1', [C]);
  const rows = await discover(db, A);
  assert.deepEqual(rows.map((r) => r.goal_id), [gb]);
});

test('Keşfet: geçilenler kalkar, geri alınabilir ve ayrıca istenirse gösterilir', async () => {
  const db = await createDb();
  const gb = await mkGoal(db, B, 'B hedefi');
  assert.equal((await discover(db, A)).length, 1);
  await q(db, A, 'insert into goal_skips (user_id, goal_id) values ($1, $2)', [A, gb]);
  assert.equal((await discover(db, A)).length, 0);
  assert.equal((await discover(db, A, null, null, true)).length, 1, 'geçilenler isteğe bağlı gösterilebilmeli');
  assert.equal((await discover(db, C)).length, 1, 'başkasının geçmesi diğerlerini etkilememeli');
  await q(db, A, 'delete from goal_skips where goal_id = $1', [gb]);
  assert.equal((await discover(db, A)).length, 1);
});

test('Keşfet: geçme yalnızca kendi adına yapılır', async () => {
  const db = await createDb();
  const gc = await mkGoal(db, C, 'C hedefi');
  assert.ok(await fails(db, A, 'insert into goal_skips (user_id, goal_id) values ($1, $2)', [B, gc]));
  assert.equal((await q(db, B, 'select * from goal_skips')).length, 0);
});

test('Keşfet: bekleyen istekler, mevcut partnerler ve engelliler listelenmez', async () => {
  const db = await createDb();
  await mkUser(db, D, 'dora');
  const ga = await mkGoal(db, A, 'A hedefi');
  const gb = await mkGoal(db, B, 'B hedefi');
  const gc = await mkGoal(db, C, 'C hedefi');
  const gd = await mkGoal(db, D, 'D hedefi');
  assert.equal((await discover(db, A)).length, 3);

  await q(db, A, 'select send_request($1, $2)', [ga, gb]); // bekleyen istek: B iki taraftan da kalkar
  assert.deepEqual((await discover(db, A)).map((r) => r.owner_id).sort(), [C, D].sort());
  assert.ok(!(await discover(db, B)).some((r) => r.owner_id === A), 'B, A\'yı hâlâ görüyor');

  await q(db, A, 'insert into blocks (blocker_id, blocked_id) values ($1, $2)', [A, C]);
  assert.deepEqual((await discover(db, A)).map((r) => r.owner_id), [D]);
  assert.ok(!(await discover(db, C)).some((r) => r.owner_id === A), 'engelleyen, engellenene görünüyor');
  void gc; void gd;
});

test('Keşfet: mevcut partner listelenmez, ortaklık bitince yeniden görünür', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await mkGoal(db, B, 'B ikinci hedef'); // aynı kişinin başka aktif hedefi
  assert.equal((await discover(db, A)).length, 0, 'aktif partner keşifte göründü');
  await q(db, A, 'select end_partnership($1)', [pid]);
  assert.ok((await discover(db, A)).length >= 1);
});

test('Keşfet: kategori ve metin filtresi, ortak müsaitliğe göre sıralama', async () => {
  const db = await createDb();
  await mkGoal(db, A, 'A çalışma', { category: 'study' });
  const gaStudy = one(await q(db, 'admin', "select id from goals where user_id = $1", [A])).id;
  await q(db, A, 'select set_goal_availability($1, $2::jsonb)', [gaStudy, slots([0, 1080, 1200], [2, 1080, 1200])]); // Pzt+Çar 18-20
  const far = await mkGoal(db, B, 'Hiç uyumsuz saat', { category: 'study' });
  const near = await mkGoal(db, C, 'Aynı saatler', { category: 'study' });
  await mkGoal(db, C, 'Koşu partneri', { category: 'sport' });
  await q(db, B, 'select set_goal_availability($1, $2::jsonb)', [far, slots([4, 360, 420])]);
  await q(db, C, 'select set_goal_availability($1, $2::jsonb)', [near, slots([0, 1140, 1260], [2, 1080, 1140])]); // 60 + 60 dk ortak

  const all = await discover(db, A, 'study');
  assert.deepEqual(all.map((r) => r.goal_id), [near, far], 'ortak saati fazla olan öne gelmeli');
  assert.equal(all[0].overlap_minutes, 120);
  assert.equal(all[1].overlap_minutes, 0);
  assert.equal(all[0].same_level, true);
  assert.equal((await discover(db, A, 'sport')).length, 1);
  assert.equal((await discover(db, A, null, 'uyumsuz')).length, 1, 'metin araması');
  assert.equal((await discover(db, A, null, 'can_test')).length, 2, 'kullanıcı adı araması');
  assert.ok(Array.isArray(all[0].availability) && all[0].availability.length === 2);
});

// ------------------------------------------------------------------ müsaitlik
test('müsaitlik: sadece sahibi yazar, çakışan ve geçersiz aralıklar reddedilir', async () => {
  const db = await createDb();
  const ga = await mkGoal(db, A, 'A hedefi');
  assert.match((await fails(db, B, 'select set_goal_availability($1, $2::jsonb)', [ga, slots([0, 60, 120])])) ?? 'BAŞARILI', /Hedef bulunamadı/);
  assert.match((await fails(db, A, 'select set_goal_availability($1, $2::jsonb)', [ga, slots([0, 60, 180], [0, 120, 240])])) ?? 'BAŞARILI', /çakışıyor/);
  assert.ok(await fails(db, A, 'select set_goal_availability($1, $2::jsonb)', [ga, slots([7, 60, 120])]), 'geçersiz gün');
  assert.ok(await fails(db, A, 'select set_goal_availability($1, $2::jsonb)', [ga, slots([1, 300, 200])]), 'bitiş başlangıçtan önce');
  assert.ok(await fails(db, A, 'select set_goal_availability($1, $2::jsonb)', [ga, slots([1, 0, 1441])]), 'gün dışı');
  assert.ok(await fails(db, A, 'select set_goal_availability($1, $2::jsonb)', [ga, '{"a":1}']), 'dizi değil');
  // başarısız çağrılar mevcut veriyi bozmamalı (işlem geri alınır)
  await q(db, A, 'select set_goal_availability($1, $2::jsonb)', [ga, slots([0, 60, 120])]);
  await fails(db, A, 'select set_goal_availability($1, $2::jsonb)', [ga, slots([0, 60, 180], [0, 120, 240])]);
  assert.equal((await q(db, A, 'select * from goal_availability where goal_id = $1', [ga])).length, 1);
});

test('müsaitlik: yalnızca hedefi görebilen okur (aktif hedef herkese, duraklı hedef sadece sahibine)', async () => {
  const db = await createDb();
  const ga = await mkGoal(db, A, 'A hedefi');
  await q(db, A, 'select set_goal_availability($1, $2::jsonb)', [ga, slots([0, 60, 120])]);
  assert.equal((await q(db, B, 'select * from goal_availability')).length, 1);
  await q(db, A, 'select set_goal_status($1, $2)', [ga, 'paused']);
  assert.equal((await q(db, B, 'select * from goal_availability')).length, 0);
  assert.equal((await q(db, A, 'select * from goal_availability')).length, 1);
  assert.ok(await fails(db, B, 'insert into goal_availability (goal_id, weekday, start_min, end_min) values ($1, 1, 0, 60)', [ga]));
});

// ------------------------------------------------------------------ hedef yaşam döngüsü
test('hedef: duraklat, yeniden başlat, tamamla, arşivle; bekleyen istekler kapanır', async () => {
  const db = await createDb();
  const ga = await mkGoal(db, A, 'A hedefi');
  const gb = await mkGoal(db, B, 'B hedefi');
  const req = one(await q(db, A, 'select send_request($1, $2) as id', [ga, gb])).id;
  const status = async () => one(await q(db, 'admin', 'select status from goals where id = $1', [ga])).status;

  await q(db, A, 'select set_goal_status($1, $2)', [ga, 'paused']);
  assert.equal(await status(), 'paused');
  assert.equal(one(await q(db, 'admin', 'select status from partner_requests where id = $1', [req])).status, 'declined');
  assert.match((await fails(db, A, 'select set_goal_status($1, $2)', [ga, 'paused'])) ?? 'BAŞARILI', /aktif hedef/);
  await q(db, A, 'select set_goal_status($1, $2)', [ga, 'active']);
  await q(db, A, 'select set_goal_status($1, $2)', [ga, 'completed']);
  assert.equal(await status(), 'completed');
  assert.ok(one(await q(db, 'admin', 'select completed_at from goals where id = $1', [ga])).completed_at);
  await q(db, A, 'select set_goal_status($1, $2)', [ga, 'archived']);
  assert.equal(await status(), 'archived');
  assert.ok(await fails(db, A, 'select set_goal_status($1, $2)', [ga, 'active']), 'arşivden geri dönülemez');
  assert.ok(await fails(db, A, 'select set_goal_status($1, $2)', [ga, 'matched']), 'matched istemciden verilemez');
});

test('hedef: başkası durum değiştiremez, güncelleyemez; doğrudan güncelleme yoktur', async () => {
  const db = await createDb();
  const ga = await mkGoal(db, A, 'A hedefi');
  assert.match((await fails(db, B, 'select set_goal_status($1, $2)', [ga, 'completed'])) ?? 'BAŞARILI', /Hedef bulunamadı/);
  assert.match((await fails(db, B, "select update_goal($1, 'ele geçirildi', 'Orta')", [ga])) ?? 'BAŞARILI', /Hedef bulunamadı/);
  await q(db, A, "update goals set status = 'completed', title = 'doğrudan' where id = $1", [ga]); // politika yok: etkisiz
  const g = one(await q(db, 'admin', 'select status, title from goals where id = $1', [ga]));
  assert.deepEqual([g.status, g.title], ['active', 'A hedefi']);
});

test('hedef: düzenleme doğrulanır', async () => {
  const db = await createDb();
  const ga = await mkGoal(db, A, 'A hedefi');
  await q(db, A, "select update_goal($1, '  Yeni açıklama  ', 'İleri')", [ga]);
  const g = one(await q(db, 'admin', 'select title, level from goals where id = $1', [ga]));
  assert.deepEqual([g.title, g.level], ['Yeni açıklama', 'İleri']);
  assert.ok(await fails(db, A, "select update_goal($1, 'ab', 'Orta')", [ga]));
  assert.ok(await fails(db, A, "select update_goal($1, 'Geçerli açıklama', 'Uzman')", [ga]));
});

test('hedef: eşleşmiş hedefi tamamlamak ortaklığı bitirir, partnerin hedefi tekrar aktif olur', async () => {
  const db = await createDb();
  const { ga, gb, pid } = await makePartnership(db);
  assert.match((await fails(db, A, 'select set_goal_status($1, $2)', [ga, 'archived'])) ?? 'BAŞARILI', /ortaklığı bitirmelisin/);
  await q(db, A, 'select set_goal_status($1, $2)', [ga, 'completed']);
  const p = one(await q(db, 'admin', 'select status, end_reason from partnerships where id = $1', [pid]));
  assert.deepEqual([p.status, p.end_reason], ['ended', 'goal_completed']);
  assert.equal(one(await q(db, 'admin', 'select status from goals where id = $1', [ga])).status, 'completed');
  assert.equal(one(await q(db, 'admin', 'select status from goals where id = $1', [gb])).status, 'active');
});

test('hedef: doğrudan eklemede durum zorlanamaz, en fazla 10 açık hedef', async () => {
  const db = await createDb();
  assert.ok(await fails(db, A, "insert into goals (user_id, category_id, title, level, status) values ($1, 'study', 'sahte', 'Orta', 'matched')", [A]));
  assert.ok(await fails(db, A, "insert into goals (user_id, category_id, title, level, completed_at) values ($1, 'study', 'sahte', 'Orta', now())", [A]));
  for (let i = 0; i < 10; i++) await q(db, A, "insert into goals (user_id, category_id, title, level) values ($1, 'study', $2, 'Orta')", [A, `hedef ${i}`]);
  assert.match((await fails(db, A, "insert into goals (user_id, category_id, title, level) values ($1, 'study', 'on birinci', 'Orta')", [A])) ?? 'BAŞARILI', /En fazla 10/);
  // arşivlenen hedef sayıya girmez
  const g = one(await q(db, A, 'select id from goals limit 1')).id;
  await q(db, A, 'select set_goal_status($1, $2)', [g, 'archived']);
  await q(db, A, "insert into goals (user_id, category_id, title, level) values ($1, 'study', 'yeniden olur', 'Orta')", [A]);
});

test('hedef: kullanılmamış hedef silinebilir, geçmişi olan silinemez', async () => {
  const db = await createDb();
  const ga = await mkGoal(db, A, 'silinecek');
  await q(db, A, 'delete from goals where id = $1', [ga]);
  assert.equal((await q(db, 'admin', 'select * from goals where id = $1', [ga])).length, 0);
  const { ga: matched } = await makePartnership(db);
  await q(db, A, 'delete from goals where id = $1', [matched]); // matched: politika izin vermez
  assert.equal((await q(db, 'admin', 'select * from goals where id = $1', [matched])).length, 1);
});

// ------------------------------------------------------------------ ortaklık ve istek
test('ortaklığı bitir: sadece üyeler bitirir; geçmiş korunur, sayaçlar durur', async () => {
  const db = await createDb();
  const { pid, ga, gb } = await makePartnership(db);
  assert.match((await fails(db, C, 'select end_partnership($1)', [pid])) ?? 'BAŞARILI', /Yetkin yok/);
  await q(db, B, 'select check_in($1, null)', [pid]);
  await q(db, A, 'select end_partnership($1)', [pid]);
  const p = one(await q(db, 'admin', 'select status, end_reason, ended_by, total_check_ins from partnerships where id = $1', [pid]));
  assert.deepEqual([p.status, p.end_reason, p.ended_by, p.total_check_ins], ['ended', 'user', A, 1]);
  assert.equal((await q(db, 'admin', 'select * from check_ins')).length, 1);
  assert.deepEqual((await q(db, 'admin', 'select status from goals where id in ($1, $2)', [ga, gb])).map((g) => g.status), ['active', 'active']);
  await q(db, B, 'select end_partnership($1)', [pid]); // ikinci kez: zararsız
  assert.equal((await q(db, A, 'select * from partnerships')).length, 1, 'bitmiş ortaklık geçmişte görünür kalmalı');
});

test('isteği geri çek: sadece gönderen, sadece bekleyen', async () => {
  const db = await createDb();
  const ga = await mkGoal(db, A, 'A hedefi');
  const gb = await mkGoal(db, B, 'B hedefi');
  const req = one(await q(db, A, 'select send_request($1, $2) as id', [ga, gb])).id;
  assert.match((await fails(db, B, 'select cancel_request($1)', [req])) ?? 'BAŞARILI', /İstek bulunamadı/);
  assert.match((await fails(db, C, 'select cancel_request($1)', [req])) ?? 'BAŞARILI', /İstek bulunamadı/);
  await q(db, A, 'select cancel_request($1)', [req]);
  assert.equal(one(await q(db, 'admin', 'select status from partner_requests where id = $1', [req])).status, 'cancelled');
  assert.ok(await fails(db, A, 'select cancel_request($1)', [req]));
  assert.equal((await discover(db, A)).length, 1, 'geri çekilen istek keşfe geri döner');
});

test('kısıtlanmış kullanıcı istek/mesaj gönderemez, hedef ekleyemez', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  const gc = await mkGoal(db, C, 'C hedefi');
  await q(db, 'admin', 'update profiles set suspended_at = now() where id = $1', [A]);
  assert.match((await fails(db, A, 'select send_request(gen_random_uuid(), $1)', [gc])) ?? 'BAŞARILI', /kısıtlanmış/);
  assert.ok(await fails(db, A, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3)', [pid, A, 'x']));
  assert.ok(await fails(db, A, "insert into goals (user_id, category_id, title, level) values ($1, 'study', 'yeni', 'Orta')", [A]));
});

test('engellenenler listesi: engelleyen adları görür, engellenen ve üçüncü kişi görmez', async () => {
  const db = await createDb();
  await q(db, A, 'insert into blocks (blocker_id, blocked_id) values ($1, $2)', [A, B]);
  const mine = await q(db, A, 'select * from my_blocks()');
  assert.deepEqual(mine.map((r) => [r.blocked_id, r.username]), [[B, 'veli_test']]);
  assert.equal((await q(db, B, 'select * from my_blocks()')).length, 0);
  assert.equal((await q(db, C, 'select * from my_blocks()')).length, 0);
  assert.match((await fails(db, null, 'select * from my_blocks()')) ?? 'BAŞARILI', /permission denied/);
});

// ------------------------------------------------------------------ şikayet ve admin
test('şikayet: alanlar doğrulanır, kendini/başkası adına şikayet edilemez, durum zorlanamaz', async () => {
  const db = await createDb();
  assert.equal(await fails(db, A, "insert into reports (reporter_id, reported_id, category, description) values ($1, $2, 'spam', 'reklam yapıyor')", [A, B]), null);
  assert.ok(await fails(db, A, "insert into reports (reporter_id, reported_id, category) values ($1, $1, 'spam')", [A]), 'kendini şikayet');
  assert.ok(await fails(db, A, "insert into reports (reporter_id, reported_id, category) values ($1, $2, 'spam')", [B, C]), 'başkası adına');
  assert.ok(await fails(db, A, "insert into reports (reporter_id, reported_id, category) values ($1, $2, 'uydurma')", [A, B]), 'geçersiz kategori');
  assert.ok(await fails(db, A, "insert into reports (reporter_id, reported_id, category, status) values ($1, $2, 'spam', 'resolved')", [A, B]), 'durum zorlanamaz');
  assert.ok(await fails(db, A, "insert into reports (reporter_id, reported_id, category, admin_note) values ($1, $2, 'spam', 'notum')", [A, B]));
});

test('şikayet: yalnızca görebildiğin mesaj/ortaklık şikayet edilebilir, kendi şikayetlerini görürsün', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  const msg = one(await q(db, B, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3) returning id', [pid, B, 'kötü söz'])).id;
  assert.equal(await fails(db, A, "insert into reports (reporter_id, reported_id, category, message_id, partnership_id) values ($1, $2, 'harassment', $3, $4)", [A, B, msg, pid]), null);
  assert.ok(await fails(db, C, "insert into reports (reporter_id, reported_id, category, message_id) values ($1, $2, 'harassment', $3)", [C, B, msg]), 'C bu mesajı göremez');
  assert.ok(await fails(db, C, "insert into reports (reporter_id, reported_id, category, partnership_id) values ($1, $2, 'other', $3)", [C, B, pid]), 'C üye değil');
  assert.equal((await q(db, A, 'select * from reports')).length, 1);
  assert.equal((await q(db, B, 'select * from reports')).length, 0, 'şikayet edilen şikayeti göremez');
  assert.equal((await q(db, C, 'select * from reports')).length, 0);
});

test('şikayet: günde en fazla 10', async () => {
  const db = await createDb();
  for (let i = 0; i < 10; i++) await q(db, A, "insert into reports (reporter_id, reported_id, category) values ($1, $2, 'spam')", [A, B]);
  assert.match((await fails(db, A, "insert into reports (reporter_id, reported_id, category) values ($1, $2, 'spam')", [A, B])) ?? 'BAŞARILI', /çok fazla şikayet/);
});

test('admin: normal kullanıcı hiçbir moderasyon işlemini yapamaz', async () => {
  const db = await createDb();
  await q(db, A, "insert into reports (reporter_id, reported_id, category) values ($1, $2, 'spam')", [A, B]);
  const id = one(await q(db, 'admin', 'select id from reports')).id;
  assert.match((await fails(db, A, "select * from admin_list_reports('pending')")) ?? 'BAŞARILI', /Yetkin yok/);
  assert.match((await fails(db, A, "select admin_resolve_report($1, 'resolved', 'x')", [id])) ?? 'BAŞARILI', /Yetkin yok/);
  assert.match((await fails(db, A, 'select admin_set_suspended($1, true)', [B])) ?? 'BAŞARILI', /Yetkin yok/);
  assert.ok(await fails(db, A, 'insert into admins (user_id) values ($1)', [A]), 'kendini admin yapamaz');
  assert.equal((await q(db, A, 'select * from admins')).length, 0);
  assert.equal(one(await q(db, A, 'select is_admin() as a')).a, false);
  assert.match((await fails(db, null, "select * from admin_list_reports('pending')")) ?? 'BAŞARILI', /permission denied/);
});

test('admin: şikayetleri bağlamıyla listeler, çözer, kullanıcıyı kısıtlar ve ortaklıkları bitirir', async () => {
  const db = await createDb();
  const { pid, gb } = await makePartnership(db);
  const msg = one(await q(db, B, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3) returning id', [pid, B, 'uygunsuz mesaj'])).id;
  // eşleşmiş (aktif olmayan) hedef şikayet edenin göremeyeceği bir kayıttır; ortaklık ve mesaj üzerinden şikayet edilir
  assert.ok(await fails(db, A, "insert into reports (reporter_id, reported_id, category, goal_id) values ($1, $2, 'other', $3)", [A, B, gb]));
  await q(db, A, "insert into reports (reporter_id, reported_id, category, description, message_id, partnership_id) values ($1, $2, 'harassment', 'taciz', $3, $4)", [A, B, msg, pid]);
  const gActive = await mkGoal(db, C, 'C aktif hedef');
  assert.equal(await fails(db, A, "insert into reports (reporter_id, reported_id, category, goal_id) values ($1, $2, 'spam', $3)", [A, C, gActive]), null);
  await q(db, 'admin', "delete from reports where reported_id = $1", [C]);
  await q(db, 'admin', 'insert into admins (user_id) values ($1)', [C]);
  assert.equal(one(await q(db, C, 'select is_admin() as a')).a, true);

  const list = await q(db, C, "select * from admin_list_reports('pending')");
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].reporter_username, list[0].reported_username, list[0].message_body, list[0].category], ['ali_test', 'veli_test', 'uygunsuz mesaj', 'harassment']);

  await q(db, C, "select admin_resolve_report($1, 'reviewing', 'inceleniyor')", [list[0].id]);
  assert.equal((await q(db, C, "select * from admin_list_reports('pending')")).length, 0);
  await q(db, C, 'select admin_set_suspended($1, true)', [B]);
  assert.equal(one(await q(db, 'admin', 'select status from partnerships where id = $1', [pid])).status, 'ended');
  assert.equal(one(await q(db, 'admin', 'select end_reason from partnerships where id = $1', [pid])).end_reason, 'suspended');
  assert.equal((await discover(db, C)).some((r) => r.owner_id === B), false, 'kısıtlı kullanıcı keşifte görünmemeli');
  await q(db, C, "select admin_resolve_report($1, 'resolved', 'kullanıcı kısıtlandı')", [list[0].id]);
  const done = one(await q(db, 'admin', 'select status, resolved_by, resolved_at is not null as ok, admin_note from reports'));
  assert.deepEqual([done.status, done.resolved_by, done.ok, done.admin_note], ['resolved', C, true, 'kullanıcı kısıtlandı']);
  assert.match((await fails(db, C, "select admin_resolve_report($1, 'uydurma', null)", [list[0].id])) ?? 'BAŞARILI', /Geçersiz durum/);
  assert.match((await fails(db, C, 'select admin_set_suspended($1, true)', [C])) ?? 'BAŞARILI', /Kendini/);
  await q(db, C, 'select admin_set_suspended($1, false)', [B]);
  assert.equal(one(await q(db, 'admin', 'select suspended_at from profiles where id = $1', [B])).suspended_at, null);
});
