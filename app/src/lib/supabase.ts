import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;

// Önizleme modu (yalnızca geliştirme): gerçek sunucu yerine bellek içi örnek veriyle çalışır.
// EXPO_PUBLIC_PREVIEW ayarlı değilse bu dal hiç çalışmaz.
const preview = process.env.EXPO_PUBLIC_PREVIEW;

function create(): SupabaseClient {
  if (preview) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('../dev/fakeSupabase').createFakeSupabase(preview) as unknown as SupabaseClient;
  }
  if (!url || !key || !url.startsWith('https://')) {
    throw new Error('Supabase ayarı eksik: app/.env.local içinde EXPO_PUBLIC_SUPABASE_URL ve EXPO_PUBLIC_SUPABASE_KEY tanımlı olmalı.');
  }
  return createClient(url, key, {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
}

export const supabase = create();
export const isPreview = !!preview;
