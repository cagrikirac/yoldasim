import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { ReportSheet } from '../../components/ReportSheet';
import { Button, Card, ErrorState, Pill, SectionTitle, Skeleton, Snackbar } from '../../components/ui';
import { categoryOf } from '../../data/mock';
import { useBlockUser, useEndPartnership, useNudge, usePartnerships, usePartnershipHistory } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { friendlyError } from '../../lib/errors';
import { buildHeatmap } from '../../lib/heatmap';
import { confirmAction, haptic } from '../../lib/platform';
import { dayKey, projectedStreak } from '../../lib/streak';
import { MILESTONES } from '../../lib/streakNotice';
import { radius, space, Theme, useTheme } from '../../theme';

export default function PartnershipDetail() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const { id } = useLocalSearchParams<{ id: string }>();
  const uid = useAuth().session?.user.id;
  const all = usePartnerships({ includeEnded: true });
  const history = usePartnershipHistory(id);
  const nudge = useNudge();
  const end = useEndPartnership();
  const block = useBlockUser();
  const [toast, setToast] = useState<string | null>(null);
  const [nowMs] = useState(() => Date.now());
  const [reporting, setReporting] = useState(false);
  const hideToast = useCallback(() => setToast(null), []);

  const p = all.data?.find((x) => x.id === id);
  if (all.isLoading) return <View style={{ padding: space.xl, gap: space.md }}><Skeleton height={28} width="60%" /><Skeleton height={90} /><Skeleton height={200} /></View>;
  if (all.isError || !p) return <ErrorState message={friendlyError(all.error, 'Ortaklık bulunamadı.')} onRetry={() => all.refetch()} />;

  const cat = categoryOf(p.categoryId);
  const active = p.status === 'active';
  const rows = history.data ?? [];
  const grid = buildHeatmap(rows, dayKey(new Date(nowMs)), p.createdAt.slice(0, 10), 5);
  const daysTogether = Math.max(1, Math.ceil((nowMs - Date.parse(p.createdAt)) / 86_400_000));
  const streak = active ? projectedStreak(p, { me: p.checkedToday, partner: p.partnerDoneToday }) : p.streak;
  const best = Math.max(p.bestStreak, streak);
  const notes = rows.filter((r) => r.note).slice(-5).reverse();
  const nameOf = (userId: string) => (userId === uid ? 'Sen' : p.partnerName);

  const endIt = async () => {
    const ok = await confirmAction({
      title: 'Ortaklık bitirilsin mi?',
      message: 'Seri durur, geçmiş istatistiklerin ve sohbet geçmişin saklanır. İkinizin hedefi de yeniden partner arar. Bu bir engelleme değildir.',
      confirmLabel: 'Ortaklığı bitir',
      destructive: true,
    });
    if (!ok) return;
    end.mutate(p.id, { onSuccess: () => { haptic.success(); router.back(); }, onError: (e) => setToast(friendlyError(e)) });
  };

  const blockIt = async () => {
    if (!p.partnerId) return;
    const ok = await confirmAction({
      title: `${p.partnerName} engellensin mi?`,
      message: 'Ortaklık biter ve sohbet ikinize de kapanır. Birbirinizin hedeflerini göremezsiniz.',
      confirmLabel: 'Engelle',
      destructive: true,
    });
    if (!ok) return;
    block.mutate(p.partnerId, { onSuccess: () => router.back(), onError: (e) => setToast(friendlyError(e)) });
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={all.isRefetching} tintColor={t.primary} onRefresh={() => { all.refetch(); history.refetch(); }} />}
      >
        <View style={s.head}>
          <View style={[s.iconBox, { backgroundColor: cat.color + '26' }]}><Ionicons name={cat.icon} size={26} color={cat.color} /></View>
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={s.title}>{p.goal}</Text>
            <Text style={s.sub}>{p.partnerName} ile · {daysTogether} gündür yol arkadaşı</Text>
          </View>
        </View>

        {!active && (
          <View style={s.banner}>
            <Ionicons name="information-circle-outline" size={20} color={t.textSecondary} />
            <Text style={s.bannerText}>Bu ortaklık sona erdi. İstatistikler ve sohbet geçmişi saklanıyor.</Text>
          </View>
        )}

        <View style={s.stats}>
          <Stat s={s} value={streak} label="Güncel seri" icon="flame" color={t.primary} />
          <Stat s={s} value={best} label="En uzun seri" />
          <Stat s={s} value={p.totalCheckIns} label="Check-in" />
        </View>

        <SectionTitle title="Seri takvimi" />
        <Card>
          <View style={s.grid} accessibilityLabel="Son 5 haftanın seri takvimi">
            {['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map((d) => <Text key={d} style={s.gridDay}>{d}</Text>)}
            {grid.flat().map((c) => (
              <View
                key={c.day}
                accessible
                accessibilityLabel={`${c.day}: ${c.future ? 'henüz gelmedi' : c.beforeStart ? 'ortaklık öncesi' : c.level === 2 ? 'ikiniz de yaptınız' : c.level === 1 ? 'biriniz yaptı' : 'kimse yapmadı'}`}
                style={[
                  s.cell,
                  c.level === 1 && { backgroundColor: t.primary + '66' },
                  c.level === 2 && { backgroundColor: t.primary },
                  c.beforeStart && { opacity: 0.35 },
                  c.future && { backgroundColor: 'transparent', borderStyle: 'dashed' },
                  c.today && { borderWidth: 2, borderColor: t.primary },
                ]}
              >
                {c.photo && <View style={s.photoDot} />}
              </View>
            ))}
          </View>
          <View style={s.legend}>
            <Legend s={s} color={t.surfaceAlt} label="Kimse" />
            <Legend s={s} color={t.primary + '66'} label="Biriniz" />
            <Legend s={s} color={t.primary} label="İkiniz de" />
            <Legend s={s} color={t.text} label="Fotoğraflı" />
          </View>
        </Card>

        <SectionTitle title="Rozetler" />
        <Card style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {MILESTONES.slice(0, 5).map((m) => {
            const on = best >= m;
            return (
              <View key={m} style={s.badge} accessible accessibilityLabel={`${m} gün rozeti${on ? ' kazanıldı' : ' kilitli'}`}>
                <View style={[s.badgeIcon, on ? { backgroundColor: t.primarySoft } : { borderWidth: 1, borderStyle: 'dashed', borderColor: t.border }]}>
                  <Ionicons name={on ? 'flame' : 'lock-closed-outline'} size={20} color={on ? t.primary : t.textMuted} />
                </View>
                <Text style={[s.badgeText, on && { color: t.text }]}>{m} gün</Text>
              </View>
            );
          })}
        </Card>

        {notes.length > 0 && (
          <>
            <SectionTitle title="Son notlar" />
            <Card>
              {notes.map((n, i) => (
                <View key={`${n.day}-${n.user_id}-${i}`} style={s.noteRow}>
                  <Text style={s.noteMeta}>{nameOf(n.user_id)} · {n.day.slice(5).split('-').reverse().join('.')}</Text>
                  <Text style={s.noteText}>{n.note}</Text>
                </View>
              ))}
            </Card>
          </>
        )}

        <SectionTitle title="İşlemler" />
        <View style={{ gap: space.sm }}>
          <Button label="Sohbeti aç" icon="chatbubble-ellipses-outline" onPress={() => router.push(`/chat/${p.id}`)} />
          {active && !p.partnerDoneToday && (
            <Button
              label={`${p.partnerName} kişisini nazikçe hatırlat`}
              icon="hand-left-outline"
              variant="secondary"
              loading={nudge.isPending}
              onPress={() => nudge.mutate(p.id, { onSuccess: () => { haptic.success(); setToast('Hatırlatma gönderildi.'); }, onError: (e) => setToast(friendlyError(e, 'Hatırlatma gönderilemedi.')) })}
            />
          )}
          {active && <Button label="Ortaklığı bitir" icon="exit-outline" variant="danger" loading={end.isPending} onPress={endIt} />}
          {p.partnerId && <Button label="Şikayet et" icon="flag-outline" variant="ghost" onPress={() => setReporting(true)} />}
          {p.partnerId && <Button label="Engelle" icon="ban-outline" variant="ghost" onPress={blockIt} />}
        </View>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}><Pill label="Ortaklığı bitirmek engellemek değildir" icon="information-circle-outline" /></View>
      </ScrollView>

      {reporting && p.partnerId && (
        <ReportSheet visible reportedId={p.partnerId} partnershipId={p.id} onClose={() => setReporting(false)} onDone={() => { setReporting(false); setToast('Şikayetin alındı. Teşekkürler.'); }} />
      )}
      <Snackbar message={toast} onHide={hideToast} />
    </View>
  );
}

function Stat({ s, value, label, icon, color }: { s: ReturnType<typeof makeStyles>; value: number; label: string; icon?: 'flame'; color?: string }) {
  return (
    <View style={s.stat}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {icon && <Ionicons name={icon} size={20} color={color} />}
        <Text style={s.statValue}>{value}</Text>
      </View>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

function Legend({ s, color, label }: { s: ReturnType<typeof makeStyles>; color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={[s.legendDot, { backgroundColor: color }]} />
      <Text style={s.legendText}>{label}</Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    content: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    iconBox: { width: 52, height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
    title: { color: t.text, fontSize: 20, fontWeight: '800' },
    sub: { color: t.textSecondary, fontSize: 14, marginTop: 2 },
    banner: { flexDirection: 'row', gap: space.sm, alignItems: 'center', backgroundColor: t.surfaceAlt, borderRadius: radius.md, padding: space.md },
    bannerText: { flex: 1, color: t.textSecondary, fontSize: 13, lineHeight: 18 },
    stats: { flexDirection: 'row', gap: space.sm },
    stat: { flex: 1, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, borderRadius: radius.md, paddingVertical: space.md, alignItems: 'center', gap: 2 },
    statValue: { color: t.text, fontSize: 24, fontWeight: '800' },
    statLabel: { color: t.textSecondary, fontSize: 12 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    gridDay: { width: '12.6%', textAlign: 'center', color: t.textSecondary, fontSize: 11 },
    cell: { width: '12.6%', aspectRatio: 1, borderRadius: 6, backgroundColor: t.surfaceAlt, borderWidth: 1, borderColor: t.border },
    photoDot: { position: 'absolute', right: 3, bottom: 3, width: 7, height: 7, borderRadius: 4, backgroundColor: t.text },
    legend: { flexDirection: 'row', justifyContent: 'center', gap: space.lg },
    legendDot: { width: 12, height: 12, borderRadius: 4 },
    legendText: { color: t.textSecondary, fontSize: 12 },
    badge: { alignItems: 'center', gap: 6, flex: 1 },
    badgeIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
    badgeText: { color: t.textMuted, fontSize: 12 },
    noteRow: { gap: 2, paddingVertical: 4 },
    noteMeta: { color: t.textSecondary, fontSize: 12 },
    noteText: { color: t.text, fontSize: 15, lineHeight: 21 },
  });
