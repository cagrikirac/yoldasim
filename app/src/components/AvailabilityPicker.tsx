import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BANDS, DAY_SHORT, key, Selection, toggle } from '../lib/availability';
import { haptic } from '../lib/platform';
import { radius, space, Theme, useTheme } from '../theme';
import { Chip } from './ui';

// Gün × zaman dilimi ızgarası. Seçim, üst bileşende `Selection` (gün:bant anahtarları) olarak tutulur.
export function AvailabilityPicker({ value, onChange }: { value: Selection; onChange: (s: Selection) => void }) {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);

  const preset = (days: number[], bands: string[]) => {
    const next = new Set(value);
    for (const d of days) for (const b of bands) next.add(key(d, b as never));
    onChange(next);
  };

  return (
    <View style={{ gap: space.md }}>
      <View style={s.presets}>
        <Chip label="Hafta içi akşam" onPress={() => preset([0, 1, 2, 3, 4], ['evening'])} />
        <Chip label="Hafta sonu" onPress={() => preset([5, 6], ['morning', 'afternoon'])} />
        <Chip label="Temizle" onPress={() => onChange(new Set())} />
      </View>

      <View style={s.grid} accessibilityLabel="Müsaitlik seçimi">
        <View style={s.row}>
          <View style={s.bandLabel} />
          {DAY_SHORT.map((d) => (
            <Text key={d} style={s.dayLabel}>{d}</Text>
          ))}
        </View>
        {BANDS.map((b) => (
          <View key={b.id} style={s.row}>
            <View style={s.bandLabel}>
              <Text style={s.bandText}>{b.label}</Text>
              <Text style={s.bandHours}>{b.hours}</Text>
            </View>
            {DAY_SHORT.map((d, i) => {
              const on = value.has(key(i, b.id));
              return (
                <Pressable
                  key={d}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${d} ${b.label}`}
                  onPress={() => {
                    haptic.select();
                    onChange(toggle(value, i, b.id));
                  }}
                  style={[s.cell, on && s.cellOn]}
                />
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    presets: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    grid: { gap: 6 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    bandLabel: { width: 86 },
    bandText: { color: t.text, fontSize: 13, fontWeight: '500' },
    bandHours: { color: t.textMuted, fontSize: 11 },
    dayLabel: { flex: 1, textAlign: 'center', color: t.textSecondary, fontSize: 11 },
    cell: { flex: 1, height: 38, borderRadius: radius.sm, backgroundColor: t.surfaceAlt, borderWidth: 1, borderColor: t.border },
    cellOn: { backgroundColor: t.primary, borderColor: t.primary },
  });
