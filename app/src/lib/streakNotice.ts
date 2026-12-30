import { MAX_BOTH_MISS_RUN, msUntilDayEnd, soloDaysLeft, type Checked, type StreakState } from './streak.ts';

// Bugün de kaçırılırsa serinin başına gelecekleri kullanıcıya önceden söyler.
export function streakNotice(
  p: Pick<StreakState, 'bothMissRun' | 'missRun' | 'carryFrom'> & { partnerName: string },
  checked: Checked,
): { text: string; level: 'warn' | 'danger' } | null {
  if (checked.me || checked.partner) return null;
  if (p.bothMissRun >= MAX_BOTH_MISS_RUN - 1) {
    return { level: 'danger', text: 'Dün ikiniz de check-in yapmadınız. Bugün de kimse yapmazsa seri bozulur.' };
  }
  const left = soloDaysLeft(p.missRun.partner, p.carryFrom.partner);
  if (p.missRun.partner >= 1) {
    return {
      level: left === 0 ? 'danger' : 'warn',
      text:
        left === 0
          ? `${p.partnerName} ${p.missRun.partner} gündür yok. Bugün de yapmazsa seri bozulur.`
          : `${p.partnerName} ${p.missRun.partner} gündür check-in yapmadı. Seri ${left} gün daha taşınabilir.`,
    };
  }
  return null;
}

export const hoursLeft = (now: Date) => Math.max(1, Math.ceil(msUntilDayEnd(now) / 3_600_000));

export const MILESTONES = [7, 14, 30, 50, 100, 200, 365] as const;

// Seri yeni bir kilometre taşına ulaştıysa onu döndürür.
export function milestoneReached(before: number, after: number): number | null {
  return [...MILESTONES].reverse().find((m) => before < m && after >= m) ?? null;
}

// Bir sonraki kilometre taşı (rozet ilerlemesi için)
export function nextMilestone(streak: number): number | null {
  return MILESTONES.find((m) => m > streak) ?? null;
}

export function greeting(now: Date): string {
  const h = new Date(now.getTime() + 3 * 3_600_000).getUTCHours(); // Türkiye saati
  if (h < 5) return 'İyi geceler';
  if (h < 12) return 'Günaydın';
  if (h < 18) return 'İyi günler';
  return 'İyi akşamlar';
}
