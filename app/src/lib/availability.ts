// Müsaitlik: kullanıcı gün × zaman dilimi seçer, sunucu (weekday, start_min, end_min) aralıkları saklar.

export type Slot = { weekday: number; start_min: number; end_min: number };

export const DAY_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;
export const DAY_LONG = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'] as const;

export const BANDS = [
  { id: 'morning', label: 'Sabah', hours: '06-12', start: 360, end: 720 },
  { id: 'afternoon', label: 'Öğleden sonra', hours: '12-18', start: 720, end: 1080 },
  { id: 'evening', label: 'Akşam', hours: '18-22', start: 1080, end: 1320 },
  { id: 'night', label: 'Gece', hours: '22-24', start: 1320, end: 1440 },
] as const;

export type BandId = (typeof BANDS)[number]['id'];

// "gün:bant" anahtarlarından oluşan seçim
export type Selection = Set<string>;
export const key = (weekday: number, band: BandId) => `${weekday}:${band}`;

// Sunucudaki aralıkları seçime çevirir: bir zaman dilimi, aralık onu tamamen kapsıyorsa seçili sayılır.
export function slotsToSelection(slots: Slot[]): Selection {
  const sel: Selection = new Set();
  for (const s of slots) {
    for (const b of BANDS) if (s.start_min <= b.start && s.end_min >= b.end) sel.add(key(s.weekday, b.id));
  }
  return sel;
}

// Seçimi sunucu aralıklarına çevirir; yan yana zaman dilimleri tek aralıkta birleştirilir.
export function selectionToSlots(sel: Selection): Slot[] {
  const slots: Slot[] = [];
  for (let d = 0; d < 7; d++) {
    let cur: Slot | null = null;
    for (const b of BANDS) {
      if (!sel.has(key(d, b.id))) {
        if (cur) slots.push(cur);
        cur = null;
      } else if (cur && cur.end_min === b.start) {
        cur.end_min = b.end;
      } else {
        if (cur) slots.push(cur);
        cur = { weekday: d, start_min: b.start, end_min: b.end };
      }
    }
    if (cur) slots.push(cur);
  }
  return slots;
}

export function toggle(sel: Selection, weekday: number, band: BandId): Selection {
  const next = new Set(sel);
  const k = key(weekday, band);
  if (next.has(k)) next.delete(k);
  else next.add(k);
  return next;
}

const isWeekdaySet = (days: number[]) => days.length === 5 && days.every((d, i) => d === i);
const isWeekendSet = (days: number[]) => days.length === 2 && days[0] === 5 && days[1] === 6;

function dayList(days: number[]): string {
  if (days.length === 7) return 'Her gün';
  if (isWeekdaySet(days)) return 'Hafta içi';
  if (isWeekendSet(days)) return 'Hafta sonu';
  return days.map((d) => DAY_SHORT[d]).join(' ');
}

// Kartlarda gösterilecek kısa özet: zaman dilimi başına bir etiket ("Akşam · Hafta içi").
export function summarize(slots: Slot[]): string[] {
  const sel = slotsToSelection(slots);
  const out: string[] = [];
  for (const b of BANDS) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => sel.has(key(d, b.id)));
    if (days.length) out.push(`${b.label} · ${dayList(days)}`);
  }
  return out;
}

// Haftalık ortak müsait süre etiketi (dakika -> "yaklaşık 3 saat").
export function overlapLabel(minutes: number): string | null {
  if (minutes <= 0) return null;
  if (minutes < 60) return `Haftada ${Math.round(minutes / 5) * 5} dk ortak`;
  const hours = Math.round((minutes / 60) * 2) / 2;
  return `Haftada ${Number.isInteger(hours) ? hours : hours.toString().replace('.', ',')} saat ortak`;
}

// İki müsaitlik listesinin haftalık ortak dakikası (istemci tarafı gösterim ve testler için).
export function overlapMinutes(a: Slot[], b: Slot[]): number {
  let total = 0;
  for (const x of a) {
    for (const y of b) {
      if (x.weekday === y.weekday) total += Math.max(0, Math.min(x.end_min, y.end_min) - Math.max(x.start_min, y.start_min));
    }
  }
  return total;
}
