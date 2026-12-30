// RLS ve yetkilendirme testleri: A, B ortak; C dışarıdan biri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A, B, C, createDb, fails, makePartnership, one, q, twoGoals } from './harness.ts';

test('anon hiçbir tabloyu okuyamaz ve fonksiyon çağıramaz', async () => {
  const db = await createDb();
  await makePartnership(db);
  for (const t of ['profiles', 'goals', 'partner_requests', 'partnerships', 'check_ins', 'messages', 'blocks', 'reports']) {
    assert.equal((await q(db, null, `select * from ${t}`)).length, 0, `anon ${t} okudu`);
  }
  for (const fn of ['send_request(gen_random_uuid(), gen_random_uuid())', 'accept_request(gen_random_uuid())', 'check_in(gen_random_uuid(), null)', 'settle_all()']) {
    assert.match((await fails(db, null, `select ${fn}`)) ?? 'BAŞARILI', /permission denied/, `anon ${fn} çağırabildi`);
  }
});

test('dışarıdan biri (C) ortaklığın hiçbir verisini okuyamaz', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, A, 'select check_in($1, null)', [pid]);
  await q(db, A, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3)', [pid, A, 'merhaba']);
  for (const t of ['partnerships', 'check_ins', 'messages', 'partner_requests']) {
    assert.equal((await q(db, C, `select * from ${t}`)).length, 0, `C ${t} okudu`);
  }
  assert.ok((await q(db, B, 'select * from messages')).length === 1, 'B kendi mesajını görebilmeli');
});

test('C, A-B ortaklığı adına check-in yapamaz', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  assert.match((await fails(db, C, 'select check_in($1, null)', [pid])) ?? 'BAŞARILI', /Yetkin yok/);
  assert.equal((await q(db, 'admin', 'select * from check_ins')).length, 0);
});

test('check-in tablosuna doğrudan yazılamaz ve başkasının kaydı değiştirilemez', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, B, 'select check_in($1, null)', [pid]);
  assert.ok(await fails(db, A, 'insert into check_ins (partnership_id, user_id) values ($1, $2)', [pid, A]), 'A doğrudan check-in ekleyebildi');
  await q(db, A, "update check_ins set note = 'hack'"); // RLS: güncellenecek satır görünmez
  await q(db, A, 'delete from check_ins');
  const rows = await q(db, 'admin', 'select note from check_ins');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].note, null);
});

test('seri ve ortaklık verisi istemciden değiştirilemez', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, A, 'update partnerships set streak = 999 where id = $1', [pid]);
  await q(db, A, 'delete from partnerships where id = $1', [pid]);
  const p = one(await q(db, 'admin', 'select streak from partnerships where id = $1', [pid]));
  assert.equal(p.streak, 0);
  assert.ok(await fails(db, A, "insert into partnerships (user_a, user_b, goal_a, goal_b, category_id, title) select $1, $2, id, id, 'study', 'x' from goals limit 1", [A, B]));
});

test('başkası isteği kabul edemez, sadece alıcı kabul eder', async () => {
  const db = await createDb();
  const { ga, gb } = await twoGoals(db);
  const req = one(await q(db, A, 'select send_request($1, $2) as id', [ga, gb])).id;
  assert.match((await fails(db, C, 'select accept_request($1)', [req])) ?? 'BAŞARILI', /İstek bulunamadı/);
  assert.match((await fails(db, A, 'select accept_request($1)', [req])) ?? 'BAŞARILI', /İstek bulunamadı/, 'gönderen kendi isteğini kabul edemez');
  assert.equal(one(await q(db, 'admin', 'select status from partner_requests where id = $1', [req])).status, 'pending');
  await q(db, C, 'select decline_request($1)', [req]);
  assert.equal(one(await q(db, 'admin', 'select status from partner_requests where id = $1', [req])).status, 'pending', 'C reddedebildi');
});

test('mesaj: dışarıdan gönderilemez, gönderen kimliği taklit edilemez', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  assert.ok(await fails(db, C, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3)', [pid, C, 'içeri girdim']));
  assert.ok(await fails(db, A, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3)', [pid, B, 'B adına']));
  assert.equal((await q(db, 'admin', 'select * from messages')).length, 0);
});

test('başkasının hedefi ve profili değiştirilemez', async () => {
  const db = await createDb();
  const { ga } = await twoGoals(db);
  await q(db, B, "update goals set title = 'ele geçirildi' where id = $1", [ga]);
  await q(db, B, 'delete from goals where id = $1', [ga]);
  assert.equal(one(await q(db, 'admin', 'select title from goals where id = $1', [ga])).title, 'A hedefi');
  await q(db, B, "update profiles set username = 'hack' where id = $1", [A]);
  assert.equal(one(await q(db, 'admin', 'select username from profiles where id = $1', [A])).username, 'ali_test');
});

test('kendi adına olmayan hedef eklenemez', async () => {
  const db = await createDb();
  assert.ok(await fails(db, A, "insert into goals (user_id, category_id, title, level) values ($1, 'study', 'sahte', 'Orta')", [B]));
});

test('engelleme: iki yönde hedef görünmez, istek ve yeni mesaj engellenir', async () => {
  const db = await createDb();
  const { ga, gb } = await twoGoals(db);
  await q(db, A, 'insert into blocks (blocker_id, blocked_id) values ($1, $2)', [A, B]);
  assert.equal((await q(db, B, "select id from goals where id = $1", [ga])).length, 0, 'engellenen, engelleyenin hedefini gördü');
  assert.equal((await q(db, A, "select id from goals where id = $1", [gb])).length, 0, 'engelleyen, engellenenin hedefini gördü');
  assert.ok(await fails(db, B, 'select send_request($1, $2)', [gb, ga]));
  assert.ok(await fails(db, A, 'select send_request($1, $2)', [ga, gb]));
});

test('engelleme bilgisi başkalarına sızmaz', async () => {
  const db = await createDb();
  await q(db, A, 'insert into blocks (blocker_id, blocked_id) values ($1, $2)', [A, B]);
  assert.equal((await q(db, B, 'select * from blocks')).length, 0, 'engellenen, engelleyeni gördü');
  assert.equal((await q(db, C, 'select * from blocks')).length, 0);
  assert.equal(one(await q(db, C, 'select is_blocked_pair($1, $2) as b', [A, B])).b, false, 'C, A-B engelini öğrenebildi');
});

test('aynı gün ikinci check-in kayıt ve sayaç oluşturmaz', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, A, 'select check_in($1, null)', [pid]);
  await q(db, A, 'select check_in($1, null)', [pid]);
  assert.equal((await q(db, 'admin', 'select * from check_ins')).length, 1);
  assert.equal(one(await q(db, 'admin', 'select total_check_ins from partnerships where id = $1', [pid])).total_check_ins, 1);
});

test('aynı hedeften aynı kişiye ikinci bekleyen istek gönderilemez', async () => {
  const db = await createDb();
  const { ga, gb } = await twoGoals(db);
  await q(db, A, 'select send_request($1, $2)', [ga, gb]);
  assert.ok(await fails(db, A, 'select send_request($1, $2)', [ga, gb]), 'aynı istek tekrar gönderildi');
  // aynı kişinin ikinci hedefine, aynı kaynak hedeften ikinci istek
  const gb2 = one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level) values ($1, 'study', 'B ikinci', 'Orta') returning id", [B])).id;
  assert.ok(await fails(db, A, 'select send_request($1, $2)', [ga, gb2]), 'aynı kişiye ikinci aktif istek gönderildi');
});

test('karşı taraf zaten istek göndermişse ters yönde istek açılmaz', async () => {
  const db = await createDb();
  const { ga, gb } = await twoGoals(db);
  await q(db, A, 'select send_request($1, $2)', [ga, gb]);
  assert.ok(await fails(db, B, 'select send_request($1, $2)', [gb, ga]), 'çift yönlü bekleyen istek oluştu');
});

test('eşleşmiş hedef başka bir istekte kullanılamaz, ikinci ortaklık oluşmaz', async () => {
  const db = await createDb();
  const { ga, gb } = await twoGoals(db);
  const gc = one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level) values ($1, 'study', 'C hedefi', 'Orta') returning id", [C])).id;
  const r1 = one(await q(db, A, 'select send_request($1, $2) as id', [ga, gb])).id;
  const r2 = one(await q(db, C, 'select send_request($1, $2) as id', [gc, gb])).id;
  await q(db, B, 'select accept_request($1)', [r1]);
  assert.ok(await fails(db, B, 'select accept_request($1)', [r2]), 'B ikinci ortaklığı kabul edebildi');
  assert.equal((await q(db, 'admin', 'select * from partnerships')).length, 1);
  assert.equal(one(await q(db, 'admin', 'select status from partner_requests where id = $1', [r2])).status, 'declined');
});

test('ortak hedefi eşleşmiş biri için yeni istek gönderilemez', async () => {
  const db = await createDb();
  const { ga, gb } = await makePartnership(db).then((r) => ({ ga: r.ga, gb: r.gb }));
  const gc = one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level) values ($1, 'study', 'C hedefi', 'Orta') returning id", [C])).id;
  assert.ok(await fails(db, C, 'select send_request($1, $2)', [gc, gb]), 'eşleşmiş hedefe istek gönderildi');
  void ga;
});
