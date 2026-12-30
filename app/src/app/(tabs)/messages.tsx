import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Avatar, Button, Card, EmptyState, ErrorState, Pill, SectionTitle, Skeleton, Snackbar } from '../../components/ui';
import { categoryOf } from '../../data/mock';
import { useAnswerRequest, useCancelRequest, useIncomingRequests, useOutgoingRequests, usePartnerships } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { haptic } from '../../lib/platform';
import { radius, space, Theme, useTheme } from '../../theme';

export default function Yoldaslar() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const incoming = useIncomingRequests();
  const outgoing = useOutgoingRequests();
  const partnerships = usePartnerships({ includeEnded: true });
  const answer = useAnswerRequest();
  const cancel = useCancelRequest();
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  const reqs = incoming.data ?? [];
  const sent = outgoing.data ?? [];
  const all = partnerships.data ?? [];
  const active = all.filter((p) => p.status === 'active');
  const past = all.filter((p) => p.status === 'ended');
  const loading = incoming.isLoading || partnerships.isLoading;
  const failed = incoming.isError && partnerships.isError;
  const refetch = () => { incoming.refetch(); outgoing.refetch(); partnerships.refetch(); };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={incoming.isRefetching} tintColor={t.primary} onRefresh={refetch} />}
      >
        {loading && <View style={{ gap: space.md }}><Skeleton height={84} r={16} /><Skeleton height={64} r={16} /></View>}
        {failed && !loading && <ErrorState message={friendlyError(incoming.error)} onRetry={refetch} />}

        {reqs.length > 0 && (
          <>
            <SectionTitle title={`Gelen istekler (${reqs.length})`} />
            {reqs.map((r) => {
              const cat = categoryOf(r.goal?.category_id ?? '');
              const name = r.sender?.username ?? 'kullanıcı';
              const busy = answer.isPending && answer.variables?.id === r.id;
              return (
                <Card key={r.id}>
                  <View style={s.row}>
                    <Avatar name={name} color={cat.color} size={46} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.name}>{name}</Text>
                      <Text style={s.preview} numberOfLines={2}>{r.goal?.title}</Text>
                    </View>
                  </View>
                  <View style={s.actions}>
                    <Button label="Reddet" variant="secondary" small disabled={busy} onPress={() => answer.mutate({ id: r.id, accept: false })} />
                    <Button
                      label="Kabul et"
                      small
                      loading={busy}
                      onPress={() => answer.mutate({ id: r.id, accept: true }, { onSuccess: () => { haptic.success(); setToast(`${name} ile ortak yolculuk başladı!`); } })}
                    />
                  </View>
                </Card>
              );
            })}
            {answer.isError && <Text style={s.error}>{friendlyError(answer.error, 'İstek yanıtlanamadı. Tekrar dene.')}</Text>}
          </>
        )}

        {sent.length > 0 && (
          <>
            <SectionTitle title="Gönderdiğin istekler" />
            {sent.map((r) => {
              const cat = categoryOf(r.goal?.category_id ?? '');
              const name = r.receiver?.username ?? 'kullanıcı';
              return (
                <Card key={r.id} style={s.row}>
                  <Avatar name={name} color={cat.color} size={40} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={s.name}>{name}</Text>
                    <Pill label="Yanıt bekleniyor" icon="hourglass-outline" />
                  </View>
                  <Button label="Geri çek" variant="ghost" small loading={cancel.isPending && cancel.variables === r.id} onPress={() => cancel.mutate(r.id, { onSuccess: () => setToast('İsteğin geri çekildi.'), onError: (e) => setToast(friendlyError(e)) })} />
                </Card>
              );
            })}
          </>
        )}

        <SectionTitle title="Sohbetler" />
        {!loading && active.length === 0 && (
          <Card>
            <EmptyState icon="chatbubbles-outline" title="Henüz sohbetin yok" body="Keşfet'ten bir partner bul. İstek kabul edilince sohbet burada açılır." actionLabel="Partner bul" onAction={() => router.push('/(tabs)/discover')} />
          </Card>
        )}
        {active.map((p) => (
          <Thread key={p.id} name={p.partnerName} sub={p.goal} color={categoryOf(p.categoryId).color} s={s} t={t} onPress={() => router.push(`/chat/${p.id}`)} />
        ))}

        {past.filter((p) => p.endReason !== 'account_deleted' || p.totalCheckIns > 0).length > 0 && (
          <>
            <SectionTitle title="Geçmiş ortaklıklar" />
            {past.map((p) => (
              <Thread key={p.id} name={p.partnerName} sub={`${p.goal} · sona erdi`} color={t.textMuted} s={s} t={t} onPress={() => router.push(`/partnership/${p.id}`)} />
            ))}
          </>
        )}
      </ScrollView>
      <Snackbar message={toast} onHide={hideToast} />
    </View>
  );
}

function Thread({ name, sub, color, s, t, onPress }: { name: string; sub: string; color: string; s: ReturnType<typeof makeStyles>; t: Theme; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name} ile sohbet`} style={s.thread} onPress={onPress}>
      <Avatar name={name} color={color} size={46} />
      <View style={{ flex: 1 }}>
        <Text style={s.name}>{name}</Text>
        <Text style={s.preview} numberOfLines={1}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    content: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    name: { color: t.text, fontSize: 16, fontWeight: '600' },
    preview: { color: t.textSecondary, fontSize: 14, marginTop: 2 },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm },
    error: { color: t.danger, fontSize: 14 },
    thread: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, borderRadius: radius.md, padding: space.md },
  });
