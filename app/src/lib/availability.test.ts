import { test } from 'node:test';
import assert from 'node:assert/strict';
import { key, overlapLabel, overlapMinutes, selectionToSlots, slotsToSelection, summarize, toggle, type Slot } from './availability.ts';

test('seçim aralığa çevrilir, yan yana zaman dilimleri birleşir', () => {
  const sel = new Set([key(0, 'evening'), key(0, 'night'), key(2, 'morning')]);
  assert.deepEqual(selectionToSlots(sel), [
    { weekday: 0, start_min: 1080, end_min: 1440 },
    { weekday: 2, start_min: 360, end_min: 720 },
  ]);
});

test('ayrık zaman dilimleri ayrı aralık olur', () => {
  const slots = selectionToSlots(new Set([key(1, 'morning'), key(1, 'evening')]));
  assert.deepEqual(slots, [
    { weekday: 1, start_min: 360, end_min: 720 },
    { weekday: 1, start_min: 1080, end_min: 1320 },
  ]);
});

test('aralıklar geri seçime çevrilince aynı sonuç çıkar (gidiş-dönüş)', () => {
  const sel = new Set([key(0, 'evening'), key(0, 'night'), key(4, 'afternoon'), key(6, 'morning'), key(6, 'afternoon')]);
  assert.deepEqual([...slotsToSelection(selectionToSlots(sel))].sort(), [...sel].sort());
});

test('bir zaman dilimini kısmen kapsayan aralık seçili sayılmaz', () => {
  const partial: Slot[] = [{ weekday: 0, start_min: 1100, end_min: 1200 }];
  assert.equal(slotsToSelection(partial).size, 0);
});

test('toggle orijinali değiştirmez', () => {
  const a = new Set<string>();
  const b = toggle(a, 3, 'night');
  assert.equal(a.size, 0);
  assert.ok(b.has('3:night'));
  assert.equal(toggle(b, 3, 'night').size, 0);
});

test('sunucuya giden aralıklar geçerli sınırlarda ve çakışmaz', () => {
  const all = new Set<string>();
  for (let d = 0; d < 7; d++) for (const b of ['morning', 'afternoon', 'evening', 'night'] as const) all.add(key(d, b));
  const slots = selectionToSlots(all);
  assert.equal(slots.length, 7); // her gün tek birleşik aralık
  for (const s of slots) assert.ok(s.start_min >= 0 && s.end_min <= 1440 && s.end_min > s.start_min);
});

test('özet: hafta içi, hafta sonu, her gün ve tek tek günler', () => {
  const weekdayEvening = new Set([0, 1, 2, 3, 4].map((d) => key(d, 'evening')));
  assert.deepEqual(summarize(selectionToSlots(weekdayEvening)), ['Akşam · Hafta içi']);
  const weekend = new Set([5, 6].map((d) => key(d, 'morning')));
  assert.deepEqual(summarize(selectionToSlots(weekend)), ['Sabah · Hafta sonu']);
  const some = new Set([key(0, 'night'), key(2, 'night')]);
  assert.deepEqual(summarize(selectionToSlots(some)), ['Gece · Pzt Çar']);
  const every = new Set([0, 1, 2, 3, 4, 5, 6].map((d) => key(d, 'afternoon')));
  assert.deepEqual(summarize(selectionToSlots(every)), ['Öğleden sonra · Her gün']);
  assert.deepEqual(summarize([]), []);
});

test('ortak süre etiketi', () => {
  assert.equal(overlapLabel(0), null);
  assert.equal(overlapLabel(-5), null);
  assert.equal(overlapLabel(45), 'Haftada 45 dk ortak');
  assert.equal(overlapLabel(120), 'Haftada 2 saat ortak');
  assert.equal(overlapLabel(150), 'Haftada 2,5 saat ortak');
});

test('istemci ve sunucu ortak süre hesabı aynı mantığı kullanır', () => {
  const a: Slot[] = [{ weekday: 0, start_min: 1080, end_min: 1200 }, { weekday: 2, start_min: 1080, end_min: 1200 }];
  const b: Slot[] = [{ weekday: 0, start_min: 1140, end_min: 1260 }, { weekday: 2, start_min: 1080, end_min: 1140 }, { weekday: 4, start_min: 0, end_min: 60 }];
  assert.equal(overlapMinutes(a, b), 120); // features.test.ts'deki sunucu sonucuyla aynı senaryo
  assert.equal(overlapMinutes(a, []), 0);
});
