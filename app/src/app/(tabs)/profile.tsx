import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Avatar, SectionTitle, Segmented } from '../../components/ui';
import type { IconName } from '../../data/mock';
import { useIsAdmin, usePartnerships } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { confirmAction } from '../../lib/platform';
import { radius, space, Theme, ThemeMode, useTheme, useThemeMode } from '../../theme';

const MODES: { id: ThemeMode; label: string; icon: IconName }[] = [
  { id: 'system', label: 'Sistem', icon: 'phone-portrait-outline' },
  { id: 'light', label: 'Aydınlık', icon: 'sunny-outline' },
  { id: 'dark', label: 'Koyu', icon: 'moon-outline' },
];

export default function Profile() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const { mode, setMode } = useThemeMode();
  const { profile, session, signOut } = useAuth();
  const partnerships = usePartnerships({ includeEnded: true });
  const isAdmin = useIsAdmin();

  const name = profile?.username ?? 'Sen';
  const list = partnerships.data ?? [];
  const best = Math.max(0, ...list.map((p) => Math.max(p.bestStreak, p.streak)));
  const total = list.reduce((sum, p) => sum + p.totalCheckIns, 0);
  const active = list.filter((p) => p.status === 'active').length;

  const logout = async () => {
    if (await confirmAction({ title: 'Çıkış yapılsın mı?', confirmLabel: 'Çıkış yap' })) signOut();
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={s.content}>
      <View style={s.head}>
        <Avatar name={name} size={84} />
        <Text accessibilityRole="header" style={s.name}>{name}</Text>
        <Text style={s.sub}>{profile?.bio || session?.user.email}</Text>
      </View>

      <View style={s.stats}>
        {[[best, 'En uzun seri'], [total, 'Check-in'], [active, 'Aktif yoldaş']].map(([v, l]) => (
          <View key={l as string} style={s.stat}>
            <Text style={s.statValue}>{v}</Text>
            <Text style={s.statLabel}>{l}</Text>
          </View>
        ))}
      </View>

      <SectionTitle title="Görünüm" />
      <Segmented options={MODES} value={mode} onChange={setMode} />

      <SectionTitle title="Hesap" />
      <Row s={s} t={t} icon="create-outline" label="Profili düzenle" onPress={() => router.push('/settings/edit-profile')} />
      <Row s={s} t={t} icon="notifications-outline" label="Bildirimler" onPress={() => router.push('/settings/notifications')} />
      <Row s={s} t={t} icon="ban-outline" label="Engellenenler" onPress={() => router.push('/settings/blocked')} />
      {isAdmin.data && <Row s={s} t={t} icon="shield-checkmark-outline" label="Moderasyon" onPress={() => router.push('/admin')} />}

      <SectionTitle title="Gizlilik ve yasal" />
      <Row s={s} t={t} icon="lock-closed-outline" label="Gizlilik politikası" onPress={() => router.push('/settings/legal/privacy')} />
      <Row s={s} t={t} icon="document-text-outline" label="KVKK aydınlatma metni" onPress={() => router.push('/settings/legal/kvkk')} />
      <Row s={s} t={t} icon="reader-outline" label="Kullanım şartları" onPress={() => router.push('/settings/legal/terms')} />

      <SectionTitle title="Oturum" />
      <Row s={s} t={t} icon="log-out-outline" label="Çıkış yap" onPress={logout} />
      <Row s={s} t={t} icon="trash-outline" label="Hesabı sil" danger onPress={() => router.push('/settings/delete-account')} />
    </ScrollView>
  );
}

function Row({ s, t, icon, label, onPress, danger }: { s: ReturnType<typeof makeStyles>; t: Theme; icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.item, pressed && { opacity: 0.85 }]}>
      <Ionicons name={icon} size={20} color={danger ? t.danger : t.textSecondary} />
      <Text style={[s.itemText, danger && { color: t.danger }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    content: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
    head: { alignItems: 'center', gap: space.sm, paddingVertical: space.lg },
    name: { color: t.text, fontSize: 22, fontWeight: '800' },
    sub: { color: t.textSecondary, textAlign: 'center', paddingHorizontal: 24 },
    stats: { flexDirection: 'row', gap: space.sm },
    stat: { flex: 1, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, borderRadius: radius.md, paddingVertical: space.md, alignItems: 'center', gap: 2 },
    statValue: { color: t.text, fontSize: 22, fontWeight: '800' },
    statLabel: { color: t.textSecondary, fontSize: 12 },
    item: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: t.surface, borderRadius: radius.md, borderWidth: 1, borderColor: t.border, padding: space.lg },
    itemText: { flex: 1, color: t.text, fontSize: 15 },
  });
