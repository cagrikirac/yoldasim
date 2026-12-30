import { KeyboardAvoidingView, Platform } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { GoalForm } from '../components/GoalForm';
import { categories } from '../data/mock';
import { useAddGoal } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { haptic } from '../lib/platform';
import { useTheme } from '../theme';

export default function AddGoal() {
  const t = useTheme();
  const params = useLocalSearchParams<{ category?: string }>();
  const add = useAddGoal();
  const category = categories.some((c) => c.id === params.category && c.id !== 'all') ? params.category : undefined;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <GoalForm
        initial={{ category_id: category }}
        submitLabel="Hedefi ekle"
        busy={add.isPending}
        error={add.isError ? friendlyError(add.error, 'Hedef kaydedilemedi. Tekrar dene.') : undefined}
        onSubmit={(v) =>
          add.mutate(v, {
            onSuccess: () => {
              haptic.success();
              router.back();
            },
          })
        }
      />
    </KeyboardAvoidingView>
  );
}
