import { Alert, Platform } from 'react-native';

// ---- Haptik geri bildirim (web'de sessizce atlanır) ----
async function run(fn: (h: typeof import('expo-haptics')) => Promise<void>) {
  if (Platform.OS === 'web') return;
  try {
    await fn(await import('expo-haptics'));
  } catch {
    /* titreşim desteklenmiyor: önemli değil */
  }
}
export const haptic = {
  tap: () => run((h) => h.impactAsync(h.ImpactFeedbackStyle.Light)),
  select: () => run((h) => h.selectionAsync()),
  success: () => run((h) => h.notificationAsync(h.NotificationFeedbackType.Success)),
  warning: () => run((h) => h.notificationAsync(h.NotificationFeedbackType.Warning)),
};

// ---- Onay penceresi (yerel Alert / web confirm) ----
export function confirmAction(opts: { title: string; message?: string; confirmLabel?: string; destructive?: boolean }): Promise<boolean> {
  const { title, message, confirmLabel = 'Onayla', destructive } = opts;
  if (Platform.OS === 'web') {
    return Promise.resolve(typeof window !== 'undefined' && window.confirm(message ? `${title}\n\n${message}` : title));
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Vazgeç', style: 'cancel', onPress: () => resolve(false) },
        { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

// ---- Hata kaydı: şimdilik konsol; crash raporlama (örn. Sentry) tek noktadan bağlanır ----
type Sink = (error: unknown, context?: Record<string, unknown>) => void;
let sink: Sink | null = null;
export const setErrorSink = (s: Sink | null) => {
  sink = s;
};
export function logError(error: unknown, context?: Record<string, unknown>) {
  if (typeof console !== 'undefined') console.warn('[hata]', error, context ?? '');
  try {
    sink?.(error, context);
  } catch {
    /* kayıt sistemi hata vermemeli */
  }
}
