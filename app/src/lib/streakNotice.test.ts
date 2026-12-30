import { test } from 'node:test';
import assert from 'node:assert/strict';
import { greeting, hoursLeft, milestoneReached, nextMilestone, streakNotice } from './streakNotice.ts';

const base = { bothMissRun: 0, missRun: { me: 0, partner: 0 }, carryFrom: { me: 0, partner: 0 }, partnerName: 'Elif' };
const none = { me: false, partner: false };

test('uyarı yok: kimse kaçırmıyorsa ya da bugün biri yaptıysa', () => {
  assert.equal(streakNotice(base, none), null);
  assert.equal(streakNotice({ ...base, missRun: { me: 0, partner: 3 }, carryFrom: { me: 0, partner: 10 } }, { me: true, partner: false }), null);
});

test('partner kaçırıyorsa kalan taşıma günü söylenir', () => {
  const n = streakNotice({ ...base, missRun: { me: 0, partner: 2 }, carryFrom: { me: 0, partner: 10 } }, none);
  assert.equal(n?.level, 'warn');
  assert.equal(n?.text, 'Elif 2 gündür check-in yapmadı. Seri 4 gün daha taşınabilir.');
});

test('taşıma sınırı dolmuşsa tehlike uyarısı', () => {
  const n = streakNotice({ ...base, missRun: { me: 0, partner: 2 }, carryFrom: { me: 0, partner: 2 } }, none);
  assert.equal(n?.level, 'danger');
  assert.match(n?.text ?? '', /Bugün de yapmazsa seri bozulur/);
});

test('dün ikisi de yapmadıysa tehlike uyarısı', () => {
  const n = streakNotice({ ...base, bothMissRun: 1 }, none);
  assert.equal(n?.level, 'danger');
  assert.match(n?.text ?? '', /Dün ikiniz de/);
});

test('kilometre taşları', () => {
  assert.equal(milestoneReached(6, 7), 7);
  assert.equal(milestoneReached(7, 8), null);
  assert.equal(milestoneReached(13, 14), 14);
  assert.equal(milestoneReached(0, 1), null);
  assert.equal(milestoneReached(29, 30), 30);
  assert.equal(nextMilestone(0), 7);
  assert.equal(nextMilestone(7), 14);
  assert.equal(nextMilestone(12), 14);
  assert.equal(nextMilestone(365), null);
});

test('selamlama Türkiye saatine göre', () => {
  assert.equal(greeting(new Date('2026-09-21T03:00:00+03:00')), 'İyi geceler');
  assert.equal(greeting(new Date('2026-09-21T08:00:00+03:00')), 'Günaydın');
  assert.equal(greeting(new Date('2026-09-21T14:00:00+03:00')), 'İyi günler');
  assert.equal(greeting(new Date('2026-09-21T20:00:00+03:00')), 'İyi akşamlar');
});

test('gün bitimine kalan saat en az 1', () => {
  assert.equal(hoursLeft(new Date('2026-09-21T15:00:00+03:00')), 12);
  assert.equal(hoursLeft(new Date('2026-09-21T02:59:30+03:00')), 1);
});
