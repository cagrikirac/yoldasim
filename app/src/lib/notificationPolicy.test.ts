import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, DEFAULT_PREFS, EXPIRE_AFTER_MS, inQuietHours, prefKeyOf, trMinutes, type Kind, type Prefs } from '../../../supabase/functions/_shared/policy.ts';

// Türkiye saatiyle bir an (UTC+3 sabit)
const tr = (hhmm: string) => new Date(`2026-09-21T${hhmm}:00+03:00`);

test('Türkiye dakikası doğru hesaplanır', () => {
  assert.equal(trMinutes(tr('00:00')), 0);
  assert.equal(trMinutes(tr('07:30')), 450);
  assert.equal(trMinutes(tr('23:59')), 1439);
  assert.equal(trMinutes(new Date('2026-09-21T21:30:00Z')), 30); // 21:30 UTC = 00:30 TR
});

test('sessiz saat: gece yarısını aşan ve aşmayan aralıklar', () => {
  const overnight = { quiet_start: 23 * 60, quiet_end: 7 * 60 }; // 23:00-07:00
  assert.equal(inQuietHours(overnight, tr('22:59')), false);
  assert.equal(inQuietHours(overnight, tr('23:00')), true);
  assert.equal(inQuietHours(overnight, tr('03:00')), true);
  assert.equal(inQuietHours(overnight, tr('06:59')), true);
  assert.equal(inQuietHours(overnight, tr('07:00')), false);
  const day = { quiet_start: 13 * 60, quiet_end: 14 * 60 };
  assert.equal(inQuietHours(day, tr('13:30')), true);
  assert.equal(inQuietHours(day, tr('14:00')), false);
});

test('sessiz saat tanımsız ya da başlangıç = bitiş ise sessiz saat yoktur', () => {
  assert.equal(inQuietHours({ quiet_start: null, quiet_end: null }, tr('03:00')), false);
  assert.equal(inQuietHours({ quiet_start: 600, quiet_end: null }, tr('10:30')), false);
  assert.equal(inQuietHours({ quiet_start: 600, quiet_end: 600 }, tr('10:00')), false);
});

test('her bildirim türü doğru tercihe bağlanır', () => {
  const map: Record<Kind, string> = {
    request: 'requests', request_accepted: 'requests', message: 'messages', checkin_reminder: 'checkins',
    streak_danger: 'streak_alerts', partner_checkin: 'partner_activity', nudge: 'partner_activity',
  };
  for (const [kind, key] of Object.entries(map)) assert.equal(prefKeyOf(kind as Kind), key);
});

test('karar: tercih yoksa gönder, kapalıysa atla', () => {
  const now = tr('12:00');
  assert.equal(decide('message', null, now, now), 'send');
  assert.equal(decide('message', { ...DEFAULT_PREFS, messages: false }, now, now), 'skip');
  assert.equal(decide('request', { ...DEFAULT_PREFS, messages: false }, now, now), 'send', 'başka türü etkilememeli');
  assert.equal(decide('nudge', { ...DEFAULT_PREFS, partner_activity: false }, now, now), 'skip');
  assert.equal(decide('streak_danger', { ...DEFAULT_PREFS, streak_alerts: false }, now, now), 'skip');
});

test('karar: sessiz saatte ertele, çok beklediyse at, saat bitince gönder', () => {
  const prefs: Prefs = { ...DEFAULT_PREFS, quiet_start: 23 * 60, quiet_end: 7 * 60 };
  const created = tr('23:30');
  assert.equal(decide('message', prefs, created, tr('23:31')), 'defer');
  assert.equal(decide('message', prefs, created, tr('06:00')), 'defer');
  assert.equal(decide('message', prefs, new Date(tr('06:59').getTime() - EXPIRE_AFTER_MS - 1), tr('06:59')), 'expire');
  assert.equal(decide('message', prefs, created, tr('07:00')), 'send');
  // kapalı tercih sessiz saatten önce değerlendirilir
  assert.equal(decide('message', { ...prefs, messages: false }, created, tr('23:31')), 'skip');
});
