// Bildirim gönderme kararı: kullanıcı tercihleri, sessiz saatler ve bayatlama.
// Bağımlılığı yoktur: hem Edge Function (Deno) hem Node testleri aynı dosyayı kullanır.

export type Kind =
  | 'request'
  | 'request_accepted'
  | 'message'
  | 'partner_checkin'
  | 'checkin_reminder'
  | 'streak_danger'
  | 'nudge';

export type Prefs = {
  requests: boolean;
  messages: boolean;
  checkins: boolean;
  streak_alerts: boolean;
  partner_activity: boolean;
  quiet_start: number | null; // gün içi dakika (Türkiye saati), 0-1439
  quiet_end: number | null;
};

// Tercih satırı yoksa her şey açık, sessiz saat yok.
export const DEFAULT_PREFS: Prefs = {
  requests: true,
  messages: true,
  checkins: true,
  streak_alerts: true,
  partner_activity: true,
  quiet_start: null,
  quiet_end: null,
};

const PREF_OF_KIND: Record<Kind, keyof Omit<Prefs, 'quiet_start' | 'quiet_end'>> = {
  request: 'requests',
  request_accepted: 'requests',
  message: 'messages',
  checkin_reminder: 'checkins',
  streak_danger: 'streak_alerts',
  partner_checkin: 'partner_activity',
  nudge: 'partner_activity',
};

export const prefKeyOf = (kind: Kind) => PREF_OF_KIND[kind];

const HOUR_MS = 3_600_000;
const TR_OFFSET_HOURS = 3; // Türkiye yıl boyu UTC+3
export const EXPIRE_AFTER_MS = 12 * HOUR_MS; // sessiz saatte beklerken bayatlayan bildirim atılır

// Şu an Türkiye saatiyle gün içi dakika (0-1439).
export function trMinutes(now: Date): number {
  const ms = now.getTime() + TR_OFFSET_HOURS * HOUR_MS;
  return Math.floor((((ms % 86_400_000) + 86_400_000) % 86_400_000) / 60_000);
}

// Gece yarısını aşan aralıkları da destekler (örn. 23:00-07:00). Başlangıç = bitiş ise sessiz saat yoktur.
export function inQuietHours(prefs: Pick<Prefs, 'quiet_start' | 'quiet_end'>, now: Date): boolean {
  const { quiet_start: s, quiet_end: e } = prefs;
  if (s === null || e === null || s === e) return false;
  const m = trMinutes(now);
  return s < e ? m >= s && m < e : m >= s || m < e;
}

export type Decision = 'send' | 'skip' | 'defer' | 'expire';

// send: hemen gönder · skip: kullanıcı kapatmış (gönderilmiş say) · defer: sessiz saat, sonra tekrar dene · expire: çok geç kaldı, at
export function decide(kind: Kind, prefs: Prefs | null, createdAt: Date, now: Date): Decision {
  const p = prefs ?? DEFAULT_PREFS;
  if (!p[PREF_OF_KIND[kind]]) return 'skip';
  if (inQuietHours(p, now)) {
    return now.getTime() - createdAt.getTime() > EXPIRE_AFTER_MS ? 'expire' : 'defer';
  }
  return 'send';
}
