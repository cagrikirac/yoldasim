// Ortak seri kuralları. Saf fonksiyonlar: sunucuda (Supabase) ve istemcide aynı mantık kullanılabilsin.

export const DAY_START_HOUR = 3; // gün 03:00'te biter ve yenisi başlar
export const TR_UTC_OFFSET_HOURS = 3; // Türkiye yıl boyu UTC+3
export const MAX_BOTH_MISS_RUN = 2; // ikiniz de üst üste bu kadar gün yapmazsanız seri bozulur

// Bir kişi tek başına taşınırken üst üste kaçırabileceği gün sınırı serinin olgunluğuna bağlı:
// kaçırma başladığında seri ESTABLISHED_STREAK'e ulaşmışsa geniş, ulaşmamışsa dar sınır geçerli.
export const ESTABLISHED_STREAK = 5;
export const SOLO_LIMIT_ESTABLISHED = 7; // 6 gün taşınır, 7. gün bozar
export const SOLO_LIMIT_NEW = 3; // 2 gün taşınır, 3. gün bozar

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type Checked = { me: boolean; partner: boolean };
export type PerPerson = { me: number; partner: number };

export type StreakState = {
  streak: number;
  bestStreak: number;
  bothMissRun: number;
  missRun: PerPerson; // her kişinin üst üste kaçırdığı gün sayısı
  carryFrom: PerPerson; // her kişinin kaçırma dizisi başladığında serinin değeri (kaçırmıyorsa 0)
};

export const initialStreak: StreakState = {
  streak: 0,
  bestStreak: 0,
  bothMissRun: 0,
  missRun: { me: 0, partner: 0 },
  carryFrom: { me: 0, partner: 0 },
};

export type SettleResult = { state: StreakState; broken: boolean };

export function soloLimit(carryFrom: number): number {
  return carryFrom >= ESTABLISHED_STREAK ? SOLO_LIMIT_ESTABLISHED : SOLO_LIMIT_NEW;
}

// Bir kişi daha kaç gün yapmasa da seri taşınabilir (0 ise bir sonraki kaçırma seriyi bozar).
export function soloDaysLeft(missedInARow: number, carryFrom: number): number {
  return Math.max(0, soloLimit(carryFrom) - 1 - missedInARow);
}

// Biten günü seriye işler. Gün bitiminde (03:00) bir kez çağrılır.
// firstDay: ortaklığın kurulduğu gün. Ortaklık günün ortasında kurulmuş olabileceği için,
// o gün kimse check-in yapmadıysa gün hiç sayılmaz (kaçırma da donma da yazılmaz).
export function settleDay(prev: StreakState, checked: Checked, opts: { firstDay?: boolean } = {}): SettleResult {
  const anyone = checked.me || checked.partner;
  if (opts.firstDay && !anyone) return { state: prev, broken: false };

  const side = (who: 'me' | 'partner') => {
    if (checked[who]) return { run: 0, from: 0 };
    const run = prev.missRun[who] + 1;
    const from = prev.missRun[who] === 0 ? prev.streak : prev.carryFrom[who];
    return { run, from };
  };
  const me = side('me');
  const partner = side('partner');
  const bothMissRun = anyone ? 0 : prev.bothMissRun + 1;

  const broken =
    bothMissRun >= MAX_BOTH_MISS_RUN ||
    (me.run > 0 && me.run >= soloLimit(me.from)) ||
    (partner.run > 0 && partner.run >= soloLimit(partner.from));

  if (broken) {
    return {
      broken: true,
      state: {
        streak: 0,
        bestStreak: prev.bestStreak,
        bothMissRun: 0,
        missRun: { me: 0, partner: 0 },
        carryFrom: { me: 0, partner: 0 },
      },
    };
  }

  const streak = anyone ? prev.streak + 1 : prev.streak;
  return {
    broken: false,
    state: {
      streak,
      bestStreak: Math.max(prev.bestStreak, streak),
      bothMissRun,
      missRun: { me: me.run, partner: partner.run },
      carryFrom: { me: me.from, partner: partner.from },
    },
  };
}

// Bugün henüz bitmedi: en az biri check-in yaptıysa ekranda +1 gösterilir.
export function projectedStreak(state: StreakState, checked: Checked): number {
  return state.streak + (checked.me || checked.partner ? 1 : 0);
}

// Günün tarihi anahtarı (YYYY-MM-DD). 03:00'ten önceki saatler bir önceki güne sayılır.
export function dayKey(now: Date): string {
  const shifted = now.getTime() + (TR_UTC_OFFSET_HOURS - DAY_START_HOUR) * HOUR_MS;
  return new Date(shifted).toISOString().slice(0, 10);
}

// Günün bitimine (03:00) kalan süre, milisaniye.
export function msUntilDayEnd(now: Date): number {
  const shifted = now.getTime() + (TR_UTC_OFFSET_HOURS - DAY_START_HOUR) * HOUR_MS;
  return DAY_MS - (shifted % DAY_MS);
}
