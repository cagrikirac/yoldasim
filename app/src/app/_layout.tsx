import { Component, ReactNode, useEffect } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Button } from '../components/ui';
import { AuthProvider, useAuth } from '../lib/auth';
import { logError } from '../lib/platform';
import { refreshPushToken, subscribeToTaps } from '../lib/push';
import { useIsDark, useTheme } from '../theme';

// Önizleme modunda veri değişmez sayılır (ağ yok); gerçekte kısa süre taze kalır.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: process.env.EXPO_PUBLIC_PREVIEW ? Infinity : 15_000,
      retry: (count, error) => count < 2 && !['42501', 'PGRST301', 'P0001'].includes((error as { code?: string })?.code ?? ''),
    },
  },
});

// Beklenmeyen bir çökme tüm uygulamayı beyaz ekranda bırakmasın.
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { logError(error, { where: 'ErrorBoundary' }); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', textAlign: 'center' }}>Bir şeyler ters gitti</Text>
        <Text style={{ textAlign: 'center', opacity: 0.7 }}>Uygulamayı yeniden başlatmayı dene. Sorun devam ederse bize haber ver.</Text>
        <Button label="Tekrar dene" onPress={() => this.setState({ failed: false })} />
      </View>
    );
  }
}

export default function RootLayout() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Gate />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

// Oturum ve profil durumuna göre hangi ekranların açılabileceğini belirler.
function Gate() {
  const t = useTheme();
  const dark = useIsDark();
  const { session, profile, loading } = useAuth();
  const ready = !!session && !!profile;

  // Bildirime dokununca ilgili ekrana git; izin zaten verilmişse cihaz jetonunu tazele.
  useEffect(() => {
    if (!ready) return;
    refreshPushToken();
    let off = () => {};
    subscribeToTaps((path) => router.push(path as never)).then((fn) => { off = fn; });
    return () => off();
  }, [ready]);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={t.primary} />
      </View>
    );
  }

  const header = { headerStyle: { backgroundColor: t.bg }, headerTintColor: t.text, headerShadowVisible: false, headerBackTitle: 'Geri' };
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ ...header, contentStyle: { backgroundColor: t.bg } }}>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={!!session && !profile}>
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={ready}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="chat/[id]" options={{ title: 'Sohbet' }} />
          <Stack.Screen name="partnership/[id]" options={{ title: 'Ortaklık' }} />
          <Stack.Screen name="goal/[id]" options={{ title: 'Hedef' }} />
          <Stack.Screen name="add-goal" options={{ title: 'Yeni hedef', presentation: 'modal' }} />
          <Stack.Screen name="settings/edit-profile" options={{ title: 'Profili düzenle' }} />
          <Stack.Screen name="settings/notifications" options={{ title: 'Bildirimler' }} />
          <Stack.Screen name="settings/blocked" options={{ title: 'Engellenenler' }} />
          <Stack.Screen name="settings/delete-account" options={{ title: 'Hesabı sil' }} />
          <Stack.Screen name="settings/legal/[doc]" options={{ title: 'Yasal' }} />
          <Stack.Screen name="admin/index" options={{ title: 'Moderasyon' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
