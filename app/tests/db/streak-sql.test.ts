// Seri mantığının veritabanı karşılığı: TypeScript referans motoruyla birebir aynı sonucu vermeli.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { initialStreak, settleDay, type StreakState } from '../../src/lib/streak.ts';
import { A, B, createDb, fails, makePartnership, one, q } from './harness.ts';

const BASE = '2026-03-01'; // kuruluş günü (UTC takvim günü = Türkiye 03:00 sınırı)
const dayOf = (offset: number) => new Date(Date.parse(BASE + 'T00:00:00Z') + offset * 86_400_000).toISOString().slice(0, 10);

type Day = [boolean, boolean]; // [A yaptı mı, B yaptı mı]

// Verilen gün dizisi için ortaklık kurar: ortaklık BASE gününde kurulmuş, check-in'ler elle yazılmış.
async function scenario(db: PGlite, days: Day[]): Promise<string> {
  const ga = one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level, status) values ($1, 'study', 'A hedefi', 'Orta', 'archived') returning id", [A])).id;
  const gb = one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level, status) values ($1, 'study', 'B hedefi', 'Orta', 'archived') returning id", [B])).id;
  const pid = one(await q(db, 'admin',
    `insert into partnerships (user_a, user_b, goal_a, goal_b, category_id, title, created_at, last_settled_day)
     values ($1, $2, $3, $4, 'study', 't', $5::timestamptz, $6::date) returning id`,
    [A, B, ga, gb, BASE + 'T10:00:00Z', dayOf(-1)])).id;
  for (let i = 0; i < days.length; i++) {
    if (days[i][0]) await q(db, 'admin', 'insert into check_ins (partnership_id, user_id, day) values ($1, $2, $3)', [pid, A, dayOf(i)]);
    if (days[i][1]) await q(db, 'admin', 'insert into check_ins (partnership_id, user_id, day) values ($1, $2, $3)', [pid, B, dayOf(i)]);
  }
  return pid;
}

function reference(days: Day[]): StreakState {
  let s = initialStreak;
  days.forEach(([a, b], i) => {
    s = settleDay(s, { me: a, partner: b }, { firstDay: i === 0 }).state;
  });
  return s;
}

async function row(db: PGlite, pid: string) {
  return one(await q(db, 'admin', 'select streak, best_streak, both_miss_run, miss_run_a, miss_run_b, carry_from_a, carry_from_b, last_settled_day::text as last from partnerships where id = $1', [pid]));
}

function expectMatches(actual: any, ref: StreakState, label: string) {
  assert.deepEqual(
    { streak: actual.streak, best: actual.best_streak, both: actual.both_miss_run, ma: actual.miss_run_a, mb: actual.miss_run_b, ca: actual.carry_from_a, cb: actual.carry_from_b },
    { streak: ref.streak, best: ref.bestStreak, both: ref.bothMissRun, ma: ref.missRun.me, mb: ref.missRun.partner, ca: ref.carryFrom.me, cb: ref.carryFrom.partner },
    label,
  );
}

const fmt = (days: Day[]) => days.map(([a, b]) => (a && b ? 'AB' : a ? 'A-' : b ? '-B' : '--')).join(' ');

// Tekrarlanabilir rastgelelik
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDays(rand: () => number): Day[] {
  const len = 1 + Math.floor(rand() * 24);
  // farklı "kişilikler": her iki taraf ne kadar sık yapıyor
  const pa = [0.9, 0.6, 0.3, 0.05][Math.floor(rand() * 4)];
  const pb = [0.9, 0.6, 0.3, 0.05][Math.floor(rand() * 4)];
  const days: Day[] = [];
  for (let i = 0; i < len; i++) {
    // ara sıra bir tarafın uzun bir "kaybolma" dizisi
    days.push([rand() < pa, rand() < pb]);
  }
  return days;
}

test('SQL ve TypeScript motoru 300 rastgele senaryoda birebir aynı sonucu verir', async () => {
  const db = await createDb();
  const rand = mulberry32(20260921);
  for (let n = 0; n < 300; n++) {
    const days = randomDays(rand);
    const pid = await scenario(db, days);
    await q(db, 'admin', 'select settle_partnership($1, $2::date)', [pid, dayOf(days.length - 1)]);
    expectMatches(await row(db, pid), reference(days), `senaryo ${n}: ${fmt(days)}`);
  }
});

test('uzun kaybolma dizileri (kenar durumlar) TypeScript ile aynı sonucu verir', async () => {
  const db = await createDb();
  const solo = (n: number, d: Day): Day[] => Array(n).fill(d);
  const cases: Day[][] = [
    [...solo(3, [true, true]), ...solo(6, [true, false])],                  // seri 3: B kaybolur -> sınır dar
    [...solo(5, [true, true]), ...solo(6, [true, false])],                  // seri 5: 6 gün taşınır
    [...solo(5, [true, true]), ...solo(7, [true, false])],                  // seri 5: 7. gün bozar
    [...solo(10, [true, true]), ...solo(6, [false, true]), [true, true], ...solo(6, [false, true])], // geri dönüp tekrar kaybolur
    [...solo(4, [true, true]), [true, false], [true, false], [true, false]], // seri 4: 3. gün bozar
    [[false, false], [false, false], [true, true]],                          // kuruluş günü boş, sonra boş: donma
    [[true, true], [false, false], [false, false], [true, true]],           // 2 ardışık boş gün
    [[true, true], [false, false], [true, false], [false, false], [true, true]],
    [[false, false], [false, false], [false, false], [true, true]],         // kuruluş günü sayılmaz, 2 gün sonra bozulur
  ];
  for (const [i, days] of cases.entries()) {
    const pid = await scenario(db, days);
    await q(db, 'admin', 'select settle_partnership($1, $2::date)', [pid, dayOf(days.length - 1)]);
    expectMatches(await row(db, pid), reference(days), `durum ${i}: ${fmt(days)}`);
  }
});

test('gün gün işlemek ile toplu işlemek aynı sonucu verir (cron bir gün kaçırırsa telafi eder)', async () => {
  const db = await createDb();
  const rand = mulberry32(7);
  for (let n = 0; n < 30; n++) {
    const days = randomDays(rand);
    const bulk = await scenario(db, days);
    const daily = await scenario(db, days);
    await q(db, 'admin', 'select settle_partnership($1, $2::date)', [bulk, dayOf(days.length - 1)]);
    for (let i = 0; i < days.length; i++) await q(db, 'admin', 'select settle_partnership($1, $2::date)', [daily, dayOf(i)]);
    const [x, y] = [await row(db, bulk), await row(db, daily)];
    assert.deepEqual(x, y, `senaryo ${n}: ${fmt(days)}`);
  }
});

test('aynı gün iki kez işlenirse seri ikinci kez artmaz (idempotent)', async () => {
  const db = await createDb();
  const days: Day[] = [[true, true], [true, false], [false, true]];
  const pid = await scenario(db, days);
  const through = dayOf(2);
  const first = one(await q(db, 'admin', 'select settle_partnership($1, $2::date) as changed', [pid, through]));
  const afterFirst = await row(db, pid);
  const second = one(await q(db, 'admin', 'select settle_partnership($1, $2::date) as changed', [pid, through]));
  assert.equal(first.changed, true);
  assert.equal(second.changed, false, 'ikinci çalıştırma bir şey değiştirdi');
  assert.deepEqual(await row(db, pid), afterFirst);
  assert.equal(afterFirst.streak, 3);
  // Geçmiş bir güne geri dönmek de etkisizdir
  await q(db, 'admin', 'select settle_partnership($1, $2::date)', [pid, dayOf(0)]);
  assert.deepEqual(await row(db, pid), afterFirst);
});

test('işlenmiş bir güne sonradan yazılan check-in seriyi değiştirmez', async () => {
  const db = await createDb();
  const pid = await scenario(db, [[true, true], [false, false]]);
  await q(db, 'admin', 'select settle_partnership($1, $2::date)', [pid, dayOf(1)]);
  const before = await row(db, pid);
  await q(db, 'admin', 'insert into check_ins (partnership_id, user_id, day) values ($1, $2, $3)', [pid, A, dayOf(1)]);
  await q(db, 'admin', 'select settle_partnership($1, $2::date)', [pid, dayOf(1)]);
  assert.deepEqual(await row(db, pid), before);
});

test('settle_all: dünü işler, ikinci çalıştırma hiçbir şeyi değiştirmez', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  // ortaklığı 3 gün önce kurulmuş gibi göster: bugünün UTC gününe göre
  await q(db, 'admin', "update partnerships set created_at = now() - interval '3 days', last_settled_day = current_day() - 4 where id = $1", [pid]);
  await q(db, 'admin', "insert into check_ins (partnership_id, user_id, day) values ($1, $2, current_day() - 3), ($1, $3, current_day() - 2)", [pid, A, B]);
  const n1 = one(await q(db, 'admin', 'select settle_all() as n')).n;
  const afterFirst = await row(db, pid);
  const n2 = one(await q(db, 'admin', 'select settle_all() as n')).n;
  assert.equal(n1, 1);
  assert.equal(n2, 0);
  assert.deepEqual(await row(db, pid), afterFirst);
  // gün-3: A, gün-2: B, gün-1: kimse -> 2 gün başarılı, 1 gün donma
  assert.equal(afterFirst.streak, 2);
  assert.equal(afterFirst.both_miss_run, 1);
  assert.equal(one(await q(db, 'admin', "select (last_settled_day = current_day() - 1) as ok from partnerships where id = $1", [pid])).ok, true);
});

test('bitmiş ortaklık gün kapanışında işlenmez', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, 'admin', "update partnerships set status = 'ended', last_settled_day = current_day() - 5 where id = $1", [pid]);
  assert.equal(one(await q(db, 'admin', 'select settle_all() as n')).n, 0);
});

test('Türkiye 03:00 gün sınırı: 02:59 önceki güne, 03:00 yeni güne yazılır (DST yok, UTC+3 sabit)', async () => {
  const db = await createDb();
  const d = async (ts: string) => one(await q(db, 'admin', "select (($1::timestamptz) at time zone 'utc')::date::text as d", [ts])).d;
  assert.equal(await d('2026-09-21T02:59:59+03:00'), '2026-09-20');
  assert.equal(await d('2026-09-21T03:00:00+03:00'), '2026-09-21');
  assert.equal(await d('2026-09-21T23:59:59+03:00'), '2026-09-21');
  // Türkiye'de yaz/kış saati geçişi 2016'dan beri yok; ilgili tarihlerde de sınır değişmez
  assert.equal(await d('2026-03-29T02:59:00+03:00'), '2026-03-28');
  assert.equal(await d('2026-10-25T03:00:00+03:00'), '2026-10-25');
  // current_day() ile aynı ifadeyi kullanıyor mu?
  const cd = one(await q(db, 'admin', "select (current_day() = (now() at time zone 'utc')::date) as same")).same;
  assert.equal(cd, true);
});

test('check-in yalnızca bugünün gününe yazılır ve tekrar basmak ikinci kayıt açmaz', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  await q(db, A, 'select check_in($1, null)', [pid]);
  await q(db, A, 'select check_in($1, null)', [pid]);
  await q(db, B, 'select check_in($1, null)', [pid]);
  const rows = await q(db, 'admin', "select user_id, (day = current_day()) as today from check_ins order by user_id");
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.today));
  assert.equal(one(await q(db, 'admin', 'select total_check_ins from partnerships where id = $1', [pid])).total_check_ins, 2);
});

test('settle_partnership ve settle_all istemciden çağrılamaz', async () => {
  const db = await createDb();
  const { pid } = await makePartnership(db);
  for (const who of [A, null]) {
    assert.match((await fails(db, who, 'select settle_all()')) ?? 'BAŞARILI', /permission denied/);
    assert.match((await fails(db, who, "select settle_partnership($1, current_day())", [pid])) ?? 'BAŞARILI', /permission denied/);
  }
});
