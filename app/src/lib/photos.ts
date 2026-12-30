// Fotoğraf çekme/seçme, sıkıştırma, yükleme ve imzalı adres. Kurallar (süre, boyut, yol) photoRules.ts'te.
import { useQuery } from '@tanstack/react-query';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { AppError } from './errors';
import { fitsServerLimit, meetsTarget, newPhotoPath, nextStep } from './photoRules';
import { isPreview, supabase } from './supabase';

export type PhotoSource = 'camera' | 'library';
export type PickedPhoto = { uri: string; bytes: number };

async function sizeOf(uri: string): Promise<number> {
  return (await (await fetch(uri)).blob()).size;
}

// Boyut hedefini tutturana kadar giderek küçülten yeniden kodlama. Yeniden kodlama konum gibi EXIF bilgisini de temizler.
async function compress(asset: { uri: string; width: number; height: number }): Promise<PickedPhoto> {
  const landscape = asset.width >= asset.height;
  const longSide = Math.max(asset.width, asset.height);
  let last: PickedPhoto | null = null;

  for (let i = 0; nextStep(i); i++) {
    const step = nextStep(i)!;
    const side = Math.min(step.maxSide, longSide); // küçük görseli büyütme
    const out = await ImageManipulator.manipulateAsync(
      asset.uri,
      [{ resize: landscape ? { width: side } : { height: side } }],
      { compress: step.quality, format: ImageManipulator.SaveFormat.JPEG },
    );
    last = { uri: out.uri, bytes: await sizeOf(out.uri) };
    if (meetsTarget(last.bytes)) return last;
  }
  if (last && fitsServerLimit(last.bytes)) return last; // hedefi tutturamadı ama sunucu sınırında
  throw new AppError('Fotoğraf çok büyük. Daha sade bir kare dene.');
}

// Önizleme modunda kamera yoktur: örnek bir görsel döner (yalnızca önizleme derlemesinde yüklenir).
// Koşul doğrudan ortam değişkenine bağlı olmalı: böylece derleyici dalı sabit olarak eler ve üretim paketine girmez.
const PREVIEW_IMAGE: string = process.env.EXPO_PUBLIC_PREVIEW ? require('../dev/previewImages').previewImages.self : ''; // eslint-disable-line @typescript-eslint/no-require-imports

// null: kullanıcı vazgeçti
export async function pickPhoto(source: PhotoSource): Promise<PickedPhoto | null> {
  if (isPreview) return { uri: PREVIEW_IMAGE, bytes: 180_000 };

  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new AppError('Kamera izni gerekli. Telefonunun Ayarlar bölümünden Yoldaşım için kamerayı açabilirsin.');
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false, exif: false };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (res.canceled || !res.assets?.length) return null;
  return compress(res.assets[0]);
}

// Yükler ve kayıt için yolu döner. Kayda geçirme (check_in / send_photo_message) ayrıca sunucuda yapılır.
export async function uploadPhoto(partnershipId: string, userId: string, photo: PickedPhoto): Promise<string> {
  // Önizleme örnek kimlikleri UUID değildir; gerçek yol doğrulaması (newPhotoPath) üretimde aynen çalışır.
  const path = isPreview ? `${partnershipId}/${userId}/preview.jpg` : newPhotoPath(partnershipId, userId);
  const body = isPreview ? new ArrayBuffer(1) : await (await fetch(photo.uri)).arrayBuffer();
  const { error } = await supabase.storage.from('photos').upload(path, body, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

// Kısa ömürlü imzalı adres: bağlantı sızsa bile 1 dakika sonra işe yaramaz. Süresi dolan fotoğraf için hata döner.
export function usePhotoUrl(path: string | null, enabled = true) {
  return useQuery({
    queryKey: ['photo-url', path],
    enabled: !!path && enabled,
    staleTime: 45_000,
    gcTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('photos').createSignedUrl(path!, 60);
      if (error || !data?.signedUrl) throw error ?? new Error('Fotoğraf açılamadı');
      return data.signedUrl;
    },
  });
}
