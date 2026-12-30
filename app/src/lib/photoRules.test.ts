import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPRESSION_STEPS, fitsServerLimit, isPhotoExpired, meetsTarget, newPhotoPath, nextStep, photoExpiresAt, photoHoursLeft,
  PHOTO_TTL_HOURS, randomToken, SERVER_PHOTO_LIMIT_BYTES, TARGET_PHOTO_BYTES,
} from './photoRules.ts';

const P = '11111111-1111-1111-1111-111111111111';
const U = '22222222-2222-2222-2222-222222222222';

test('süre: 48 saat sonra biter', () => {
  const created = '2026-09-21T10:00:00Z';
  assert.equal(photoExpiresAt(created).toISOString(), '2026-09-23T10:00:00.000Z');
  assert.equal(isPhotoExpired(created, new Date('2026-09-23T09:59:59Z')), false);
  assert.equal(isPhotoExpired(created, new Date('2026-09-23T10:00:00Z')), true);
});

test('kalan saat yukarı yuvarlanır, bitince 0', () => {
  const created = '2026-09-21T10:00:00Z';
  assert.equal(photoHoursLeft(created, new Date('2026-09-21T10:00:00Z')), PHOTO_TTL_HOURS);
  assert.equal(photoHoursLeft(created, new Date('2026-09-23T08:30:00Z')), 2);
  assert.equal(photoHoursLeft(created, new Date('2026-09-24T00:00:00Z')), 0);
});

test('boyut sınırları: hedef sunucu sınırının altında olmalı', () => {
  assert.ok(TARGET_PHOTO_BYTES < SERVER_PHOTO_LIMIT_BYTES);
  assert.equal(fitsServerLimit(SERVER_PHOTO_LIMIT_BYTES), true);
  assert.equal(fitsServerLimit(SERVER_PHOTO_LIMIT_BYTES + 1), false);
  assert.equal(fitsServerLimit(0), false);
  assert.equal(meetsTarget(TARGET_PHOTO_BYTES), true);
  assert.equal(meetsTarget(TARGET_PHOTO_BYTES + 1), false);
});

test('sıkıştırma adımları giderek küçülür ve biter', () => {
  for (let i = 1; i < COMPRESSION_STEPS.length; i++) {
    assert.ok(COMPRESSION_STEPS[i].maxSide < COMPRESSION_STEPS[i - 1].maxSide);
    assert.ok(COMPRESSION_STEPS[i].quality < COMPRESSION_STEPS[i - 1].quality);
  }
  assert.equal(nextStep(0), COMPRESSION_STEPS[0]);
  assert.equal(nextStep(COMPRESSION_STEPS.length), null);
});

test('yol düzeni: ortaklık/yükleyen/jeton.jpg; geçersiz girdiler reddedilir', () => {
  const token = 'abcdef0123456789abcdef01';
  assert.equal(newPhotoPath(P, U, token), `${P}/${U}/${token}.jpg`);
  assert.throws(() => newPhotoPath('../etc', U, token));
  assert.throws(() => newPhotoPath(P, `${U}/x`, token));
  assert.throws(() => newPhotoPath(P, U, '../../x'));
});

test('rastgele jeton yeterince uzun ve benzersiz', () => {
  const a = randomToken();
  assert.match(a, /^[0-9a-f]{24}$/);
  assert.notEqual(a, randomToken());
});
