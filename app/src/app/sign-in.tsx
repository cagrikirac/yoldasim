import { useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { authMessage } from '../lib/auth';
import { friendlyError } from '../lib/errors';
import { oauthProviders, signInWithProvider, type Provider } from '../lib/oauth';
import { supabase } from '../lib/supabase';
import { radius, space, Theme, useTheme } from '../theme';

type Mode = 'signin' | 'signup' | 'verify';

export default function SignIn() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    const mail = email.trim();
    if (!mail.includes('@')) return setError('Geçerli bir e-posta gir.');
    if (mode !== 'verify' && password.length < 8) return setError('Şifre en az 8 karakter olmalı.');
    setBusy(true);
    try {
      if (mode === 'signin') {
        const { error: e } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (e) setError(authMessage(e));
      } else if (mode === 'signup') {
        const { data, error: e } = await supabase.auth.signUp({ email: mail, password });
        if (e) setError(authMessage(e));
        else if (!data.session) setMode('verify'); // e-posta onayı açık: kod bekle
      } else {
        const { error: e } = await supabase.auth.verifyOtp({ email: mail, token: code.trim(), type: 'signup' });
        if (e) setError(authMessage(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const social = async (provider: Provider) => {
    setError('');
    setBusy(true);
    try {
      await signInWithProvider(provider); // false: kullanıcı vazgeçti
    } catch (e) {
      setError(friendlyError(e, 'Giriş yapılamadı. Tekrar dene.'));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError('');
    const { error: e } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
    setError(e ? authMessage(e) : 'Yeni onay e-postası gönderildi.');
  };

  const title = mode === 'signin' ? 'Tekrar hoş geldin' : mode === 'signup' ? 'Yola çıkalım' : 'E-postanı onayla';
  const sub =
    mode === 'signin'
      ? 'Hedeflerine devam etmek için giriş yap.'
      : mode === 'signup'
        ? 'Hesap oluştur, hedefin için partner bul.'
        : `${email.trim()} adresine bir onay e-postası gönderdik. Mailindeki bağlantıya dokun ya da kodu buraya gir.`;

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.logo}>
            <Ionicons name="flame" size={34} color={t.onPrimary} />
          </View>
          <Text style={s.brand}>Yoldaşım</Text>
          <Text style={s.title}>{title}</Text>
          <Text style={s.sub}>{sub}</Text>

          {mode !== 'verify' ? (
            <View style={s.form}>
              <TextInput
                style={s.input}
                value={email}
                onChangeText={setEmail}
                placeholder="E-posta"
                placeholderTextColor={t.textMuted}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="emailAddress"
              />
              <TextInput
                style={s.input}
                value={password}
                onChangeText={setPassword}
                placeholder="Şifre (en az 8 karakter)"
                placeholderTextColor={t.textMuted}
                secureTextEntry
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                textContentType={mode === 'signin' ? 'password' : 'newPassword'}
                onSubmitEditing={submit}
              />
            </View>
          ) : (
            <View style={s.form}>
              <TextInput
                style={[s.input, s.code]}
                value={code}
                onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 8))}
                placeholder="Onay kodu"
                placeholderTextColor={t.textMuted}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                onSubmitEditing={submit}
              />
            </View>
          )}

          {!!error && <Text style={[s.message, error.startsWith('Yeni') && { color: t.success }]}>{error}</Text>}

          <Pressable style={s.button} onPress={submit} disabled={busy}>
            {busy ? (
              <ActivityIndicator color={t.onPrimary} />
            ) : (
              <Text style={s.buttonText}>{mode === 'signin' ? 'Giriş yap' : mode === 'signup' ? 'Hesap oluştur' : 'Onayla'}</Text>
            )}
          </Pressable>

          {mode !== 'verify' && oauthProviders.length > 0 && (
            <View style={{ gap: 10, marginTop: 4 }}>
              <Text style={[s.linkText, { textAlign: 'center' }]}>ya da</Text>
              {oauthProviders.map((p) => (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  accessibilityLabel={p === 'google' ? 'Google ile devam et' : 'Apple ile devam et'}
                  disabled={busy}
                  onPress={() => social(p)}
                  style={[s.social, { borderColor: t.border, backgroundColor: t.surface }]}
                >
                  <Ionicons name={p === 'google' ? 'logo-google' : 'logo-apple'} size={20} color={t.text} />
                  <Text style={{ color: t.text, fontWeight: '600', fontSize: 15 }}>{p === 'google' ? 'Google ile devam et' : 'Apple ile devam et'}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {mode === 'verify' ? (
            <Pressable onPress={resend} style={s.link}>
              <Text style={s.linkText}>Kod gelmedi mi? Tekrar gönder</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => {
                setError('');
                setMode(mode === 'signin' ? 'signup' : 'signin');
              }}
              style={s.link}
            >
              <Text style={s.linkText}>{mode === 'signin' ? 'Hesabın yok mu? Kayıt ol' : 'Zaten hesabın var mı? Giriş yap'}</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    content: { flexGrow: 1, justifyContent: 'center', padding: space.xl, gap: space.md },
    logo: { width: 64, height: 64, borderRadius: 20, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center' },
    brand: { color: t.primary, fontSize: 15, fontWeight: '700', marginTop: space.sm },
    title: { color: t.text, fontSize: 28, fontWeight: '800' },
    sub: { color: t.textSecondary, fontSize: 15, lineHeight: 22 },
    form: { gap: space.md, marginTop: space.sm },
    input: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, borderRadius: radius.md, paddingHorizontal: space.lg, height: 52, color: t.text, fontSize: 16 },
    code: { textAlign: 'center', letterSpacing: 6, fontSize: 22, fontWeight: '700' },
    message: { color: t.danger, fontSize: 14 },
    button: { backgroundColor: t.primary, borderRadius: radius.md, height: 52, alignItems: 'center', justifyContent: 'center', marginTop: space.sm },
    buttonText: { color: t.onPrimary, fontWeight: '700', fontSize: 16 },
    social: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 50, borderRadius: radius.md, borderWidth: 1 },
    link: { alignItems: 'center', paddingVertical: space.md },
    linkText: { color: t.textSecondary, fontSize: 14 },
  });
