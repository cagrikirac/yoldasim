// 0004 ile gelen davranışlar: kategori/durum doğrulaması, engelleme sonrası erişim, ortaklık kapanışı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A, B, C, createDb, fails, makePartnership, one, q, twoGoals } from './harness.ts';

test('istek: farklı kategorideki hedefler eşleştirilemez (sunucu tarafı)', async () => {
  const db = await createDb();
  const ga = one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level) values ($1, 'sport', 'Koşu', 'Orta') returning id", [A])).id;
  const gb = one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level) values ($1, 'study', 'Ders', 'Orta') returning id", [B])).id;
  assert.match((await fails(db, A, 'select send_request($1, $2)', [ga, gb])) ?? 'BAŞARILI', /aynı kategoride/);
});

test('istek: duraklatılmış ya da tamamlanmış hedef için istek gönderilemez', async () => {
  const db = await createDb();
  const { ga, gb } = await twoGoals(db);
  for (const status of ['paused', 'completed', 'archived']) {
    await q(db, 'admin', 'update goals set status = $2 where id = $1', [gb, status]);
    assert.ok(await fails(db, A, 'select send_request($1, $2)', [ga, gb]), `${status} hedefe istek gönderildi`);
  }
});

test('istek kabul edilirken hedef artık aktif değilse ortaklık kurulmaz, istek reddedilir', async () => {
  const db = await createDb();
  const { ga, gb } = await twoGoals(db);
  const req = one(await q(db, A, 'select send_request($1, $2) as id', [ga, gb])).id;
  await q(db, 'admin', "update goals set status = 'paused' where id = $1", [ga]);
  assert.equal(one(await q(db, B, 'select accept_request($1) as id', [req])).id, null);
  assert.equal((await q(db, 'admin', 'select * from partnerships')).length, 0);
  assert.equal(one(await q(db, 'admin', 'select status from partner_requests where id = $1', [req])).status, 'declined');
});

test('kabul: iki hedef de matched olur, ortaklık iki hedefe ve iki kullanıcıya bağlanır', async () => {
  const db = await createDb();
  const { ga, gb, pid } = await makePartnership(db);
  const p = one(await q(db, 'admin', 'select * from partnerships where id = $1', [pid]));
  assert.deepEqual([p.user_a, p.user_b, p.goal_a, p.goal_b], [A, B, ga, gb]);
  assert.equal(p.status, 'active');
  const goals = await q(db, 'admin', 'select status from goals order by title');
  assert.deepEqual(goals.map((g) => g.status), ['matched', 'matched']);
});

test('aynı iki hedef arasında ikinci aktif ortaklık kurulamaz', async () => {
  const db = await createDb();
  const { ga, gb } = await makePartnership(db);
  assert.match(
    (await fails(db, 'admin', "insert into partnerships (user_a, user_b, goal_a, goal_b, category_id, title) values ($1, $2, $3, $4, 'study', 'kopya')", [A, B, ga, gb])) ?? 'BAŞARILI',
    /zaten aktif bir ortaklıkta/,
  );
  // çapraz kullanım (goal_b başka bir ortaklıkta goal_a olarak) da engellenir
  assert.match(
    (await fails(db, 'admin', "insert into partnerships (user_a, user_b, goal_a, goal_b, category_id, title) values ($1, $2, $3, $4, 'study', 'çapraz')", [B, A, gb, ga])) ?? 'BAŞARILI',
    /zaten aktif bir ortaklıkta/,
  );
});

test('engelleme mevcut ortaklığı bitirir, hedefler tekrar aktif olur, sohbet iki taraftan da kapanır', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, A, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3)', [pid, A, 'merhaba']);
  assert.equal((await q(db, B, 'select * from messages')).length, 1);

  await q(db, A, 'insert into blocks (blocker_id, blocked_id) values ($1, $2)', [A, B]);

  const p = one(await q(db, 'admin', 'select status, end_reason, ended_by from partnerships where id = $1', [pid]));
  assert.deepEqual([p.status, p.end_reason, p.ended_by], ['ended', 'blocked', A]);
  assert.deepEqual((await q(db, 'admin', 'select status from goals')).map((g) => g.status), ['active', 'active']);
  // mesaj geçmişi iki tarafa da görünmez, yeni mesaj yazılamaz
  assert.equal((await q(db, A, 'select * from messages')).length, 0, 'engelleyen mesajları hâlâ görüyor');
  assert.equal((await q(db, B, 'select * from messages')).length, 0, 'engellenen mesajları hâlâ görüyor');
  assert.ok(await fails(db, A, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3)', [pid, A, 'x']));
  assert.ok(await fails(db, B, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3)', [pid, B, 'x']));
  assert.ok(await fails(db, B, 'select check_in($1, null)', [pid]));
  // kayıtlar silinmez (moderasyon ve istatistik için korunur)
  assert.equal((await q(db, 'admin', 'select * from messages')).length, 1);
});

test('engelleme bekleyen istekleri reddeder', async () => {
  const db = await createDb();
  const { ga, gb } = await twoGoals(db);
  const req = one(await q(db, A, 'select send_request($1, $2) as id', [ga, gb])).id;
  await q(db, B, 'insert into blocks (blocker_id, blocked_id) values ($1, $2)', [B, A]);
  assert.equal(one(await q(db, 'admin', 'select status from partner_requests where id = $1', [req])).status, 'declined');
  assert.equal((await q(db, B, 'select * from partner_requests')).length, 1); // geçmiş kaydı sahibi görebilir
});

test('engel çifti birbirinin profilini göremez, üçüncü kişi ikisini de görür', async () => {
  const db = await createDb();
  await q(db, A, 'insert into blocks (blocker_id, blocked_id) values ($1, $2)', [A, B]);
  assert.equal((await q(db, A, 'select * from profiles where id = $1', [B])).length, 0);
  assert.equal((await q(db, B, 'select * from profiles where id = $1', [A])).length, 0);
  assert.equal((await q(db, A, 'select * from profiles where id = $1', [A])).length, 1, 'kendi profilini görmeli');
  assert.equal((await q(db, C, 'select * from profiles')).length, 3);
});

test('engeli kaldırınca görünürlük geri gelir', async () => {
  const db = await createDb();
  await q(db, A, 'insert into blocks (blocker_id, blocked_id) values ($1, $2)', [A, B]);
  await q(db, A, 'delete from blocks where blocked_id = $1', [B]);
  assert.equal((await q(db, A, 'select * from profiles where id = $1', [B])).length, 1);
  assert.equal((await q(db, B, 'select * from blocks')).length, 0);
});

test('bitmiş ortaklıkta geçmiş sohbet okunur ama yeni mesaj ve check-in yapılamaz', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, A, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3)', [pid, A, 'eski mesaj']);
  await q(db, 'admin', "select end_partnership_internal($1, $2, 'user')", [pid, A]);
  assert.equal((await q(db, B, 'select * from messages')).length, 1, 'geçmiş sohbet kayboldu');
  assert.ok(await fails(db, B, 'insert into messages (partnership_id, sender_id, body) values ($1, $2, $3)', [pid, B, 'yeni']));
  assert.match((await fails(db, B, 'select check_in($1, null)', [pid])) ?? 'BAŞARILI', /aktif değil/);
  assert.deepEqual((await q(db, 'admin', 'select status from goals')).map((g) => g.status), ['active', 'active']);
});

test('ortaklık kapanırken biten günler işlenir, istatistikler korunur', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, 'admin', "update partnerships set created_at = now() - interval '4 days', last_settled_day = current_day() - 5 where id = $1", [pid]);
  await q(db, 'admin', "insert into check_ins (partnership_id, user_id, day) values ($1, $2, current_day() - 4), ($1, $3, current_day() - 3), ($1, $2, current_day() - 2)", [pid, A, B]);
  await q(db, 'admin', "select end_partnership_internal($1, $2, 'user')", [pid, A]);
  const p = one(await q(db, 'admin', 'select status, streak, best_streak, total_check_ins from partnerships where id = $1', [pid]));
  assert.equal(p.status, 'ended');
  assert.equal(p.streak, 3);
  assert.equal(p.best_streak, 3);
});

test('check-in: hedefi artık matched olmayan kullanıcı check-in yapamaz', async () => {
  const db = await createDb();
  const { pid, ga } = await makePartnership(db);
  await q(db, 'admin', "update goals set status = 'archived' where id = $1", [ga]);
  assert.match((await fails(db, A, 'select check_in($1, null)', [pid])) ?? 'BAŞARILI', /hedefi artık aktif değil/);
});

test('kötüye kullanım sınırı: aynı anda en fazla 20 bekleyen istek', async () => {
  const db = await createDb();
  const D = 'dddddddd-0000-0000-0000-00000000000d';
  await q(db, 'admin', "insert into auth.users (id, email) values ($1, 'd@test.dev')", [D]);
  await q(db, 'admin', "insert into profiles (id, username) values ($1, 'dora_test')", [D]);
  const goalOf = async (uid: string, title: string) =>
    one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level) values ($1, 'study', $2, 'Orta') returning id", [uid, title])).id;
  const [gb, gc, gd] = [await goalOf(B, 'B hedefi'), await goalOf(C, 'C hedefi'), await goalOf(D, 'D hedefi')];
  const mine: string[] = [];
  for (let i = 0; i < 10; i++) mine.push(await goalOf(A, `A hedef ${i}`)); // bir kullanıcı en fazla 10 hedef açabilir
  for (const target of [gb, gc]) for (const g of mine) await q(db, A, 'select send_request($1, $2)', [g, target]);
  assert.match((await fails(db, A, 'select send_request($1, $2)', [mine[0], gd])) ?? 'BAŞARILI', /Çok fazla bekleyen/);
});
