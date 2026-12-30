// Google / Apple ile giriş: Supabase OAuth + tarayıcı oturumu (Expo Go dahil çalışır, yerel modül gerektirmez).
// Sağlayıcıları açmak için hem Supabase panelinde hem EXPO_PUBLIC_OAUTH_PROVIDERS ortam değişkeninde
// tanımlamak gerekir (bkz. docs/KURULUM.md). Tanımlı değilse düğmeler hiç gösterilmez.
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

export type Provider = 'google' | 'apple';

export const oauthProviders: Provider[] = (process.env.EXPO_PUBLIC_OAUTH_PROVIDERS ?? '')
  .split(',')
  .map((p: string) => p.trim())
  .filter((p: string): p is Provider => p === 'google' || p === 'apple');

// true: giriş tamamlandı, false: kullanıcı vazgeçti
export async function signInWithProvider(provider: Provider): Promise<boolean> {
  const redirectTo = Linking.createURL('auth-callback');
  const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
  if (error) throw error;
  if (!data?.url) throw new Error('Giriş bağlantısı alınamadı');

  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') return false;

  const raw = res.url.includes('#') ? res.url.split('#')[1] : (res.url.split('?')[1] ?? '');
  const params = new URLSearchParams(raw);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (access_token && refresh_token) {
    const { error: e } = await supabase.auth.setSession({ access_token, refresh_token });
    if (e) throw e;
    return true;
  }
  const code = params.get('code');
  if (code) {
    const { error: e } = await supabase.auth.exchangeCodeForSession(code);
    if (e) throw e;
    return true;
  }
  return false;
}
