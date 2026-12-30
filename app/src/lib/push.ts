// Anlık bildirim kaydı. Expo Go ve web'de uzak bildirim desteklenmediği için orada sessizce devre dışıdır;
// gerçek cihaz testi için "development build" gerekir (bkz. docs/KURULUM.md).
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { logError } from './platform';
import { supabase } from './supabase';

const TOKEN_KEY = 'push-token';

export const pushSupported = () => Platform.OS !== 'web' && Constants.appOwnership !== 'expo';

export type PushStatus = 'unsupported' | 'granted' | 'denied' | 'undetermined';

export async function pushStatus(): Promise<PushStatus> {
  if (!pushSupported()) return 'unsupported';
  try {
    const N = await import('expo-notifications');
    return (await N.getPermissionsAsync()).status as PushStatus;
  } catch (e) {
    logError(e, { where: 'pushStatus' });
    return 'unsupported';
  }
}

// izin iste (kullanıcı bağlamında çağrılmalı), token al ve sunucuya kaydet
export async function enablePush(): Promise<PushStatus> {
  if (!pushSupported()) return 'unsupported';
  try {
    const N = await import('expo-notifications');
    let { status } = await N.getPermissionsAsync();
    if (status !== 'granted') status = (await N.requestPermissionsAsync()).status;
    if (status !== 'granted') return status as PushStatus;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return 'unsupported'; // EAS projesi bağlanmadan token alınamaz
    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync('default', { name: 'Genel', importance: N.AndroidImportance.DEFAULT });
    }
    const { data: token } = await N.getExpoPushTokenAsync({ projectId });
    const { error } = await supabase.rpc('register_push_token', { p_token: token, p_platform: Platform.OS });
    if (error) throw error;
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return 'granted';
  } catch (e) {
    logError(e, { where: 'enablePush' });
    return 'unsupported';
  }
}

// izin zaten verilmişse açılışta sessizce tokeni tazele
export async function refreshPushToken() {
  if ((await pushStatus()) === 'granted') await enablePush();
}

// Çıkış yaparken token bu hesaptan silinir (cihaz başka hesapla kullanılırsa eski hesaba bildirim gitmesin).
export async function removePushToken() {
  try {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return;
    await supabase.rpc('remove_push_token', { p_token: token });
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch (e) {
    logError(e, { where: 'removePushToken' });
  }
}

// Bildirime dokununca ilgili ekrana gider.
export async function subscribeToTaps(open: (path: string) => void): Promise<() => void> {
  if (!pushSupported()) return () => {};
  const N = await import('expo-notifications');
  N.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
  const sub = N.addNotificationResponseReceivedListener((res) => {
    const data = res.notification.request.content.data as { kind?: string; partnership_id?: string } | undefined;
    if (data?.kind === 'request') open('/(tabs)/messages');
    else if (data?.kind === 'message' && data.partnership_id) open(`/chat/${data.partnership_id}`);
    else if (data?.partnership_id) open(`/partnership/${data.partnership_id}`);
    else open('/(tabs)');
  });
  return () => sub.remove();
}
