import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dayKey,
  initialStreak,
  msUntilDayEnd,
  projectedStreak,
  settleDay,
  soloDaysLeft,
  type StreakState,
} from './streak.ts';

const both = { me: true, partner: true };
const none = { me: false, partner: false };
const onlyMe = { me: true, partner: false };
const onlyPartner = { me: false, partner: true };

const withStreak = (n: number): StreakState => ({ ...initialStreak, streak: n, bestStreak: n });

const run = (start: StreakState, days: { me: boolean; partner: boolean }[]) =>
  days.reduce(
    (acc, d) => {
      const r = settleDay(acc.state, d);
      return { state: r.state, broken: acc.broken || r.broken };
    },
    { state: start, broken: false },
  );

test('ikisi yaparsa seri artar', () => {
  assert.equal(settleDay(initialStreak, both).state.streak, 1);
});

test('sadece biri yaparsa da seri artar', () => {
  assert.equal(settleDay(initialStreak, onlyMe).state.streak, 1);
  assert.equal(settleDay(initialStreak, onlyPartner).state.streak, 1);
});

test('ikisi de bir gün yapmazsa seri donar ama bozulmaz', () => {
  const r = settleDay(withStreak(5), none);
  assert.equal(r.broken, false);
  assert.equal(r.state.streak, 5);
  assert.equal(r.state.bothMissRun, 1);
});

test('ikisi de üst üste 2 gün yapmazsa seri bozulur', () => {
  const r = run(withStreak(5), [none, none]);
  assert.equal(r.broken, true);
  assert.equal(r.state.streak, 0);
  assert.equal(r.state.bestStreak, 5);
});

test('aradaki tek yapılan gün ortak kaçırma sayacını sıfırlar', () => {
  const r = run(withStreak(10), [none, onlyMe, none]);
  assert.equal(r.broken, false);
  assert.equal(r.state.streak, 11);
  assert.equal(r.state.bothMissRun, 1);
});

test('seri 5+ iken partner 6 gün yapmazsa seri taşınır, 7. gün bozulur', () => {
  const six = run(withStreak(10), Array(6).fill(onlyMe));
  assert.equal(six.broken, false);
  assert.equal(six.state.streak, 16);
  assert.equal(soloDaysLeft(six.state.missRun.partner, six.state.carryFrom.partner), 0);

  const seven = run(withStreak(10), Array(7).fill(onlyMe));
  assert.equal(seven.broken, true);
  assert.equal(seven.state.streak, 0);
  assert.equal(seven.state.bestStreak, 16);
});

test('seri tam 5 iken de geniş sınır geçerli', () => {
  assert.equal(run(withStreak(5), Array(6).fill(onlyMe)).broken, false);
});

test('seri 5e ulaşmadıysa en fazla 2 gün taşınır, 3. gün bozulur', () => {
  assert.equal(run(withStreak(2), Array(2).fill(onlyMe)).broken, false);
  assert.equal(run(withStreak(2), Array(3).fill(onlyMe)).broken, true);
});

test('sıfırdan başlayan seride partner hiç gelmezse 3. gün bozulur', () => {
  const r = run(initialStreak, Array(3).fill(onlyMe));
  assert.equal(r.broken, true);
  assert.equal(r.state.streak, 0);
});

test('taşırken seri 5i geçse bile sınır genişlemez', () => {
  // kaçırma başladığında seri 4 idi, taşırken 5+ oldu ama sınır yine 2 gün
  const r = run(withStreak(4), Array(3).fill(onlyMe));
  assert.equal(r.broken, true);
});

test('kaçırma dizisi kesilip yeniden başlayınca sınır o anki seriye göre belirlenir', () => {
  // seri 4: partner 1 gün yok, döner (seri 6 olur), sonra tekrar yok -> artık geniş sınır
  const start = run(withStreak(4), [onlyMe, both]).state;
  assert.equal(start.streak, 6);
  assert.equal(run(start, Array(6).fill(onlyMe)).broken, false);
  assert.equal(run(start, Array(7).fill(onlyMe)).broken, true);
});

test('ben yapmazsam da aynı sınırlar geçerli', () => {
  assert.equal(run(withStreak(10), Array(7).fill(onlyPartner)).broken, true);
  assert.equal(run(withStreak(10), Array(6).fill(onlyPartner)).broken, false);
  assert.equal(run(withStreak(1), Array(3).fill(onlyPartner)).broken, true);
});

test('partner arada yapınca tek taşıma sayacı sıfırlanır', () => {
  const r = run(withStreak(10), [...Array(6).fill(onlyMe), both, ...Array(6).fill(onlyMe)]);
  assert.equal(r.broken, false);
});

test('bozulduktan sonra sayaçlar sıfırdan başlar ve dar sınır geçerlidir', () => {
  const broken = run(withStreak(10), [none, none]);
  assert.equal(broken.broken, true);
  assert.deepEqual(broken.state.missRun, { me: 0, partner: 0 });
  assert.equal(run(broken.state, [both]).state.streak, 1);
  assert.equal(run(broken.state, Array(3).fill(onlyMe)).broken, true);
});

test('kuruluş günü kimse yapmadıysa gün sayılmaz, biri yaptıysa normal sayılır', () => {
  const skipped = settleDay(initialStreak, none, { firstDay: true });
  assert.deepEqual(skipped.state, initialStreak);
  assert.equal(skipped.broken, false);
  assert.equal(settleDay(initialStreak, onlyMe, { firstDay: true }).state.streak, 1);
  // kuruluş gününden sonraki ilk boş gün normal kurala tabidir (dondurma)
  const next = run(initialStreak, [none]);
  assert.equal(next.state.bothMissRun, 1);
});

test('seri 4 ile kaçırma: 2 gün taşınır, seri 5 ile 6 gün, seri 10 ile 6 gün', () => {
  for (const [start, ok, bad] of [[4, 2, 3], [5, 6, 7], [10, 6, 7]] as const) {
    assert.equal(run(withStreak(start), Array(ok).fill(onlyMe)).broken, false, `seri ${start}, ${ok} gün`);
    assert.equal(run(withStreak(start), Array(bad).fill(onlyMe)).broken, true, `seri ${start}, ${bad} gün`);
  }
});

test('ikisi de yapmayınca donma, sonra biri gelince taşıma sayaçları ayrı ayrı işler', () => {
  // donma günü her iki tarafın kaçırma dizisini de başlatır (seri 6 iken sınır geniş)
  const r = run(withStreak(6), [none, onlyMe, onlyMe, onlyMe, onlyMe, onlyMe]);
  assert.equal(r.broken, false); // partner 6 gün kaçırdı (1 donma + 5 taşıma)
  assert.equal(run(withStreak(6), [none, ...Array(6).fill(onlyMe)]).broken, true); // 7. kaçırma
});

test('soloDaysLeft sınıra göre kalan günü verir', () => {
  assert.equal(soloDaysLeft(0, 2), 2);
  assert.equal(soloDaysLeft(2, 2), 0);
  assert.equal(soloDaysLeft(2, 12), 4);
  assert.equal(soloDaysLeft(6, 12), 0);
});

test('ekranda bugün en az biri yaptıysa +1 gösterilir', () => {
  const s = withStreak(12);
  assert.equal(projectedStreak(s, none), 12);
  assert.equal(projectedStreak(s, onlyPartner), 13);
});

test('gün 03:00 Türkiye saatinde değişir', () => {
  assert.equal(dayKey(new Date('2026-09-21T02:59:00+03:00')), '2026-09-20');
  assert.equal(dayKey(new Date('2026-09-21T03:00:00+03:00')), '2026-09-21');
  assert.equal(dayKey(new Date('2026-09-21T23:30:00+03:00')), '2026-09-21');
});

test('gün bitimine kalan süre', () => {
  assert.equal(msUntilDayEnd(new Date('2026-09-21T02:00:00+03:00')), 3_600_000);
  assert.equal(msUntilDayEnd(new Date('2026-09-21T15:00:00+03:00')), 12 * 3_600_000);
});
