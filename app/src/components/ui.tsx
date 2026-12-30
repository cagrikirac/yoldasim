import { ReactNode, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Animated, Modal, Pressable, StyleProp, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { IconName } from '../data/mock';
import { haptic } from '../lib/platform';
import { radius, space, Theme, useTheme } from '../theme';

const useStyles = <T extends StyleSheet.NamedStyles<T>>(make: (t: Theme) => T) => {
  const t = useTheme();
  return { t, s: useMemo(() => StyleSheet.create(make(t)), [t]) }; // eslint-disable-line react-hooks/exhaustive-deps
};

// ---------------------------------------------------------------- Button
type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, variant = 'primary', icon, loading, disabled, small, style }: ButtonProps) {
  const { t, s } = useStyles((t) => ({
    base: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: radius.md, paddingHorizontal: 18 },
    primary: { backgroundColor: t.primary },
    secondary: { backgroundColor: t.surfaceAlt },
    ghost: { backgroundColor: 'transparent' },
    danger: { backgroundColor: t.danger + '1F' },
    text: { fontWeight: '700', fontSize: 15 },
    off: { opacity: 0.5 },
  }));
  const color = variant === 'primary' ? t.onPrimary : variant === 'danger' ? t.danger : variant === 'ghost' ? t.textSecondary : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || loading}
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={({ pressed }) => [s.base, s[variant], { height: small ? 38 : 50 }, (disabled || loading) && s.off, pressed && { opacity: 0.85 }, style]}
    >
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={18} color={color} />}
          <Text style={[s.text, { color, fontSize: small ? 14 : 15 }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

// ---------------------------------------------------------------- Card
export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const { s } = useStyles((t) => ({
    card: { backgroundColor: t.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: t.border, padding: space.lg, gap: space.md },
  }));
  if (onPress) return <Pressable onPress={onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.9 }, style]}>{children}</Pressable>;
  return <View style={[s.card, style]}>{children}</View>;
}

// ---------------------------------------------------------------- Avatar
export function Avatar({ name, color, size = 44 }: { name: string; color?: string; size?: number }) {
  const t = useTheme();
  const c = color ?? t.primary;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c + '26', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: c, fontWeight: '700', fontSize: size * 0.34 }}>{name.slice(0, 2).toUpperCase()}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- başlıklar ve çipler
export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  const { s } = useStyles((t) => ({
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.sm },
    title: { color: t.text, fontSize: 17, fontWeight: '700' },
  }));
  return (
    <View style={s.row}>
      <Text accessibilityRole="header" style={s.title}>{title}</Text>
      {action}
    </View>
  );
}

export function Chip({ label, icon, color, selected, onPress }: { label: string; icon?: IconName; color?: string; selected?: boolean; onPress?: () => void }) {
  const t = useTheme();
  const c = color ?? t.primary;
  const body = (
    <View
      style={{
        flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: radius.pill,
        borderWidth: 1, borderColor: selected ? c : t.border, backgroundColor: selected ? c : t.surface,
      }}
    >
      {icon && <Ionicons name={icon} size={15} color={selected ? '#FFFFFF' : c} />}
      <Text style={{ color: selected ? '#FFFFFF' : t.textSecondary, fontSize: 14, fontWeight: selected ? '600' : '500' }}>{label}</Text>
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!selected }} accessibilityLabel={label} onPress={() => { haptic.select(); onPress(); }}>
      {body}
    </Pressable>
  );
}

export function Pill({ label, icon, tone = 'neutral' }: { label: string; icon?: IconName; tone?: 'neutral' | 'primary' | 'success' }) {
  const t = useTheme();
  const bg = tone === 'primary' ? t.primarySoft : tone === 'success' ? t.successSoft : t.surfaceAlt;
  const fg = tone === 'primary' ? t.primary : tone === 'success' ? t.success : t.textSecondary;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 }}>
      {icon && <Ionicons name={icon} size={13} color={fg} />}
      <Text style={{ color: fg, fontSize: 12, fontWeight: '500' }}>{label}</Text>
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { id: T; label: string; icon?: IconName }[]; value: T; onChange: (v: T) => void }) {
  const { t, s } = useStyles((t) => ({
    wrap: { flexDirection: 'row', backgroundColor: t.surfaceAlt, borderRadius: radius.md, padding: 4, gap: 4 },
    seg: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: radius.sm },
  }));
  return (
    <View style={s.wrap} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable key={o.id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => { haptic.select(); onChange(o.id); }} style={[s.seg, on && { backgroundColor: t.primary }]}>
            {o.icon && <Ionicons name={o.icon} size={16} color={on ? t.onPrimary : t.textSecondary} />}
            <Text style={{ color: on ? t.onPrimary : t.textSecondary, fontSize: 13, fontWeight: on ? '700' : '500' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------- form alanı
export function Field({ label, error, style, ...props }: TextInputProps & { label?: string; error?: string }) {
  const { t, s } = useStyles((t) => ({
    label: { color: t.textSecondary, fontSize: 13, fontWeight: '600', marginBottom: 6 },
    input: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, borderRadius: radius.md, paddingHorizontal: space.lg, minHeight: 50, color: t.text, fontSize: 16 },
    error: { color: t.danger, fontSize: 13, marginTop: 6 },
  }));
  return (
    <View>
      {!!label && <Text style={s.label}>{label}</Text>}
      <TextInput
        placeholderTextColor={t.textMuted}
        accessibilityLabel={label ?? props.placeholder}
        style={[s.input, error ? { borderColor: t.danger } : null, style]}
        {...props}
      />
      {!!error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}

// ---------------------------------------------------------------- yükleniyor / boş / hata
export function Skeleton({ height = 16, width, r = 8, style }: { height?: number; width?: number | `${number}%`; r?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const [v] = useState(() => new Animated.Value(0.45));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View accessibilityElementsHidden style={[{ height, width: width ?? '100%', borderRadius: r, backgroundColor: t.surfaceAlt, opacity: v }, style]} />;
}

export function SkeletonCard() {
  return (
    <Card>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <Skeleton height={46} width={46} r={23} />
        <View style={{ flex: 1, gap: 8 }}>
          <Skeleton height={14} width="45%" />
          <Skeleton height={12} width="30%" />
        </View>
      </View>
      <Skeleton height={14} />
      <Skeleton height={14} width="70%" />
    </Card>
  );
}

export function EmptyState({ icon, title, body, actionLabel, onAction }: { icon: IconName; title: string; body?: string; actionLabel?: string; onAction?: () => void }) {
  const { t, s } = useStyles((t) => ({
    wrap: { alignItems: 'center', gap: space.sm, paddingVertical: space.xl, paddingHorizontal: space.xl },
    ring: { width: 72, height: 72, borderRadius: 36, backgroundColor: t.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
    title: { color: t.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
    body: { color: t.textSecondary, textAlign: 'center', lineHeight: 21 },
  }));
  return (
    <View style={s.wrap}>
      <View style={s.ring}><Ionicons name={icon} size={30} color={t.primary} /></View>
      <Text style={s.title}>{title}</Text>
      {!!body && <Text style={s.body}>{body}</Text>}
      {actionLabel && onAction && <Button label={actionLabel} onPress={onAction} small style={{ marginTop: space.sm }} />}
    </View>
  );
}

export function ErrorState({ message = 'Bir sorun oluştu.', onRetry }: { message?: string; onRetry?: () => void }) {
  return <EmptyState icon="cloud-offline-outline" title="Yüklenemedi" body={message} actionLabel={onRetry ? 'Tekrar dene' : undefined} onAction={onRetry} />;
}

// ---------------------------------------------------------------- alt sayfa
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const { s } = useStyles((t) => ({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: t.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: space.lg, paddingBottom: space.xl + 8, gap: space.sm },
    grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.border, marginBottom: space.sm },
    title: { color: t.text, fontSize: 17, fontWeight: '700', marginBottom: space.xs },
  }));
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Kapat">
        <Pressable style={s.sheet} onPress={() => {}}>
          <View style={s.grab} />
          {!!title && <Text accessibilityRole="header" style={s.title}>{title}</Text>}
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function SheetItem({ icon, label, onPress, destructive, sub }: { icon: IconName; label: string; onPress: () => void; destructive?: boolean; sub?: string }) {
  const t = useTheme();
  const color = destructive ? t.danger : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 6, borderRadius: radius.md }, pressed && { backgroundColor: t.surfaceAlt }]}
    >
      <Ionicons name={icon} size={22} color={color} />
      <View style={{ flex: 1 }}>
        <Text style={{ color, fontSize: 16 }}>{label}</Text>
        {!!sub && <Text style={{ color: t.textSecondary, fontSize: 13, marginTop: 2 }}>{sub}</Text>}
      </View>
    </Pressable>
  );
}

// ---------------------------------------------------------------- snackbar ("Geri al")
export function Snackbar({ message, actionLabel, onAction, onHide }: { message: string | null; actionLabel?: string; onAction?: () => void; onHide: () => void }) {
  const { t, s } = useStyles((t) => ({
    bar: { position: 'absolute', left: space.lg, right: space.lg, bottom: space.lg, backgroundColor: t.text, borderRadius: radius.md, paddingHorizontal: space.lg, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: space.md },
  }));
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(onHide, 5000);
    return () => clearTimeout(id);
  }, [message, onHide]);
  if (!message) return null;
  return (
    <View style={s.bar} accessibilityLiveRegion="polite">
      <Text style={{ flex: 1, color: t.bg, fontSize: 14 }}>{message}</Text>
      {actionLabel && onAction && (
        <Pressable onPress={() => { onAction(); onHide(); }} accessibilityRole="button">
          <Text style={{ color: t.primary, fontWeight: '700', fontSize: 14 }}>{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}
