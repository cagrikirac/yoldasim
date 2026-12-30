import { useEffect } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth } from './auth';
import { AppError } from './errors';
import { removePushToken } from './push';
import { uploadPhoto, type PickedPhoto } from './photos';
import type { Slot } from './availability';
import { dayKey, StreakState } from './streak';

export type Level = 'Başlangıç' | 'Orta' | 'İleri';
export type GoalStatus = 'active' | 'matched' | 'paused' | 'completed' | 'archived';

export type Goal = {
  id: string;
  user_id: string;
  category_id: string;
  title: string;
  level: Level;
  status: GoalStatus;
};

export type GoalDetail = Goal & { goal_availability: Slot[] };

// Keşfet sonucu (discover_goals fonksiyonu)
export type Discovered = {
  goal_id: string;
  owner_id: string;
  category_id: string;
  title: string;
  level: Level;
  username: string;
  bio: string;
  overlap_minutes: number;
  same_level: boolean;
  availability: Slot[];
  created_at: string;
};

export type IncomingRequest = {
  id: string;
  goal: { title: string; category_id: string; level: Level } | null;
  sender: { username: string } | null;
};

export type OutgoingRequest = {
  id: string;
  goal: { title: string; category_id: string } | null;
  receiver: { username: string } | null;
};

export type PartnershipView = StreakState & {
  id: string;
  status: 'active' | 'ended';
  endReason: string | null;
  partnerId: string | null;
  partnerName: string;
  goal: string;
  categoryId: string;
  totalCheckIns: number;
  week: boolean[];
  todayIndex: number;
  checkedToday: boolean;
  partnerDoneToday: boolean;
  myNoteToday: string | null;
  partnerNoteToday: string | null;
  myHasPhotoToday: boolean;
  partnerPhoto: { path: string; createdAt: string; checkInId: string } | null;
  createdAt: string;
};

export type CheckInRow = { user_id: string; day: string; note: string | null; has_photo?: boolean };
export type ChatMessage = { id: string; sender_id: string; body: string; created_at: string; photo_path: string | null };
export type Block = { blocked_id: string; username: string; created_at: string };

export type NotificationPrefs = {
  requests: boolean;
  messages: boolean;
  checkins: boolean;
  streak_alerts: boolean;
  partner_activity: boolean;
  quiet_start: number | null;
  quiet_end: number | null;
};

export const DEFAULT_PREFS: NotificationPrefs = {
  requests: true,
  messages: true,
  checkins: true,
  streak_alerts: true,
  partner_activity: true,
  quiet_start: null,
  quiet_end: null,
};

export type ReportCategory = 'harassment' | 'spam' | 'inappropriate' | 'fraud' | 'other';
export type ReportStatus = 'pending' | 'reviewing' | 'resolved' | 'rejected';

export type AdminReport = {
  id: string;
  category: ReportCategory;
  description: string;
  status: ReportStatus;
  created_at: string;
  reporter_username: string | null;
  reported_id: string | null;
  reported_username: string | null;
  reported_suspended: boolean;
  message_body: string | null;
  goal_title: string | null;
  partnership_id: string | null;
  admin_note: string | null;
  photo_path: string | null;
};

function useUid(): string | undefined {
  return useAuth().session?.user.id;
}

const unwrap = <T,>(res: { data: T | null; error: { message: string; code?: string } | null }): T => {
  if (res.error) throw res.error;
  return (res.data ?? []) as T;
};

const check = (res: { error: { message: string; code?: string } | null }) => {
  if (res.error) throw res.error;
};

// ---------------------------------------------------------------- Keşfet
export function useDiscover(category: string, query: string) {
  const uid = useUid();
  return useQuery({
    queryKey: ['discover', uid, category, query],
    enabled: !!uid,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(
        await supabase.rpc('discover_goals', {
          p_category: category === 'all' ? null : category,
          p_query: query.trim() || null,
        }),
      ) as unknown as Discovered[],
  });
}

export function useSkipGoal() {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (goalId: string) => {
      const { error } = await supabase.from('goal_skips').insert({ user_id: uid, goal_id: goalId });
      if (error && error.code !== '23505') throw error; // zaten geçilmiş: sorun değil
    },
    onMutate: (goalId) => {
      qc.setQueriesData<Discovered[]>({ queryKey: ['discover'] }, (old) => old?.filter((g) => g.goal_id !== goalId));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['discover'] }),
  });
}

export function useUndoSkip() {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (goalId: string) => check(await supabase.from('goal_skips').delete().eq('user_id', uid!).eq('goal_id', goalId)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['discover'] }),
  });
}

// ---------------------------------------------------------------- hedefler
export function useMyGoals() {
  const uid = useUid();
  return useQuery({
    queryKey: ['my-goals', uid],
    enabled: !!uid,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('goals')
          .select('id,user_id,category_id,title,level,status')
          .eq('user_id', uid!)
          .in('status', ['active', 'matched', 'paused'])
          .order('created_at', { ascending: false }),
      ) as Goal[],
  });
}

export function useGoalDetail(id: string) {
  return useQuery({
    queryKey: ['goal', id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('goals')
        .select('id,user_id,category_id,title,level,status,goal_availability(weekday,start_min,end_min)')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new AppError('Hedef bulunamadı.');
      return data as unknown as GoalDetail;
    },
  });
}

const refreshGoals = (qc: ReturnType<typeof useQueryClient>) => {
  for (const k of ['my-goals', 'goal', 'discover', 'partnerships', 'incoming-requests', 'outgoing-requests']) {
    qc.invalidateQueries({ queryKey: [k] });
  }
};

export function useAddGoal() {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (g: { category_id: string; title: string; level: Level; slots?: Slot[] }) => {
      const { slots, ...goal } = g;
      const { data, error } = await supabase.from('goals').insert({ ...goal, user_id: uid }).select('id').single();
      if (error) throw error;
      if (slots?.length) check(await supabase.rpc('set_goal_availability', { p_goal: (data as { id: string }).id, p_slots: slots }));
      return (data as { id: string }).id;
    },
    onSuccess: () => refreshGoals(qc),
  });
}

export function useUpdateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; title: string; level: Level; slots: Slot[] }) => {
      check(await supabase.rpc('update_goal', { p_goal: v.id, p_title: v.title, p_level: v.level }));
      check(await supabase.rpc('set_goal_availability', { p_goal: v.id, p_slots: v.slots }));
    },
    onSuccess: () => refreshGoals(qc),
  });
}

export function useSetGoalStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; status: 'active' | 'paused' | 'completed' | 'archived' }) =>
      check(await supabase.rpc('set_goal_status', { p_goal: v.id, p_status: v.status })),
    onSuccess: () => refreshGoals(qc),
  });
}

// ---------------------------------------------------------------- istekler
export function useSendRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { fromGoal: string; toGoal: string }) =>
      check(await supabase.rpc('send_request', { p_from_goal: v.fromGoal, p_to_goal: v.toGoal })),
    onSuccess: () => refreshGoals(qc),
  });
}

export function useIncomingRequests() {
  const uid = useUid();
  return useQuery({
    queryKey: ['incoming-requests', uid],
    enabled: !!uid,
    refetchInterval: 30_000,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('partner_requests')
          .select(
            'id, goal:goals!partner_requests_from_goal_fkey(title,category_id,level), sender:profiles!partner_requests_from_user_fkey(username)',
          )
          .eq('to_user', uid!)
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
      ) as unknown as IncomingRequest[],
  });
}

export function useOutgoingRequests() {
  const uid = useUid();
  return useQuery({
    queryKey: ['outgoing-requests', uid],
    enabled: !!uid,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('partner_requests')
          .select(
            'id, goal:goals!partner_requests_to_goal_fkey(title,category_id), receiver:profiles!partner_requests_to_user_fkey(username)',
          )
          .eq('from_user', uid!)
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
      ) as unknown as OutgoingRequest[],
  });
}

export function useAnswerRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; accept: boolean }) => {
      const { data, error } = await supabase.rpc(v.accept ? 'accept_request' : 'decline_request', { p_request: v.id });
      if (error) throw error;
      // Kabul sırasında hedeflerden biri artık aktif değilse sunucu istek kapatır ve NULL döner.
      if (v.accept && !data) throw new AppError('Bu hedef artık müsait değil, istek kapatıldı.');
    },
    onSettled: () => qc.invalidateQueries(),
  });
}

export function useCancelRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => check(await supabase.rpc('cancel_request', { p_request: id })),
    onSuccess: () => refreshGoals(qc),
  });
}

// ---------------------------------------------------------------- ortaklıklar ve check-in
const DAY_MS = 86_400_000;
const HIDDEN_END_REASONS = ['blocked', 'suspended'];

export function usePartnerships(opts: { includeEnded?: boolean } = {}) {
  const uid = useUid();
  const includeEnded = !!opts.includeEnded;
  return useQuery({
    queryKey: ['partnerships', uid, includeEnded],
    enabled: !!uid,
    refetchInterval: 60_000,
    queryFn: async (): Promise<PartnershipView[]> => {
      let query = supabase
        .from('partnerships')
        .select('*, pa:profiles!partnerships_user_a_fkey(username), pb:profiles!partnerships_user_b_fkey(username)')
        .order('created_at', { ascending: false });
      if (!includeEnded) query = query.eq('status', 'active');
      const rows = (unwrap(await query) as any[]).filter((r) => !HIDDEN_END_REASONS.includes(r.end_reason));
      if (!rows.length) return [];

      // Gün anahtarı UTC takvim günüyle aynı (03:00 TR sınırı), hafta pazartesi başlar.
      const today = dayKey(new Date());
      const todayIndex = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7;
      const dayAt = (i: number) => new Date(new Date(today + 'T00:00:00Z').getTime() + (i - todayIndex) * DAY_MS).toISOString().slice(0, 10);
      const days = Array.from({ length: 7 }, (_, i) => dayAt(i));

      const checkIns = unwrap(
        await supabase
          .from('check_ins')
          .select('id,partnership_id,user_id,day,note,photo_path,has_photo,created_at')
          .in('partnership_id', rows.map((r) => r.id))
          .gte('day', days[0]),
      ) as (CheckInRow & { id: string; partnership_id: string; photo_path: string | null; created_at: string })[];

      return rows.map((r) => {
        const isA = r.user_a === uid;
        const partner = isA ? r.pb : r.pa;
        const mine = checkIns.filter((c) => c.partnership_id === r.id);
        const myToday = mine.find((c) => c.day === today && c.user_id === uid);
        const partnerToday = mine.find((c) => c.day === today && c.user_id !== uid);
        return {
          id: r.id,
          status: r.status,
          endReason: r.end_reason ?? null,
          partnerId: (isA ? r.user_b : r.user_a) ?? null,
          partnerName: partner?.username ?? 'Silinmiş hesap',
          goal: r.title,
          categoryId: r.category_id,
          streak: r.streak,
          bestStreak: r.best_streak,
          bothMissRun: r.both_miss_run,
          missRun: { me: isA ? r.miss_run_a : r.miss_run_b, partner: isA ? r.miss_run_b : r.miss_run_a },
          carryFrom: { me: isA ? r.carry_from_a : r.carry_from_b, partner: isA ? r.carry_from_b : r.carry_from_a },
          totalCheckIns: r.total_check_ins,
          week: days.map((d) => mine.some((c) => c.day === d)),
          todayIndex,
          checkedToday: !!myToday,
          partnerDoneToday: !!partnerToday,
          myNoteToday: myToday?.note ?? null,
          partnerNoteToday: partnerToday?.note ?? null,
          myHasPhotoToday: !!myToday?.photo_path,
          partnerPhoto: partnerToday?.photo_path ? { path: partnerToday.photo_path, createdAt: partnerToday.created_at, checkInId: partnerToday.id } : null,
          createdAt: r.created_at,
        };
      });
    },
  });
}

// Isı haritası ve geçmiş için son N günün check-in'leri
export function usePartnershipHistory(partnershipId: string, days = 42) {
  return useQuery({
    queryKey: ['history', partnershipId, days],
    queryFn: async () => {
      const from = new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);
      return unwrap(
        await supabase.from('check_ins').select('user_id,day,note,has_photo').eq('partnership_id', partnershipId).gte('day', from).order('day'),
      ) as CheckInRow[];
    },
  });
}

// Fotoğraf isteğe bağlıdır. Önce yüklenir, sonra check-in ile birlikte kayda geçirilir; hata olursa check-in yazılmaz.
export function useCheckIn() {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; note?: string; photo?: PickedPhoto | null }) => {
      const path = v.photo ? await uploadPhoto(v.id, uid!, v.photo) : null;
      check(await supabase.rpc('check_in', { p_partnership: v.id, p_note: v.note?.trim() || null, p_photo_path: path }));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['partnerships'] });
      qc.invalidateQueries({ queryKey: ['history'] });
    },
  });
}

export function useSendPhotoMessage(partnershipId: string) {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { photo: PickedPhoto; caption?: string }) => {
      const path = await uploadPhoto(partnershipId, uid!, v.photo);
      check(await supabase.rpc('send_photo_message', { p_partnership: partnershipId, p_path: path, p_caption: v.caption?.trim() ?? '' }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['messages', partnershipId] }),
  });
}

// Fotoğraf özellikleri için 18+ onayı (sunucu ayrıca denetler).
export function useConfirmAdult() {
  const { refreshProfile } = useAuth();
  return useMutation({
    mutationFn: async () => {
      check(await supabase.rpc('confirm_adult'));
      await refreshProfile();
    },
  });
}

export function useNudge() {
  return useMutation({
    mutationFn: async (partnershipId: string) => check(await supabase.rpc('nudge_partner', { p_partnership: partnershipId })),
  });
}

export function useEndPartnership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (partnershipId: string) => check(await supabase.rpc('end_partnership', { p_id: partnershipId })),
    onSuccess: () => qc.invalidateQueries(),
  });
}

// ---------------------------------------------------------------- sohbet
export function useMessages(partnershipId: string) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['messages', partnershipId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('messages')
          .select('id,sender_id,body,created_at,photo_path')
          .eq('partnership_id', partnershipId)
          .order('created_at', { ascending: true })
          .limit(200),
      ) as ChatMessage[],
  });

  useEffect(() => {
    const channel = supabase
      .channel(`messages:${partnershipId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `partnership_id=eq.${partnershipId}` },
        () => qc.invalidateQueries({ queryKey: ['messages', partnershipId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [partnershipId, qc]);

  return query;
}

export function useSendMessage(partnershipId: string) {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: string) => check(await supabase.from('messages').insert({ partnership_id: partnershipId, sender_id: uid, body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['messages', partnershipId] }),
  });
}

// ---------------------------------------------------------------- engelleme ve şikayet
export function useBlocks() {
  const uid = useUid();
  return useQuery({
    queryKey: ['blocks', uid],
    enabled: !!uid,
    queryFn: async () => unwrap(await supabase.rpc('my_blocks')) as unknown as Block[],
  });
}

export function useBlockUser() {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (blockedId: string) => check(await supabase.from('blocks').insert({ blocker_id: uid, blocked_id: blockedId })),
    onSuccess: () => qc.invalidateQueries(), // ortaklık biter, listeler değişir
  });
}

export function useUnblock() {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (blockedId: string) => check(await supabase.from('blocks').delete().eq('blocker_id', uid!).eq('blocked_id', blockedId)),
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useReport() {
  const uid = useUid();
  return useMutation({
    mutationFn: async (r: {
      reportedId: string;
      category: ReportCategory;
      description?: string;
      messageId?: string;
      checkInId?: string;
      partnershipId?: string;
      goalId?: string;
    }) =>
      check(
        await supabase.from('reports').insert({
          reporter_id: uid,
          reported_id: r.reportedId,
          category: r.category,
          description: (r.description ?? '').trim(),
          message_id: r.messageId ?? null,
          check_in_id: r.checkInId ?? null,
          partnership_id: r.partnershipId ?? null,
          goal_id: r.goalId ?? null,
        }),
      ),
  });
}

// ---------------------------------------------------------------- profil, bildirim tercihleri, hesap
export function useUpdateProfile() {
  const uid = useUid();
  const { refreshProfile } = useAuth();
  return useMutation({
    mutationFn: async (v: { username: string; bio: string }) => {
      check(await supabase.from('profiles').update({ username: v.username, bio: v.bio }).eq('id', uid!));
      await refreshProfile();
    },
  });
}

export function useNotificationPrefs() {
  const uid = useUid();
  return useQuery({
    queryKey: ['notification-prefs', uid],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase.from('notification_preferences').select('*').eq('user_id', uid!).maybeSingle();
      if (error) throw error;
      return { ...DEFAULT_PREFS, ...(data ?? {}) } as NotificationPrefs;
    },
  });
}

export function useSaveNotificationPrefs() {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (prefs: NotificationPrefs) => {
      check(await supabase.from('notification_preferences').upsert({ ...prefs, user_id: uid, updated_at: new Date().toISOString() }));
    },
    onMutate: (prefs) => qc.setQueryData(['notification-prefs', uid], prefs),
    onError: () => qc.invalidateQueries({ queryKey: ['notification-prefs'] }),
  });
}

// Silmeden hemen önce kimlik yeniden doğrulanır (sunucu 10 dk içinde alınmış bir oturum ister).
export function useDeleteAccount() {
  return useMutation({
    // reauth: şifre girişi ya da Google/Apple ile yeniden giriş (yeni bir oturum jetonu üretir)
    mutationFn: async (v: { reauth: () => Promise<void> }) => {
      await v.reauth();
      check(await supabase.rpc('delete_my_account', { p_confirm: 'HESABIMI SİL' }));
      await removePushToken().catch(() => {});
      await supabase.auth.signOut({ scope: 'local' });
    },
  });
}

// ---------------------------------------------------------------- moderasyon (sunucu yetkiyi ayrıca denetler)
export function useIsAdmin() {
  const uid = useUid();
  return useQuery({
    queryKey: ['is-admin', uid],
    enabled: !!uid,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('is_admin');
      if (error) return false;
      return data === true;
    },
  });
}

export function useAdminReports(status: ReportStatus | null) {
  return useQuery({
    queryKey: ['admin-reports', status],
    queryFn: async () => unwrap(await supabase.rpc('admin_list_reports', { p_status: status })) as unknown as AdminReport[],
  });
}

export function useResolveReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; status: Exclude<ReportStatus, 'pending'>; note?: string }) =>
      check(await supabase.rpc('admin_resolve_report', { p_id: v.id, p_status: v.status, p_note: v.note ?? null })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-reports'] }),
  });
}

export function useSuspendUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { userId: string; suspended: boolean }) =>
      check(await supabase.rpc('admin_set_suspended', { p_user: v.userId, p_suspended: v.suspended })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-reports'] }),
  });
}
