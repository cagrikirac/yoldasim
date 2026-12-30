// Fotoğraf kuralları (saf, bağımlılıksız). Sunucudaki değerlerle aynı olmalıdır; testler bunu doğrular.

export const PHOTO_TTL_HOURS = 48; // SQL: photo_ttl()
export const SERVER_PHOTO_LIMIT_BYTES = 512_000; // SQL: bucket file_size_limit ve media.size_bytes kontrolü
export const TARGET_PHOTO_BYTES = 350_000; // sıkıştırmanın hedefi (sunucu sınırının altında güvenlik payı)
export const MAX_PHOTOS_PER_DAY = 10; // SQL: register_media

// Boyut hedefini tutturana kadar sırayla denenen sıkıştırma adımları (en uzun kenar px, JPEG kalitesi).
export const COMPRESSION_STEPS = [
  { maxSide: 1080, quality: 0.6 },
  { maxSide: 900, quality: 0.5 },
  { maxSide: 720, quality: 0.4 },
  { maxSide: 560, quality: 0.35 },
] as const;

const HOUR_MS = 3_600_000;

export const photoExpiresAt = (createdAtIso: string): Date => new Date(Date.parse(createdAtIso) + PHOTO_TTL_HOURS * HOUR_MS);

export const isPhotoExpired = (createdAtIso: string, now: Date = new Date()): boolean =>
  now.getTime() >= photoExpiresAt(createdAtIso).getTime();

// Kalan tam saat (yukarı yuvarlanır); süresi dolduysa 0.
export function photoHoursLeft(createdAtIso: string, now: Date = new Date()): number {
  const ms = photoExpiresAt(createdAtIso).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / HOUR_MS);
}

export const fitsServerLimit = (bytes: number): boolean => bytes > 0 && bytes <= SERVER_PHOTO_LIMIT_BYTES;
export const meetsTarget = (bytes: number): boolean => bytes > 0 && bytes <= TARGET_PHOTO_BYTES;

// Yol düzeni: {ortaklık}/{yükleyen}/{rastgele}.jpg. Sunucu ilk iki parçayı denetler.
export function newPhotoPath(partnershipId: string, userId: string, token: string = randomToken()): string {
  if (!/^[0-9a-f-]{36}$/i.test(partnershipId) || !/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('Geçersiz kimlik');
  if (!/^[0-9a-f]{16,}$/.test(token)) throw new Error('Geçersiz jeton');
  return `${partnershipId}/${userId}/${token}.jpg`;
}

export function randomToken(bytes = 12): string {
  let out = '';
  for (let i = 0; i < bytes; i++) out += Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
  return out;
}

// Boyuta göre bir sonraki sıkıştırma adımı (null: başka adım kalmadı).
export function nextStep(attempt: number) {
  return COMPRESSION_STEPS[attempt] ?? null;
}
