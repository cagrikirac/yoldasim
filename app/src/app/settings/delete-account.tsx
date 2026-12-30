import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Field, SectionTitle } from '../../components/ui';
import { useDeleteAccount } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { AppError, friendlyError } from '../../lib/errors';
import { oauthProviders, signInWithProvider, type Provider } from '../../lib/oauth';
import { confirmAction } from '../../lib/platform';
import { supabase } from '../../lib/supabase';
import { space, useTheme } from '../../theme';

const DELETED = [
  'Profilin, kullanıcı adın ve tanıtımın',
  'Tüm hedeflerin ve müsaitlik bilgilerin',
  'Gönderdiğin mesajlar ve check-in notların',
  'Bekleyen istekler, engellerin ve bildirim tercihlerin',
  'Bildirim cihaz kayıtların ve giriş bilgilerin',
];
const KEPT = [
  'Yoldaşının görebildiği ortaklık özeti (seri sayıları); senin adın bu kayıttan kaldırılır',
  'Yoldaşının kendi gönderdiği mesajlar',
  'Şikayet kayıtları: güvenlik ve moderasyon için, kişisel bağlantısı kaldırılarak saklanır',
];

export default function DeleteAccount() {
  const t = useTheme();
  const { session } = useAuth();
  const del = useDeleteAccount();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const email = session?.user.email ?? '';
  const provider = (session?.user.app_metadata?.provider ?? 'email') as string;
  const social = provider !== 'email' && oauthProviders.includes(provider as Provider);

  const run = async () => {
    setError('');
    if (!social && password.length < 1) return setError('Devam etmek için şifreni gir.');
    const ok = await confirmAction({
      title: 'Hesabın kalıcı olarak silinsin mi?',
      message: 'Bu işlem geri alınamaz. Aktif ortaklıkların sona erer.',
      confirmLabel: 'Hesabımı sil',
      destructive: true,
    });
    if (!ok) return;
    del.mutate(
      {
        reauth: async () => {
          if (social) {
            if (!(await signInWithProvider(provider as Provider))) throw new AppError('Kimlik doğrulaması tamamlanmadı.');
            return;
          }
          const { error: e } = await supabase.auth.signInWithPassword({ email, password });
          if (e) throw new AppError('Şifre hatalı. Hesabı silmek için şifreni doğru girmelisin.');
        },
      },
      { onError: (e) => setError(friendlyError(e, 'Hesap silinemedi. Tekrar dene.')) },
    );
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: t.textSecondary, lineHeight: 22 }}>Hesabını silmeden önce neler olacağını burada görebilirsin.</Text>

        <SectionTitle title="Silinecekler" />
        <Card>
          {DELETED.map((x) => (
            <View key={x} style={{ flexDirection: 'row', gap: 10 }}>
              <Ionicons name="trash-outline" size={18} color={t.danger} style={{ marginTop: 2 }} />
              <Text style={{ flex: 1, color: t.text, lineHeight: 21 }}>{x}</Text>
            </View>
          ))}
        </Card>

        <SectionTitle title="Saklananlar" />
        <Card>
          {KEPT.map((x) => (
            <View key={x} style={{ flexDirection: 'row', gap: 10 }}>
              <Ionicons name="archive-outline" size={18} color={t.textSecondary} style={{ marginTop: 2 }} />
              <Text style={{ flex: 1, color: t.textSecondary, lineHeight: 21 }}>{x}</Text>
            </View>
          ))}
        </Card>

        <SectionTitle title="Kimliğini doğrula" />
        {social ? (
          <Text style={{ color: t.textSecondary, lineHeight: 21 }}>Güvenliğin için silmeden önce {provider === 'google' ? 'Google' : 'Apple'} ile yeniden giriş yapman istenecek.</Text>
        ) : (
          <Field label="Şifren" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" placeholder="Şifreni yaz" />
        )}
        {!!error && <Text style={{ color: t.danger, fontSize: 14 }}>{error}</Text>}
        <Button label="Hesabımı kalıcı olarak sil" variant="danger" icon="trash-outline" onPress={run} loading={del.isPending} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
