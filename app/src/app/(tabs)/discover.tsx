import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ReportSheet } from '../../components/ReportSheet';
import { Avatar, Button, Card, Chip, EmptyState, ErrorState, Pill, Sheet, SheetItem, SkeletonCard, Snackbar } from '../../components/ui';
import { categories, categoryOf } from '../../data/mock';
import { Discovered, useBlockUser, useDiscover, useMyGoals, useSendRequest, useSkipGoal, useUndoSkip } from '../../lib/api';
import { overlapLabel, summarize } from '../../lib/availability';
import { friendlyError } from '../../lib/errors';
import { confirmAction, haptic } from '../../lib/platform';
import { radius, space, Theme, useTheme } from '../../theme';

function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export default function Discover() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const [cat, setCat] = useState('all');
  const [query, setQuery] = useState('');
  const search = useDebounced(query);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [menu, setMenu] = useState<Discovered | null>(null);
  const [reporting, setReporting] = useState<Discovered | null>(null);

  const discover = useDiscover(cat, search);
  const mine = useMyGoals();
  const send = useSendRequest();
  const skip = useSkipGoal();
  const undoSkip = useUndoSkip();
  const block = useBlockUser();
  const hideToast = useCallback(() => setToast(null), []);

  const data = discover.data ?? [];

  const request = (item: Discovered) => {
    const own = (mine.data ?? []).find((g) => g.category_id === item.category_id && g.status === 'active');
    if (!own) {
      setToast({ text: `Önce ${categoryOf(item.category_id).name} kategorisinde kendi hedefini ekle.` });
      router.push({ pathname: '/add-goal', params: { category: item.category_id } });
      return;
    }
    send.mutate(
      { fromGoal: own.id, toGoal: item.goal_id },
      {
        onSuccess: () => {
          haptic.success();
          setToast({ text: `${item.username} kişisine istek gönderildi.` });
        },
        onError: (e) => setToast({ text: friendlyError(e, 'İstek gönderilemedi. Tekrar dene.') }),
      },
    );
  };

  const doSkip = (item: Discovered) => {
    haptic.tap();
    skip.mutate(item.goal_id);
    setToast({ text: 'Geçtin.', undo: () => undoSkip.mutate(item.goal_id) });
  };

  const doBlock = async (item: Discovered) => {
    setMenu(null);
    const ok = await confirmAction({
      title: `${item.username} engellensin mi?`,
      message: 'Birbirinizin hedeflerini göremez, istek ve mesaj gönderemezsiniz. Engeli Profil > Engellenenler bölümünden kaldırabilirsin.',
      confirmLabel: 'Engelle',
      destructive: true,
    });
    if (!ok) return;
    block.mutate(item.owner_id, {
      onSuccess: () => setToast({ text: `${item.username} engellendi.` }),
      onError: (e) => setToast({ text: friendlyError(e, 'Engellenemedi. Tekrar dene.') }),
    });
  };

  const header = (
    <View style={s.header}>
      <View>
        <Text style={s.hello}>Keşfet</Text>
        <Text accessibilityRole="header" style={s.title}>Bugün kimle yola çıkıyorsun?</Text>
      </View>

      <View style={s.search}>
        <Ionicons name="search-outline" size={18} color={t.textMuted} />
        <TextInput
          accessibilityLabel="Hedef ya da kişi ara"
          style={s.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Hedef ya da kişi ara"
          placeholderTextColor={t.textMuted}
          returnKeyType="search"
        />
        {query.length > 0 && (
          <Pressable onPress={() => setQuery('')} accessibilityLabel="Aramayı temizle" hitSlop={10}>
            <Ionicons name="close-circle" size={18} color={t.textMuted} />
          </Pressable>
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
        {categories.map((c) => (
          <Chip key={c.id} label={c.name} icon={c.icon} color={c.color} selected={cat === c.id} onPress={() => setCat(c.id)} />
        ))}
      </ScrollView>

      {!discover.isLoading && !discover.isError && <Text style={s.section}>{data.length} kişi partner arıyor</Text>}
    </View>
  );

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <FlatList
        data={data}
        keyExtractor={(x) => x.goal_id}
        ListHeaderComponent={header}
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        refreshing={discover.isRefetching && !discover.isPlaceholderData}
        onRefresh={() => discover.refetch()}
        ListEmptyComponent={
          discover.isLoading ? (
            <View style={{ gap: space.md }}><SkeletonCard /><SkeletonCard /></View>
          ) : discover.isError ? (
            <ErrorState message={friendlyError(discover.error, 'Liste yüklenemedi. Bağlantını kontrol et.')} onRetry={() => discover.refetch()} />
          ) : (
            <EmptyState
              icon="people-outline"
              title={search || cat !== 'all' ? 'Bu filtreyle kimse yok' : 'Şimdilik herkes bu kadar'}
              body={search || cat !== 'all' ? 'Başka bir kategori ya da aramayı dene.' : 'İlk hedefi sen ekle, başkaları seni bulsun.'}
              actionLabel="Hedef ekle"
              onAction={() => router.push('/add-goal')}
            />
          )
        }
        renderItem={({ item }) => (
          <GoalCard
            item={item}
            s={s}
            t={t}
            sending={send.isPending && send.variables?.toGoal === item.goal_id}
            onSkip={() => doSkip(item)}
            onRequest={() => request(item)}
            onMenu={() => setMenu(item)}
          />
        )}
      />

      <Sheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.username}>
        <SheetItem icon="flag-outline" label="Şikayet et" onPress={() => { setReporting(menu); setMenu(null); }} />
        <SheetItem icon="ban-outline" label="Engelle" destructive onPress={() => menu && doBlock(menu)} />
      </Sheet>

      {reporting && (
        <ReportSheet
          visible
          reportedId={reporting.owner_id}
          goalId={reporting.goal_id}
          onClose={() => setReporting(null)}
          onDone={() => {
            setReporting(null);
            setToast({ text: 'Şikayetin alındı. Teşekkürler.' });
          }}
        />
      )}
      <Snackbar message={toast?.text ?? null} actionLabel={toast?.undo ? 'Geri al' : undefined} onAction={toast?.undo} onHide={hideToast} />
    </SafeAreaView>
  );
}

function GoalCard({
  item, s, t, sending, onSkip, onRequest, onMenu,
}: {
  item: Discovered; s: ReturnType<typeof makeStyles>; t: Theme; sending: boolean; onSkip: () => void; onRequest: () => void; onMenu: () => void;
}) {
  const cat = categoryOf(item.category_id);
  const overlap = overlapLabel(item.overlap_minutes);
  const times = summarize(item.availability).slice(0, 2);
  return (
    <Card>
      <View style={s.row}>
        <Avatar name={item.username} color={cat.color} size={46} />
        <View style={{ flex: 1 }}>
          <Text style={s.name}>{item.username}</Text>
          {!!item.bio && <Text style={s.bio} numberOfLines={1}>{item.bio}</Text>}
        </View>
        <View style={[s.catBadge, { backgroundColor: cat.color + '26' }]}>
          <Ionicons name={cat.icon} size={13} color={cat.color} />
          <Text style={[s.catBadgeText, { color: cat.color }]}>{cat.name}</Text>
        </View>
        <Pressable onPress={onMenu} accessibilityLabel={`${item.username} için seçenekler`} hitSlop={10}>
          <Ionicons name="ellipsis-horizontal" size={20} color={t.textMuted} />
        </Pressable>
      </View>

      <Text style={s.goal}>{item.title}</Text>

      {(overlap || item.same_level) && (
        <View style={s.metaRow}>
          {overlap && <Pill label={overlap} icon="time" tone="success" />}
          {item.same_level && <Pill label="Aynı seviye" icon="speedometer" tone="primary" />}
        </View>
      )}
      <View style={s.metaRow}>
        <Pill label={item.level} icon="speedometer-outline" />
        {times.map((x) => <Pill key={x} label={x} icon="time-outline" />)}
        {!times.length && <Pill label="Saatler esnek" icon="time-outline" />}
      </View>

      <View style={s.actions}>
        <Button label="Geç" variant="ghost" small onPress={onSkip} />
        <Button label="Partner ol" small onPress={onRequest} loading={sending} />
      </View>
    </Card>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    list: { paddingHorizontal: space.lg, paddingBottom: 96, gap: space.md },
    header: { gap: space.md, paddingTop: space.md },
    hello: { color: t.textSecondary, fontSize: 14 },
    title: { color: t.text, fontSize: 26, fontWeight: '800', marginTop: 2, lineHeight: 32 },
    search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, borderRadius: radius.md, paddingHorizontal: space.md, height: 48 },
    searchInput: { flex: 1, color: t.text, fontSize: 15, outlineStyle: 'none' } as never,
    chips: { gap: space.sm, paddingRight: space.lg },
    section: { color: t.textSecondary, fontSize: 13, marginTop: space.xs },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    name: { color: t.text, fontSize: 16, fontWeight: '700' },
    bio: { color: t.textSecondary, fontSize: 13, marginTop: 2 },
    catBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 },
    catBadgeText: { fontSize: 12, fontWeight: '600' },
    goal: { color: t.text, fontSize: 16, lineHeight: 23 },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm },
  });
