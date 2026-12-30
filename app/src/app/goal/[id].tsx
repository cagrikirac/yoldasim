import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { GoalForm } from '../../components/GoalForm';
import { Button, ErrorState, Pill, Skeleton } from '../../components/ui';
import { categoryOf } from '../../data/mock';
import { useGoalDetail, useSetGoalStatus, useUpdateGoal } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { confirmAction, haptic } from '../../lib/platform';
import { space, useTheme } from '../../theme';

const STATUS: Record<string, string> = {
  active: 'Partner aranıyor', matched: 'Eşleşti', paused: 'Duraklatıldı', completed: 'Tamamlandı', archived: 'Arşivlendi',
};

export default function GoalScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const goal = useGoalDetail(id);
  const update = useUpdateGoal();
  const setStatus = useSetGoalStatus();
  const [saved, setSaved] = useState(false);

  if (goal.isLoading) return <View style={{ padding: space.xl, gap: space.md }}><Skeleton height={24} width="50%" /><Skeleton height={96} /><Skeleton height={160} /></View>;
  if (goal.isError || !goal.data) return <ErrorState message={friendlyError(goal.error, 'Hedef yüklenemedi.')} onRetry={() => goal.refetch()} />;

  const g = goal.data;
  const cat = categoryOf(g.category_id);
  const editable = ['active', 'paused', 'matched'].includes(g.status);

  const change = async (status: 'active' | 'paused' | 'completed' | 'archived') => {
    const copy = {
      paused: { title: 'Hedef duraklatılsın mı?', message: 'Keşfet\'te görünmez ve bekleyen isteklerin kapanır. İstediğin zaman yeniden başlatabilirsin.', label: 'Duraklat' },
      active: { title: 'Hedef yeniden başlatılsın mı?', message: 'Tekrar Keşfet\'te görünür.', label: 'Yeniden başlat' },
      completed: {
        title: 'Hedef tamamlandı mı?',
        message: g.status === 'matched' ? 'Ortaklık sona erer, seri ve istatistiklerin geçmişte saklanır. Yoldaşının hedefi yeniden partner arar.' : 'Geçmiş istatistiklerin korunur.',
        label: 'Tamamlandı',
      },
      archived: { title: 'Hedef arşivlensin mi?', message: 'Listelerden kalkar. Geçmiş kayıtlar korunur.', label: 'Arşivle' },
    }[status];
    if (!(await confirmAction({ title: copy.title, message: copy.message, confirmLabel: copy.label, destructive: status === 'archived' }))) return;
    setStatus.mutate({ id, status }, { onSuccess: () => { haptic.success(); router.back(); } });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingHorizontal: space.xl, paddingTop: space.lg, flexDirection: 'row', gap: space.sm }}>
        <Pill label={cat.name} icon={cat.icon} />
        <Pill label={STATUS[g.status] ?? g.status} tone={g.status === 'matched' ? 'success' : g.status === 'active' ? 'primary' : 'neutral'} />
      </View>
      {editable ? (
        <GoalForm
          key={g.id + g.title}
          lockCategory
          initial={{ category_id: g.category_id, title: g.title, level: g.level, slots: g.goal_availability }}
          submitLabel={saved ? 'Kaydedildi' : 'Değişiklikleri kaydet'}
          busy={update.isPending}
          error={update.isError ? friendlyError(update.error, 'Kaydedilemedi. Tekrar dene.') : setStatus.isError ? friendlyError(setStatus.error) : undefined}
          onSubmit={(v) => {
            setSaved(false);
            update.mutate({ id, title: v.title, level: v.level, slots: v.slots }, { onSuccess: () => { haptic.success(); setSaved(true); } });
          }}
          footer={
            <View style={{ gap: space.sm, marginTop: space.md }}>
              <Text style={{ color: t.textSecondary, fontSize: 13, fontWeight: '600' }}>Hedef durumu</Text>
              {g.status === 'active' && <Button label="Duraklat" icon="pause" variant="secondary" onPress={() => change('paused')} loading={setStatus.isPending} />}
              {g.status === 'paused' && <Button label="Yeniden başlat" icon="play" variant="secondary" onPress={() => change('active')} loading={setStatus.isPending} />}
              <Button label="Hedefi tamamla" icon="trophy-outline" variant="secondary" onPress={() => change('completed')} loading={setStatus.isPending} />
              {g.status !== 'matched' && <Button label="Arşivle" icon="archive-outline" variant="danger" onPress={() => change('archived')} loading={setStatus.isPending} />}
              {g.status === 'matched' && <Text style={{ color: t.textMuted, fontSize: 13 }}>Eşleşmiş hedefi arşivlemek için önce ortaklığı bitir.</Text>}
            </View>
          }
        />
      ) : (
        <View style={{ padding: space.xl, gap: space.md }}>
          <Text style={{ color: t.text, fontSize: 17, lineHeight: 24 }}>{g.title}</Text>
          <Text style={{ color: t.textSecondary }}>Bu hedef artık düzenlenemez. Geçmiş kayıtların korunuyor.</Text>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
