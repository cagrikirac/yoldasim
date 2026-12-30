import { ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { categories } from '../data/mock';
import { goalTemplates } from '../data/templates';
import { selectionToSlots, slotsToSelection, type Slot } from '../lib/availability';
import type { Level } from '../lib/api';
import { space, useTheme } from '../theme';
import { AvailabilityPicker } from './AvailabilityPicker';
import { Button, Chip, Field, Segmented } from './ui';

const LEVELS: Level[] = ['Başlangıç', 'Orta', 'İleri'];
const OPTIONS = categories.filter((c) => c.id !== 'all');

export type GoalValues = { category_id: string; title: string; level: Level; slots: Slot[] };

// Hedef ekleme, düzenleme ve onboarding'de ortak kullanılan form.
export function GoalForm({
  initial, lockCategory, submitLabel, busy, error, onSubmit, secondary, footer,
}: {
  footer?: ReactNode;
  initial?: Partial<GoalValues>;
  lockCategory?: boolean;
  submitLabel: string;
  busy?: boolean;
  error?: string;
  onSubmit: (v: GoalValues) => void;
  secondary?: { label: string; onPress: () => void };
}) {
  const t = useTheme();
  const [category, setCategory] = useState(initial?.category_id ?? 'study');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [level, setLevel] = useState<Level>(initial?.level ?? 'Başlangıç');
  const [sel, setSel] = useState(() => slotsToSelection(initial?.slots ?? []));
  const [localError, setLocalError] = useState('');

  const submit = () => {
    if (title.trim().length < 3) return setLocalError('Hedefini birkaç kelimeyle anlat (en az 3 karakter).');
    setLocalError('');
    onSubmit({ category_id: category, title: title.trim(), level, slots: selectionToSlots(sel) });
  };

  return (
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {!lockCategory && (
        <View style={s.block}>
          <Text style={[s.label, { color: t.textSecondary }]}>Kategori</Text>
          <View style={s.wrap}>
            {OPTIONS.map((c) => (
              <Chip key={c.id} label={c.name} icon={c.icon} color={c.color} selected={category === c.id} onPress={() => setCategory(c.id)} />
            ))}
          </View>
        </View>
      )}

      <View style={s.block}>
        <Field
          label="Hedefin"
          value={title}
          onChangeText={setTitle}
          placeholder="Örn. Günde 2 saat düzenli ders çalışmak"
          multiline
          maxLength={200}
          style={{ minHeight: 96, paddingTop: space.md, textAlignVertical: 'top' }}
          error={localError || undefined}
        />
        <View style={s.wrap}>
          {(goalTemplates[category] ?? []).map((tpl) => (
            <Chip key={tpl} label={tpl} onPress={() => setTitle(tpl)} />
          ))}
        </View>
      </View>

      <View style={s.block}>
        <Text style={[s.label, { color: t.textSecondary }]}>Seviyen</Text>
        <Segmented options={LEVELS.map((l) => ({ id: l, label: l }))} value={level} onChange={setLevel} />
      </View>

      <View style={s.block}>
        <Text style={[s.label, { color: t.textSecondary }]}>Ne zaman müsaitsin? (isteğe bağlı)</Text>
        <Text style={{ color: t.textMuted, fontSize: 13, marginTop: -4 }}>Ortak saatleri olan kişiler sana önce gösterilir.</Text>
        <AvailabilityPicker value={sel} onChange={setSel} />
      </View>

      {!!error && <Text style={{ color: t.danger, fontSize: 14 }}>{error}</Text>}
      <Button label={submitLabel} onPress={submit} loading={busy} />
      {secondary && <Button label={secondary.label} onPress={secondary.onPress} variant="ghost" />}
      {footer}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { padding: space.xl, gap: space.xl },
  block: { gap: space.sm },
  label: { fontSize: 13, fontWeight: '600' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
