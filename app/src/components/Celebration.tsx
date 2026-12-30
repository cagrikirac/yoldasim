import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';

// Kilometre taşına ulaşınca kısa bir kutlama (alev büyür, mesaj belirir, kendiliğinden kapanır).
export function Celebration({ days, onDone }: { days: number | null; onDone: () => void }) {
  const t = useTheme();
  const [scale] = useState(() => new Animated.Value(0.4));
  const [fade] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (days === null) return;
    scale.setValue(0.4);
    fade.setValue(0);
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 4, tension: 90, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }),
    ]).start();
    const id = setTimeout(onDone, 2600);
    return () => clearTimeout(id);
  }, [days, scale, fade, onDone]);

  if (days === null) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityLiveRegion="polite">
      <Animated.View style={[s.wrap, { opacity: fade, backgroundColor: t.surface, borderColor: t.primary }]}>
        <Animated.View style={{ transform: [{ scale }] }}>
          <Ionicons name="flame" size={64} color={t.primary} />
        </Animated.View>
        <Text style={[s.big, { color: t.text }]}>{days} günlük seri!</Text>
        <Text style={{ color: t.textSecondary, fontSize: 14 }}>Birlikte devam ediyorsunuz.</Text>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', top: '32%', alignSelf: 'center', alignItems: 'center', gap: 6, paddingHorizontal: 36, paddingVertical: 24, borderRadius: 24, borderWidth: 2 },
  big: { fontSize: 24, fontWeight: '800' },
});
