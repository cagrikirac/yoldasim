import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHeatmap } from './heatmap.ts';

// 2026-09-23 Çarşamba
const TODAY = '2026-09-23';

test('ızgara boyutu ve hizalama: satırlar Pazartesi ile başlar, son satır bu haftadır', () => {
  const grid = buildHeatmap([], TODAY, '2026-01-01', 5);
  assert.equal(grid.length, 5);
  assert.ok(grid.every((row) => row.length === 7));
  assert.equal(grid[4][0].day, '2026-09-21'); // bu haftanın Pazartesisi
  assert.equal(grid[4][2].day, TODAY);
  assert.equal(grid[0][0].day, '2026-08-24'); // 4 hafta önceki Pazartesi
});

test('bugün ve gelecek günler işaretlenir', () => {
  const week = buildHeatmap([], TODAY, '2026-01-01', 1)[0];
  assert.equal(week[2].today, true);
  assert.deepEqual(week.map((c) => c.future), [false, false, false, true, true, true, true]);
});

test('seviye: kimse 0, biri 1, ikisi de 2 (aynı kişi iki kez sayılmaz)', () => {
  const rows = [
    { user_id: 'a', day: '2026-09-21' }, { user_id: 'b', day: '2026-09-21' },
    { user_id: 'a', day: '2026-09-22' },
    { user_id: 'a', day: '2026-09-22' },
  ];
  const week = buildHeatmap(rows, TODAY, '2026-01-01', 1)[0];
  assert.deepEqual(week.slice(0, 3).map((c) => c.level), [2, 1, 0]);
});

test('ortaklık öncesi günler işaretlenir', () => {
  const week = buildHeatmap([], TODAY, '2026-09-22', 1)[0];
  assert.deepEqual(week.slice(0, 3).map((c) => c.beforeStart), [true, false, false]);
});

test('pazar günü bugünse son satır tamamlanır', () => {
  const grid = buildHeatmap([], '2026-09-27', '2026-01-01', 2); // Pazar
  assert.equal(grid[1][6].day, '2026-09-27');
  assert.equal(grid[1][6].today, true);
  assert.equal(grid[1].some((c) => c.future), false);
});

test('fotoğraflı gün işaretlenir (ikisinden biri fotoğraf eklediyse)', () => {
  const rows = [
    { user_id: 'a', day: '2026-09-21', has_photo: true },
    { user_id: 'b', day: '2026-09-21' },
    { user_id: 'a', day: '2026-09-22' },
  ];
  const week = buildHeatmap(rows, TODAY, '2026-01-01', 1)[0];
  assert.deepEqual(week.slice(0, 3).map((c) => c.photo), [true, false, false]);
});
