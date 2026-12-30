import { useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { isPhotoExpired, photoHoursLeft, PHOTO_TTL_HOURS } from '../lib/photoRules';
import { usePhotoUrl } from '../lib/photos';
import { radius, space, useTheme } from '../theme';
import { Skeleton } from './ui';

// Gelen fotoğraflar dokunmadan açılmaz (istenmeyen görsele karşı); kendi fotoğrafın hemen görünür.
// Adres yalnızca açılınca istenir, kapalıyken hiçbir görsel indirilmez.
export function PhotoView({
  path, createdAt, mine, onReport, ignoreExpiry, compact,
}: {
  path: string;
  createdAt: string;
  mine?: boolean;
  onReport?: () => void;
  ignoreExpiry?: boolean; // moderasyon incelemesi
  compact?: boolean;
}) {
  const t = useTheme();
  const [revealed, setRevealed] = useState(!!mine || !!ignoreExpiry);
  const [full, setFull] = useState(false);
  const expired = !ignoreExpiry && isPhotoExpired(createdAt);
  const url = usePhotoUrl(path, revealed && !expired);
  const height = compact ? 150 : 200;

  if (expired) {
    return (
      <View style={[s.box, { height: 84, backgroundColor: t.surfaceAlt }]} accessible accessibilityLabel="Fotoğrafın süresi doldu">
        <Ionicons name="time-outline" size={22} color={t.textMuted} />
        <Text style={{ color: t.textMuted, fontSize: 13 }}>Fotoğrafın süresi doldu ({PHOTO_TTL_HOURS} saat)</Text>
      </View>
    );
  }

  if (!revealed) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Fotoğrafı görmek için dokun"
        onPress={() => setRevealed(true)}
        style={[s.box, { height, backgroundColor: t.surfaceAlt, borderColor: t.border, borderWidth: 1 }]}
      >
        <Ionicons name="eye-off-outline" size={26} color={t.textSecondary} />
        <Text style={{ color: t.text, fontWeight: '600' }}>Fotoğrafı görmek için dokun</Text>
        <Text style={{ color: t.textMuted, fontSize: 12 }}>{photoHoursLeft(createdAt)} saat sonra silinir</Text>
      </Pressable>
    );
  }

  if (url.isLoading) return <Skeleton height={height} r={radius.md} />;
  if (url.isError || !url.data) {
    return (
      <View style={[s.box, { height: 84, backgroundColor: t.surfaceAlt }]}>
        <Ionicons name="image-outline" size={22} color={t.textMuted} />
        <Text style={{ color: t.textMuted, fontSize: 13 }}>Fotoğraf yüklenemedi</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 6 }}>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel="Fotoğrafı büyüt" onPress={() => setFull(true)}>
        <Image source={{ uri: url.data }} style={{ width: '100%', height, borderRadius: radius.md, backgroundColor: t.surfaceAlt }} resizeMode="cover" />
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: mine ? t.onPrimary : t.textMuted, opacity: mine ? 0.85 : 1, fontSize: 12 }}>{ignoreExpiry ? 'İnceleme için saklanıyor' : `${photoHoursLeft(createdAt)} saat sonra silinir`}</Text>
        {onReport && !mine && (
          <Pressable onPress={onReport} accessibilityRole="button" accessibilityLabel="Fotoğrafı şikayet et" hitSlop={8} style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
            <Ionicons name="flag-outline" size={14} color={t.textSecondary} />
            <Text style={{ color: t.textSecondary, fontSize: 12 }}>Şikayet et</Text>
          </Pressable>
        )}
      </View>

      <Modal visible={full} transparent animationType="fade" onRequestClose={() => setFull(false)}>
        <Pressable style={s.overlay} onPress={() => setFull(false)} accessibilityLabel="Kapat">
          <Image source={{ uri: url.data }} style={{ width: '100%', height: '80%' }} resizeMode="contain" />
          <View style={s.close}><Ionicons name="close" size={26} color="#FFFFFF" /></View>
        </Pressable>
      </Modal>
    </View>
  );
}

// Seçilen fotoğrafın küçük önizlemesi (gönderilmeden önce, kaldırılabilir).
export function PhotoThumb({ uri, onRemove }: { uri: string; onRemove: () => void }) {
  const t = useTheme();
  return (
    <View style={{ width: 84, height: 84 }}>
      <Image source={{ uri }} style={{ width: 84, height: 84, borderRadius: radius.md, backgroundColor: t.surfaceAlt }} />
      <Pressable
        onPress={onRemove}
        accessibilityRole="button"
        accessibilityLabel="Fotoğrafı kaldır"
        hitSlop={8}
        style={{ position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: t.text, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name="close" size={14} color={t.bg} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  box: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: space.xs },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
  close: { position: 'absolute', top: 48, right: 20 },
});
