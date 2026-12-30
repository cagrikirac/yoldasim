import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, ErrorState, Skeleton } from '../../components/ui';
import { NotificationPrefs, useNotificationPrefs, useSaveNotificationPrefs } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { enablePush, pushStatus, type PushStatus } from '../../lib/push';
import { radius, space, useTheme } from '../../theme';

const ROWS: { key: keyof Omit<NotificationPrefs, 'quiet_start' | 'quiet_end'>; label: string; sub: string }[] = [
  { key: 'requests', label: 'Partner istekleri', sub: 'İstek geldiğinde ve kabul edildiğinde' },
  { key: 'messages', label: 'Mesajlar', sub: 'Yoldaşından yeni mesaj gelince' },
  { key: 'checkins', label: 'Check-in hatırlatması', sub: 'Akşam, bugünkü check-in\'ini yapmadıysan' },
  { key: 'streak_alerts', label: 'Seri uyarıları', sub: 'Serin bozulma riskine girdiğinde' },
  { key: 'partner_activity', label: 'Yoldaş aktivitesi', sub: 'Yoldaşın check-in yapınca ya da seni hatırlatınca' },
];

const hh = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export default function NotificationSettings() {
  const t = useTheme();
  const prefs = useNotificationPrefs();
  const save = useSaveNotificationPrefs();
  const [push, setPush] = useState<PushStatus>('unsupported');
  useEffect(() => { pushStatus().then(setPush); }, []);

  if (prefs.isLoading) return <View style={{ padding: space.lg, gap: space.md }}><Skeleton height={64} r={16} /><Skeleton height={64} r={16} /></View>;
  if (prefs.isError || !prefs.data) return <ErrorState message={friendlyError(prefs.error)} onRetry={() => prefs.refetch()} />;

  const p = prefs.data;
  const quiet = p.quiet_start !== null && p.quiet_end !== null;
  const set = (patch: Partial<NotificationPrefs>) => save.mutate({ ...p, ...patch });
  const step = (field: 'quiet_start' | 'quiet_end', dir: 1 | -1) => set({ [field]: (((p[field] ?? 0) + dir * 60) % 1440 + 1440) % 1440 });

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ padding: space.lg, gap: space.md }}>
      {push !== 'granted' && (
        <Card>
          <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
            <Ionicons name="notifications-off-outline" size={24} color={t.textSecondary} />
            <Text style={{ flex: 1, color: t.textSecondary, lineHeight: 20 }}>
              {push === 'unsupported'
                ? 'Anlık bildirimler bu ortamda kullanılamıyor (Expo Go ve web). Tercihlerini şimdiden ayarlayabilirsin; uygulama mağaza sürümünde bildirimler çalışır.'
                : push === 'denied'
                  ? 'Bildirim izni kapalı. Telefonun Ayarlar bölümünden Yoldaşım için bildirimlere izin ver.'
                  : 'Bildirimler henüz açılmadı.'}
            </Text>
          </View>
          {push === 'undetermined' && <Button label="Bildirimleri aç" small onPress={async () => setPush(await enablePush())} />}
        </Card>
      )}

      {ROWS.map((r) => (
        <Card key={r.key} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>{r.label}</Text>
            <Text style={{ color: t.textSecondary, fontSize: 13 }}>{r.sub}</Text>
          </View>
          <Switch
            accessibilityLabel={r.label}
            value={p[r.key]}
            onValueChange={(v) => set({ [r.key]: v })}
            thumbColor="#FFFFFF" trackColor={{ true: t.primary, false: t.border }}
          />
        </Card>
      ))}

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>Sessiz saatler</Text>
            <Text style={{ color: t.textSecondary, fontSize: 13 }}>Bu saatlerde bildirim gelmez, sonra iletilir</Text>
          </View>
          <Switch accessibilityLabel="Sessiz saatler" value={quiet} onValueChange={(v) => set(v ? { quiet_start: 23 * 60, quiet_end: 7 * 60 } : { quiet_start: null, quiet_end: null })} thumbColor="#FFFFFF" trackColor={{ true: t.primary, false: t.border }} />
        </View>
        {quiet && (
          <View style={{ gap: space.sm }}>
            {(['quiet_start', 'quiet_end'] as const).map((f) => (
              <View key={f} style={s.stepRow}>
                <Text style={{ color: t.text, flex: 1 }}>{f === 'quiet_start' ? 'Başlangıç' : 'Bitiş'}</Text>
                <Button label="" icon="remove" variant="secondary" small onPress={() => step(f, -1)} style={s.stepBtn} />
                <Text style={{ color: t.text, fontSize: 18, fontWeight: '700', width: 64, textAlign: 'center' }}>{hh(p[f] ?? 0)}</Text>
                <Button label="" icon="add" variant="secondary" small onPress={() => step(f, 1)} style={s.stepBtn} />
              </View>
            ))}
          </View>
        )}
      </Card>
      {save.isError && <Text style={{ color: t.danger }}>{friendlyError(save.error, 'Tercihler kaydedilemedi. Tekrar dene.')}</Text>}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepBtn: { width: 44, paddingHorizontal: 0, borderRadius: radius.md },
});
