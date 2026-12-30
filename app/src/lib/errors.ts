// Kullanıcıya teknik hata göstermemek için: her hatayı anlaşılır bir Türkçe cümleye çevirir.

// Beklenen, kullanıcıya olduğu gibi gösterilebilecek iş kuralı hatası.
export class AppError extends Error {
  readonly friendly = true;
}

type ErrorLike = { message?: string; code?: string; status?: number; friendly?: boolean } | null | undefined;

export function friendlyError(error: unknown, fallback = 'Bir sorun oluştu. Tekrar dene.'): string {
  const e = (error ?? {}) as ErrorLike;
  const message = String(e?.message ?? '');
  const lower = message.toLowerCase();

  if (e?.friendly) return message;

  // Ağ / oturum
  if (lower.includes('network request failed') || lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.';
  }
  if (e?.code === 'PGRST301' || lower.includes('jwt expired') || lower.includes('jwt')) {
    return 'Oturum süresi doldu. Lütfen tekrar giriş yap.';
  }

  // Depolama
  if (lower.includes('exceeded the maximum allowed size') || lower.includes('payload too large')) return 'Fotoğraf çok büyük. Daha sade bir kare dene.';
  if (lower.includes('mime type') && lower.includes('not supported')) return 'Bu fotoğraf biçimi desteklenmiyor.';

  // Veritabanı kısıtları (teknik metin asla gösterilmez)
  if (e?.code === '23505') return 'Bu işlem zaten yapılmış.';
  if (e?.code === '23503') return 'İlgili kayıt bulunamadı.';
  if (e?.code === '23514') return 'Girdiğin bilgi geçerli değil. Kontrol edip tekrar dene.';
  if (e?.code === '42501' || lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'Bu işlem için yetkin yok.';
  }

  // Sunucu fonksiyonlarımızın kullanıcıya yazılmış Türkçe hataları (RAISE EXCEPTION -> P0001)
  if (e?.code === 'P0001' && message) return message;

  return fallback;
}
