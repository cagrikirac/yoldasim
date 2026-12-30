// Yalnızca önizleme modu (EXPO_PUBLIC_PREVIEW) için örnek veri. Üretim derlemesine girmez.
import { dayKey } from '../lib/streak';

export const ME = 'preview-user';
const ELIF = 'user-elif';
const MERT = 'user-mert';
const DAY = 86_400_000;

const dayAgo = (n: number) => new Date(Date.parse(dayKey(new Date()) + 'T00:00:00Z') - n * DAY).toISOString().slice(0, 10);
const iso = (n: number) => new Date(Date.now() - n * DAY).toISOString();
let seq = 0;
export const uid = () => `fx-${++seq}-${Math.random().toString(36).slice(2, 8)}`;

const slot = (weekday: number, start_min: number, end_min: number) => ({ weekday, start_min, end_min });
const evenings = [0, 1, 2, 3, 4].map((d) => slot(d, 1080, 1320));

export function makeFixtures() {
  // Geçmiş 40 gün: çoğunlukla ikisi de, bazen biri, bazen hiçbiri (yeni ortaklık p1 için)
  const checkIns: any[] = [];
  const pattern = (i: number): [boolean, boolean] => {
    if (i % 9 === 4) return [false, false];
    if (i % 5 === 2) return [true, false];
    if (i % 7 === 3) return [false, true];
    return [true, true];
  };
  for (let i = 1; i <= 40; i++) {
    if (i > 17 && i % 4 === 0) continue;
    const [me, elif] = pattern(i);
    const photo = i % 6 === 0;
    if (me) checkIns.push({ id: uid(), partnership_id: 'p1', user_id: ME, day: dayAgo(i), note: i === 1 ? 'Limit soruları bitti' : null, has_photo: photo, photo_path: null, created_at: iso(i) });
    if (elif) checkIns.push({ id: uid(), partnership_id: 'p1', user_id: ELIF, day: dayAgo(i), note: i === 1 ? 'Türev tekrarı yaptım' : null, has_photo: false, photo_path: null, created_at: iso(i) });
  }
  checkIns.push({ id: 'ci-elif-today', partnership_id: 'p1', user_id: ELIF, day: dayAgo(0), note: '2 saat integral çalıştım, sıra sende!', has_photo: true, photo_path: 'p1/user-elif/today.jpg', created_at: iso(0.1) });

  return {
    profiles: [
      { id: ME, username: 'cagri', bio: 'Sınav haftasında düzenli çalışmak istiyorum.', avatar_url: null, available_times: [], suspended_at: null, adult_confirmed_at: null },
      { id: ELIF, username: 'elif_y', bio: '', avatar_url: null, available_times: [] },
      { id: MERT, username: 'mert_k', bio: '', avatar_url: null, available_times: [] },
    ],
    goals: [
      { id: 'g-study', user_id: ME, category_id: 'study', title: 'YKS Matematik, günde 2 saat düzenli çalışma', level: 'Orta', status: 'matched', goal_availability: evenings },
      { id: 'g-code', user_id: ME, category_id: 'code', title: 'React Native öğreniyorum, her gün 1 saat kod yazmak istiyorum', level: 'Başlangıç', status: 'active', goal_availability: [slot(0, 1320, 1440), slot(2, 1320, 1440), slot(5, 360, 720)] },
      { id: 'g-lang', user_id: ME, category_id: 'lang', title: 'İngilizce konuşma pratiği', level: 'Orta', status: 'paused', goal_availability: [] },
    ],
    partnerships: [
      {
        id: 'p1', user_a: ME, user_b: ELIF, goal_a: 'g-study', goal_b: 'g-elif', category_id: 'study', title: 'YKS Matematik',
        status: 'active', streak: 12, best_streak: 18, both_miss_run: 0, miss_run_a: 0, miss_run_b: 2,
        carry_from_a: 0, carry_from_b: 10, total_check_ins: 46, last_settled_day: dayAgo(1), created_at: iso(41),
        end_reason: null, ended_at: null, ended_by: null,
        pa: { username: 'cagri' }, pb: { username: 'elif_y' },
      },
      {
        id: 'p2', user_a: ME, user_b: MERT, goal_a: 'g-old', goal_b: 'g-mert', category_id: 'sport', title: 'Sabah koşusu',
        status: 'ended', streak: 0, best_streak: 9, both_miss_run: 0, miss_run_a: 0, miss_run_b: 0,
        carry_from_a: 0, carry_from_b: 0, total_check_ins: 21, last_settled_day: dayAgo(20), created_at: iso(70),
        end_reason: 'user', ended_at: iso(20), ended_by: ME,
        pa: { username: 'cagri' }, pb: { username: 'mert_k' },
      },
    ],
    check_ins: checkIns,
    messages: [
      { id: uid(), partnership_id: 'p1', sender_id: ELIF, body: 'Bugün integral çalışıyorum, sen?', created_at: iso(0.3), photo_path: null },
      { id: 'msg-photo', partnership_id: 'p1', sender_id: ELIF, body: 'Bugünkü masam', created_at: iso(0.29), photo_path: 'p1/user-elif/chat.jpg' },
      { id: uid(), partnership_id: 'p1', sender_id: ME, body: 'Ben de akşam başlarım, 20.00 uygun mu?', created_at: iso(0.28), photo_path: null },
      { id: uid(), partnership_id: 'p1', sender_id: ELIF, body: 'Olur, check-in\'i de birlikte yaparız', created_at: iso(0.27) },
      { id: uid(), partnership_id: 'p2', sender_id: MERT, body: 'Koşulara devam, kolay gelsin!', created_at: iso(21), photo_path: null },
    ],
    partner_requests: [
      {
        id: 'r-in-1', from_user: 'user-selin', to_user: ME, from_goal: 'g-selin', to_goal: 'g-code', status: 'pending', created_at: iso(0.1),
        goal: { title: 'Kodlama alışkanlığı, her akşam 1 saat', category_id: 'code', level: 'Başlangıç' }, sender: { username: 'selin_t' },
      },
      {
        id: 'r-out-1', from_user: ME, to_user: 'user-burak', from_goal: 'g-code', to_goal: 'g-burak', status: 'pending', created_at: iso(0.5),
        goal: { title: 'Flutter ile mobil uygulama geliştiriyorum', category_id: 'code' }, receiver: { username: 'burak_s' },
      },
    ],
    goal_skips: [] as any[],
    blocks: [{ blocked_id: 'user-troll', username: 'troll_hesap', created_at: iso(12) }],
    notification_preferences: [] as any[],
    discover: [
      {
        goal_id: 'd1', owner_id: 'user-can', category_id: 'code', title: 'React Native ile ilk uygulamamı yayınlamak istiyorum, her gün birlikte ilerleyelim',
        level: 'Başlangıç', username: 'can_d', bio: 'Bilgisayar mühendisliği öğrencisi', overlap_minutes: 480, same_level: true,
        availability: [slot(0, 1320, 1440), slot(2, 1320, 1440), slot(5, 360, 720)], created_at: iso(0.2),
      },
      {
        goal_id: 'd2', owner_id: 'user-ayse', category_id: 'code', title: 'Python ile veri analizi öğrenmek, haftada 5 gün 1 saat',
        level: 'Orta', username: 'ayse_p', bio: '', overlap_minutes: 120, same_level: false,
        availability: [slot(1, 1080, 1200), slot(3, 1080, 1200)], created_at: iso(1),
      },
      {
        goal_id: 'd3', owner_id: 'user-zeynep', category_id: 'sport', title: 'Her gün 30 dk yürüyüş ve haftada 2 gün evde antrenman',
        level: 'Başlangıç', username: 'zeynep_a', bio: 'Yeni bir alışkanlık arıyorum', overlap_minutes: 0, same_level: false,
        availability: evenings, created_at: iso(2),
      },
      {
        goal_id: 'd4', owner_id: 'user-selin', category_id: 'lang', title: 'İngilizce konuşma pratiği, haftada 3 kez sesli görüşme',
        level: 'İleri', username: 'selin_t', bio: '', overlap_minutes: 0, same_level: false,
        availability: [slot(5, 720, 1080), slot(6, 720, 1080)], created_at: iso(3),
      },
      {
        goal_id: 'd5', owner_id: 'user-burak', category_id: 'book', title: 'Ayda 2 kitap bitirmek, haftalık okuma özeti paylaşalım',
        level: 'Orta', username: 'burak_s', bio: '', overlap_minutes: 0, same_level: false, availability: [], created_at: iso(4),
      },
    ],
    admin_reports: [
      {
        id: 'rep-1', category: 'harassment', description: 'Sürekli uygunsuz mesaj gönderiyor', status: 'pending', created_at: iso(0.2),
        reporter_username: 'elif_y', reported_id: 'user-troll', reported_username: 'troll_hesap', reported_suspended: false,
        message_body: 'Buraya yazamayacağım kadar kötü bir mesaj', goal_title: null, partnership_id: 'px', admin_note: null, photo_path: 'px/user-troll/report.jpg',
      },
      {
        id: 'rep-2', category: 'spam', description: '', status: 'reviewing', created_at: iso(1),
        reporter_username: 'mert_k', reported_id: 'user-spam', reported_username: 'reklam_hesabi', reported_suspended: false,
        message_body: null, goal_title: 'Hızlı kazanç için linke tıkla', partnership_id: null, admin_note: 'İnceleniyor', photo_path: null,
      },
    ],
  };
}
