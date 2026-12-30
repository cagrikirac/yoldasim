import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Celebration } from '../../components/Celebration';
import { usePhotoPicker } from '../../components/PhotoGate';
import { PhotoThumb, PhotoView } from '../../components/PhotoView';
import { ReportSheet } from '../../components/ReportSheet';
import { Button, Card, EmptyState, ErrorState, Field, Pill, SectionTitle, Skeleton, Snackbar } from '../../components/ui';
import { categoryOf, weekDays } from '../../data/mock';
import { PartnershipView, useCheckIn, useMyGoals, useNudge, usePartnerships } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { friendlyError } from '../../lib/errors';
import { haptic } from '../../lib/platform';
import type { PickedPhoto } from '../../lib/photos';
import { enablePush, pushStatus, type PushStatus } from '../../lib/push';
import { projectedStreak } from '../../lib/streak';
import { greeting, hoursLeft, milestoneReached, nextMilestone, streakNotice } from '../../lib/streakNotice';
import { radius, space, Theme, useTheme } from '../../theme';

type Styles = ReturnType<typeof makeStyles>;

const STATUS_LABEL: Record<string, string> = { active: 'Partner aranıyor', matched: 'Eşleşti', paused: 'Duraklatıldı' };

export default function Today() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const { profile } = useAuth();
  const partnerships = usePartnerships();
  const goals = useMyGoals();
  const checkIn = useCheckIn();
  const nudge = useNudge();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [celebrate, setCelebrate] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [push, setPush] = useState<PushStatus>('unsupported');
  const picker = usePhotoPicker();
  const [photos, setPhotos] = useState<Record<string, PickedPhoto | null>>({});
  const [reporting, setReporting] = useState<PartnershipView | null>(null);
  const now = new Date();

  useEffect(() => {
    pushStatus().then(setPush);
  }, []);
  const hideToast = useCallback(() => setToast(null), []);
  const hideCelebration = useCallback(() => setCelebrate(null), []);

  const doCheckIn = (p: PartnershipView) =>
    checkIn.mutate(
      { id: p.id, note: notes[p.id], photo: photos[p.id] },
      {
        onSuccess: () => {
          haptic.success();
          const m = milestoneReached(projectedStreak(p, { me: false, partner: p.partnerDoneToday }), projectedStreak(p, { me: true, partner: p.partnerDoneToday }));
          if (m) setCelebrate(m);
          setNotes((n) => ({ ...n, [p.id]: '' }));
          setPhotos((x) => ({ ...x, [p.id]: null }));
        },
      },
    );

  const choosePhoto = async (p: PartnershipView) => {
    const photo = await picker.pick();
    if (photo) setPhotos((x) => ({ ...x, [p.id]: photo }));
  };

  // Bugünkü check-in zaten yapıldıysa fotoğraf sonradan da eklenebilir (sunucu aynı güne bir fotoğrafa izin verir).
  const addLatePhoto = async (p: PartnershipView) => {
    const photo = await picker.pick();
    if (photo) checkIn.mutate({ id: p.id, photo }, { onSuccess: () => haptic.success() });
  };

  const doNudge = (p: PartnershipView) =>
    nudge.mutate(p.id, {
      onSuccess: () => {
        haptic.success();
        setToast(`${p.partnerName} kişisine nazik bir hatırlatma gönderildi.`);
      },
      onError: (e) => setToast(friendlyError(e, 'Hatırlatma gönderilemedi.')),
    });

  const list = partnerships.data ?? [];
  const myGoals = goals.data ?? [];
  const loading = partnerships.isLoading || goals.isLoading;
  const failed = partnerships.isError || goals.isError;

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={
          <RefreshControl
            refreshing={partnerships.isRefetching}
            tintColor={t.primary}
            onRefresh={() => {
              partnerships.refetch();
              goals.refetch();
            }}
          />
        }
      >
        <View>
          <Text style={s.date}>{new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }).format(now)}</Text>
          <Text accessibilityRole="header" style={s.title}>
            {greeting(now)}{profile ? `, ${profile.username}` : ''}
          </Text>
        </View>

        {loading && (
          <>
            <Card><Skeleton height={20} width="60%" /><Skeleton height={64} /><Skeleton height={48} /></Card>
            <Skeleton height={70} r={16} />
          </>
        )}

        {failed && !loading && (
          <ErrorState message={friendlyError(partnerships.error ?? goals.error)} onRetry={() => { partnerships.refetch(); goals.refetch(); }} />
        )}

        {!loading && !failed && list.length === 0 && (
          <Card>
            <EmptyState
              icon="people-outline"
              title="Henüz yol arkadaşın yok"
              body="Bir hedef ekleyip Keşfet'ten partner bul. Eşleşince ortak serin burada başlar."
              actionLabel="Partner bul"
              onAction={() => router.push('/(tabs)/discover')}
            />
          </Card>
        )}

        {list.map((p) => (
          <PartnershipCard
            key={p.id}
            p={p}
            s={s}
            t={t}
            now={now}
            note={notes[p.id] ?? ''}
            onNote={(v) => setNotes((n) => ({ ...n, [p.id]: v }))}
            pending={checkIn.isPending && checkIn.variables?.id === p.id}
            error={checkIn.isError && checkIn.variables?.id === p.id ? friendlyError(checkIn.error, 'Check-in yapılamadı. Tekrar dene.') : undefined}
            onCheckIn={() => doCheckIn(p)}
            onNudge={() => doNudge(p)}
            nudging={nudge.isPending && nudge.variables === p.id}
            photo={photos[p.id] ?? null}
            photoError={picker.error ?? undefined}
            onPickPhoto={() => choosePhoto(p)}
            onRemovePhoto={() => setPhotos((x) => ({ ...x, [p.id]: null }))}
            onLatePhoto={() => addLatePhoto(p)}
            onReportPhoto={() => setReporting(p)}
          />
        ))}

        {list.length > 0 && push === 'undetermined' && (
          <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="notifications-outline" size={24} color={t.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>Hatırlatmaları aç</Text>
              <Text style={s.sub}>Yoldaşın check-in yapınca ve seri tehlikedeyken haber ver.</Text>
            </View>
            <Button label="Aç" small onPress={async () => setPush(await enablePush())} />
          </Card>
        )}

        <SectionTitle
          title="Hedeflerim"
          action={<Button label="Yeni hedef" icon="add" small onPress={() => router.push('/add-goal')} />}
        />
        {!loading && myGoals.length === 0 && (
          <Card>
            <EmptyState icon="flag-outline" title="Açık hedefin yok" body="Bir hedef ekle; başkaları seni bulsun ya da sen onlara istek gönder." actionLabel="Hedef ekle" onAction={() => router.push('/add-goal')} />
          </Card>
        )}
        {myGoals.map((g) => {
          const cat = categoryOf(g.category_id);
          return (
            <Card key={g.id} onPress={() => router.push(`/goal/${g.id}`)} style={s.goalRow}>
              <View style={[s.iconBox, { backgroundColor: cat.color + '26' }]}>
                <Ionicons name={cat.icon} size={20} color={cat.color} />
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={s.goalTitle} numberOfLines={2}>{g.title}</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pill label={STATUS_LABEL[g.status] ?? g.status} tone={g.status === 'matched' ? 'success' : g.status === 'active' ? 'primary' : 'neutral'} />
                  <Pill label={g.level} />
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
            </Card>
          );
        })}
      </ScrollView>

      {picker.element}
      {reporting?.partnerPhoto && reporting.partnerId && (
        <ReportSheet
          visible
          reportedId={reporting.partnerId}
          partnershipId={reporting.id}
          checkInId={reporting.partnerPhoto.checkInId}
          onClose={() => setReporting(null)}
          onDone={() => { setReporting(null); setToast('Şikayetin alındı. Teşekkürler.'); }}
        />
      )}
      <Celebration days={celebrate} onDone={hideCelebration} />
      <Snackbar message={toast} onHide={hideToast} />
    </SafeAreaView>
  );
}

function PartnershipCard({
  p, s, t, now, note, onNote, pending, error, onCheckIn, onNudge, nudging,
  photo, photoError, onPickPhoto, onRemovePhoto, onLatePhoto, onReportPhoto,
}: {
  p: PartnershipView; s: Styles; t: Theme; now: Date; note: string; onNote: (v: string) => void;
  pending: boolean; error?: string; onCheckIn: () => void; onNudge: () => void; nudging: boolean;
  photo: PickedPhoto | null; photoError?: string; onPickPhoto: () => void; onRemovePhoto: () => void; onLatePhoto: () => void; onReportPhoto: () => void;
}) {
  const cat = categoryOf(p.categoryId);
  const checked = { me: p.checkedToday, partner: p.partnerDoneToday };
  const streak = projectedStreak(p, checked);
  const notice = streakNotice(p, checked);
  const next = nextMilestone(streak);

  return (
    <Card style={{ gap: space.lg }}>
      <View style={s.head}>
        <View style={[s.iconBox, { backgroundColor: cat.color + '26' }]}>
          <Ionicons name={cat.icon} size={22} color={cat.color} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle} numberOfLines={2}>{p.goal}</Text>
          <Text style={s.sub}>{p.partnerName} ile</Text>
        </View>
        <Button label="" icon="chevron-forward" variant="ghost" small onPress={() => router.push(`/partnership/${p.id}`)} style={{ width: 40, paddingHorizontal: 0 }} />
      </View>

      <View style={s.hero}>
        <Ionicons name="flame" size={44} color={t.primary} />
        <View>
          <Text style={s.streak} accessibilityLabel={`${streak} günlük ortak seri`}>{streak}</Text>
          <Text style={s.streakLabel}>günlük ortak seri</Text>
        </View>
        <Text style={s.hint}>
          {checked.me || checked.partner ? 'Bugün seriye yazıldı.' : `Gün bitimine ${hoursLeft(now)} sa`}
          {next ? `\nSıradaki rozet: ${next} gün` : ''}
        </Text>
      </View>

      {notice && (
        <View style={[s.notice, notice.level === 'danger' && { borderWidth: 1, borderColor: t.danger }]} accessibilityRole="alert">
          <Ionicons name="warning-outline" size={18} color={notice.level === 'danger' ? t.danger : t.primary} />
          <Text style={s.noticeText}>{notice.text}</Text>
        </View>
      )}

      <View style={s.people}>
        <Status s={s} t={t} name="Sen" done={p.checkedToday} />
        <Status s={s} t={t} name={p.partnerName} done={p.partnerDoneToday} />
      </View>

      {(!!p.partnerNoteToday || !!p.partnerPhoto) && (
        <View style={s.noteBubble}>
          <Text style={s.noteFrom}>{p.partnerName} bugün paylaştı</Text>
          {!!p.partnerNoteToday && <Text style={s.noteText}>{p.partnerNoteToday}</Text>}
          {!!p.partnerPhoto && <PhotoView path={p.partnerPhoto.path} createdAt={p.partnerPhoto.createdAt} onReport={onReportPhoto} />}
        </View>
      )}

      <View style={s.week}>
        {weekDays.map((d, i) => {
          const done = p.week[i];
          const today = i === p.todayIndex;
          return (
            <View key={d} style={s.dayCol} accessible accessibilityLabel={`${d}${done ? ', yapıldı' : ''}${today ? ', bugün' : ''}`}>
              <Text style={[s.dayLabel, today && { color: t.primary, fontWeight: '700' }]}>{d}</Text>
              <View style={[s.dot, done && { backgroundColor: t.primary, borderColor: t.primary }, today && !done && { borderColor: t.primary, borderStyle: 'dashed' }]}>
                {done && <Ionicons name="checkmark" size={16} color={t.onPrimary} />}
              </View>
            </View>
          );
        })}
      </View>

      {p.checkedToday ? (
        <View style={{ gap: space.sm }}>
          <View style={s.doneBox}>
            <Ionicons name="checkmark-circle" size={22} color={t.success} />
            <Text style={s.doneText}>{p.myNoteToday ? `Bugünkü notun: ${p.myNoteToday}` : 'Bugünkü check-in tamam'}</Text>
          </View>
          {!p.myHasPhotoToday && (
            <Button label="Fotoğraf ekle" icon="camera-outline" variant="secondary" small onPress={onLatePhoto} loading={pending} />
          )}
          {!!photoError && <Text style={s.error}>{photoError}</Text>}
          {!p.partnerDoneToday && (
            <Button label={`${p.partnerName} kişisini nazikçe hatırlat`} icon="hand-left-outline" variant="secondary" onPress={onNudge} loading={nudging} />
          )}
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          <Field value={note} onChangeText={onNote} placeholder="Bugün ne yaptın? (isteğe bağlı)" maxLength={280} returnKeyType="done" />
          {photo ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <PhotoThumb uri={photo.uri} onRemove={onRemovePhoto} />
              <Text style={{ flex: 1, color: t.textSecondary, fontSize: 13 }}>Fotoğraf yalnızca {p.partnerName} ile paylaşılır.</Text>
            </View>
          ) : (
            <Button label="Fotoğraf ekle (isteğe bağlı)" icon="camera-outline" variant="secondary" small onPress={onPickPhoto} />
          )}
          {!!photoError && <Text style={s.error}>{photoError}</Text>}
          {!!error && <Text style={s.error}>{error}</Text>}
          <Button label="Check-in yap" icon="checkmark" onPress={onCheckIn} loading={pending} />
        </View>
      )}
    </Card>
  );
}

function Status({ s, t, name, done }: { s: Styles; t: Theme; name: string; done: boolean }) {
  return (
    <View style={[s.person, done && { backgroundColor: t.successSoft }]}>
      <Ionicons name={done ? 'checkmark-circle' : 'time-outline'} size={18} color={done ? t.success : t.textMuted} />
      <Text style={s.personText}>{name}: {done ? 'tamamlandı' : 'bekleniyor'}</Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    content: { padding: space.lg, gap: space.md, paddingBottom: 96 },
    date: { color: t.textSecondary, fontSize: 14, textTransform: 'capitalize' },
    title: { color: t.text, fontSize: 26, fontWeight: '800', marginTop: 2 },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    iconBox: { width: 46, height: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
    cardTitle: { color: t.text, fontSize: 17, fontWeight: '700' },
    sub: { color: t.textSecondary, fontSize: 14, marginTop: 2 },
    hero: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: t.primarySoft, borderRadius: radius.md, padding: space.lg },
    streak: { color: t.text, fontSize: 38, fontWeight: '800', lineHeight: 42 },
    streakLabel: { color: t.textSecondary, fontSize: 13 },
    hint: { flex: 1, color: t.textSecondary, fontSize: 13, lineHeight: 19, textAlign: 'right' },
    notice: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: t.primarySoft, borderRadius: radius.md, padding: space.md },
    noticeText: { flex: 1, color: t.text, fontSize: 13, lineHeight: 18 },
    people: { gap: space.sm },
    person: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: t.surfaceAlt, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 10 },
    personText: { color: t.text, fontSize: 14 },
    noteBubble: { backgroundColor: t.surfaceAlt, borderRadius: radius.md, padding: space.md, gap: 4 },
    noteFrom: { color: t.textSecondary, fontSize: 12 },
    noteText: { color: t.text, fontSize: 15, lineHeight: 21 },
    week: { flexDirection: 'row', justifyContent: 'space-between' },
    dayCol: { alignItems: 'center', gap: space.sm },
    dayLabel: { color: t.textSecondary, fontSize: 12 },
    dot: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: t.border, alignItems: 'center', justifyContent: 'center' },
    doneBox: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: t.successSoft, borderRadius: radius.md, padding: space.md },
    doneText: { flex: 1, color: t.text, fontSize: 14 },
    error: { color: t.danger, fontSize: 14 },
    goalRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    goalTitle: { color: t.text, fontSize: 15, fontWeight: '600', lineHeight: 21 },
  });
