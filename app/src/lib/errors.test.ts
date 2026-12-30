import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError, friendlyError } from './errors.ts';

test('teknik veritabanı metinleri kullanıcıya gösterilmez', () => {
  const raw = { code: '23505', message: 'duplicate key value violates unique constraint "partner_requests_pkey"' };
  const msg = friendlyError(raw);
  assert.equal(msg, 'Bu işlem zaten yapılmış.');
  assert.doesNotMatch(msg, /duplicate|constraint|key/i);
});

test('yetki ve RLS hataları', () => {
  assert.equal(friendlyError({ code: '42501', message: 'permission denied for function x' }), 'Bu işlem için yetkin yok.');
  assert.equal(friendlyError({ message: 'new row violates row-level security policy for table "messages"' }), 'Bu işlem için yetkin yok.');
});

test('ağ ve oturum hataları', () => {
  assert.match(friendlyError(new TypeError('Network request failed')), /Bağlantı kurulamadı/);
  assert.match(friendlyError(new TypeError('Failed to fetch')), /Bağlantı kurulamadı/);
  assert.match(friendlyError({ code: 'PGRST301', message: 'JWT expired' }), /Oturum süresi doldu/);
});

test('sunucu fonksiyonlarının Türkçe iş kuralı mesajları olduğu gibi gösterilir', () => {
  assert.equal(friendlyError({ code: 'P0001', message: 'Bu kişiye zaten istek gönderdin' }), 'Bu kişiye zaten istek gönderdin');
});

test('AppError mesajı korunur', () => {
  assert.equal(friendlyError(new AppError('Bu hedef artık müsait değil.')), 'Bu hedef artık müsait değil.');
});

test('bilinmeyen hata için genel mesaj ve özel yedek metin', () => {
  assert.equal(friendlyError(new Error('beklenmeyen: xyz undefined')), 'Bir sorun oluştu. Tekrar dene.');
  assert.equal(friendlyError(undefined, 'Check-in yapılamadı.'), 'Check-in yapılamadı.');
  assert.equal(friendlyError({ code: 'XX000', message: 'internal error' }, 'Mesaj gönderilemedi.'), 'Mesaj gönderilemedi.');
});
