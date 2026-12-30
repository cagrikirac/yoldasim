// Ortaklık detayındaki seri takvimi: satırlar hafta (Pzt-Paz), hücre başına o gün kaç kişi check-in yaptı.
export type Cell = {
  day: string; // YYYY-MM-DD
  level: 0 | 1 | 2; // 0: kimse, 1: biri, 2: ikisi de
  future: boolean;
  today: boolean;
  beforeStart: boolean; // ortaklık kurulmadan önceki gün
  photo: boolean; // o gün en az bir fotoğraflı check-in var
};

const DAY_MS = 86_400_000;

export function buildHeatmap(rows: { user_id: string; day: string; has_photo?: boolean }[], today: string, createdDay: string, weeks = 5): Cell[][] {
  const todayMs = Date.parse(today + 'T00:00:00Z');
  const dow = (new Date(todayMs).getUTCDay() + 6) % 7; // Pazartesi = 0
  const startMs = todayMs - (dow + (weeks - 1) * 7) * DAY_MS;

  const byDay = new Map<string, Set<string>>();
  const photoDays = new Set<string>();
  for (const r of rows) {
    if (!byDay.has(r.day)) byDay.set(r.day, new Set());
    byDay.get(r.day)!.add(r.user_id);
    if (r.has_photo) photoDays.add(r.day);
  }

  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const ms = startMs + (w * 7 + d) * DAY_MS;
      const day = new Date(ms).toISOString().slice(0, 10);
      return {
        day,
        level: Math.min(2, byDay.get(day)?.size ?? 0) as 0 | 1 | 2,
        future: ms > todayMs,
        today: ms === todayMs,
        beforeStart: day < createdDay,
        photo: photoDays.has(day),
      };
    }),
  );
}
