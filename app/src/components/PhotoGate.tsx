import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useConfirmAdult } from '../lib/api';
import { useAuth } from '../lib/auth';
import { friendlyError } from '../lib/errors';
import { PHOTO_TTL_HOURS } from '../lib/photoRules';
import { PhotoSource, PickedPhoto, pickPhoto } from '../lib/photos';
import { space, useTheme } from '../theme';
import { Button, Sheet, SheetItem } from './ui';

const NOTICE_KEY = 'photo-notice-v1';

type Step = 'adult' | 'notice' | 'source' | null;

// Fotoğraf seçme akışı: (1) 18+ onayı (bir kez), (2) kısa bilgilendirme (bir kez), (3) kamera/galeri seçimi, (4) çekme ve sıkıştırma.
// Kullanıcı vazgeçerse null döner; hatalar `error` içinde anlaşılır metinle verilir.
export function usePhotoPicker() {
  const t = useTheme();
  const { profile } = useAuth();
  const confirmAdult = useConfirmAdult();
  const [step, setStep] = useState<Step>(null);
  const [error, setError] = useState<string | null>(null);
  const resolver = useRef<((v: unknown) => void) | null>(null);

  const ask = <T,>(next: Step) =>
    new Promise<T>((resolve) => {
      resolver.current = resolve as (v: unknown) => void;
      setStep(next);
    });

  const settle = (value: unknown) => {
    setStep(null);
    resolver.current?.(value);
    resolver.current = null;
  };

  const pick = async (): Promise<PickedPhoto | null> => {
    setError(null);
    try {
      if (!profile?.adult_confirmed_at && !(await ask<boolean>('adult'))) return null;
      const seen = await AsyncStorage.getItem(NOTICE_KEY).catch(() => null);
      if (!seen && !(await ask<boolean>('notice'))) return null;
      const source = await ask<PhotoSource | null>('source');
      if (!source) return null;
      return await pickPhoto(source);
    } catch (e) {
      setError(friendlyError(e, 'Fotoğraf alınamadı. Tekrar dene.'));
      return null;
    }
  };

  const element = (
    <>
      <Sheet visible={step === 'adult'} onClose={() => settle(false)} title="18 yaşından büyük müsün?">
        <Text style={{ color: t.textSecondary, lineHeight: 21 }}>
          Fotoğraf paylaşımı yalnızca 18 yaşını doldurmuş kullanıcılara açıktır. Bu onay hesabına bir kez kaydedilir.
        </Text>
        {confirmAdult.isError && <Text style={{ color: t.danger }}>{friendlyError(confirmAdult.error)}</Text>}
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          <Button
            label="Evet, 18 yaşından büyüğüm"
            loading={confirmAdult.isPending}
            onPress={() => confirmAdult.mutate(undefined, { onSuccess: () => settle(true) })}
          />
          <Button label="Vazgeç" variant="ghost" onPress={() => settle(false)} />
        </View>
      </Sheet>

      <Sheet visible={step === 'notice'} onClose={() => settle(false)} title="Fotoğraf paylaşırken">
        {[
          ['people-outline', 'Fotoğraf yalnızca yol arkadaşınla paylaşılır.'],
          ['time-outline', `${PHOTO_TTL_HOURS} saat sonra kalıcı olarak silinir.`],
          ['shield-checkmark-outline', 'Adres, kimlik ya da başkalarının kişisel bilgisini paylaşma.'],
          ['flag-outline', 'Uygunsuz paylaşımlar hesabının kapatılmasına yol açabilir.'],
        ].map(([icon, text]) => (
          <View key={text} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 4 }}>
            <Ionicons name={icon as 'time-outline'} size={20} color={t.primary} />
            <Text style={{ flex: 1, color: t.text, lineHeight: 21 }}>{text}</Text>
          </View>
        ))}
        <Text
          accessibilityRole="link"
          onPress={() => { settle(false); router.push('/settings/legal/kvkk'); }}
          style={{ color: t.primary, marginTop: 4 }}
        >
          Verilerin nasıl işlendiğini gör
        </Text>
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          <Button
            label="Anladım, devam et"
            onPress={async () => {
              await AsyncStorage.setItem(NOTICE_KEY, new Date().toISOString()).catch(() => {});
              settle(true);
            }}
          />
          <Button label="Vazgeç" variant="ghost" onPress={() => settle(false)} />
        </View>
      </Sheet>

      <Sheet visible={step === 'source'} onClose={() => settle(null)} title="Fotoğraf ekle">
        <SheetItem icon="camera-outline" label="Kamera" sub="Şimdi bir kare çek" onPress={() => settle('camera')} />
        <SheetItem icon="images-outline" label="Galeri" onPress={() => settle('library')} />
      </Sheet>
    </>
  );

  return { pick, element, error, clearError: () => setError(null) };
}
