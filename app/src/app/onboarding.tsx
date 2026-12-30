import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GoalForm } from '../components/GoalForm';
import { Button, Field } from '../components/ui';
import { useAddGoal } from '../lib/api';
import { useAuth } from '../lib/auth';
import { friendlyError } from '../lib/errors';
import { haptic } from '../lib/platform';
import { supabase } from '../lib/supabase';
import { space, useTheme } from '../theme';

const USERNAME_RE = /^[a-z0-9_]{3,24}$/;

// İki adım: (1) kullanıcı adı, (2) ilk hedef. İkinci adım atlanabilir; kullanıcı en kısa yoldan uygulamaya girer.
export default function Onboarding() {
  const t = useTheme();
  const { session, refreshProfile, signOut } = useAuth();
  const addGoal = useAddGoal();
  const [step, setStep] = useState<1 | 2>(1);
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const saveProfile = async () => {
    setError('');
    const name = username.trim().toLowerCase();
    if (!USERNAME_RE.test(name)) return setError('Kullanıcı adı 3-24 karakter olmalı; küçük harf, rakam ve _ kullanabilirsin.');
    if (!session) return;
    setBusy(true);
    const { error: e } = await supabase.from('profiles').insert({ id: session.user.id, username: name });
    setBusy(false);
    if (e) return setError(e.code === '23505' ? 'Bu kullanıcı adı alınmış, başka bir tane dene.' : friendlyError(e, 'Profil kaydedilemedi. Tekrar dene.'));
    haptic.success();
    setStep(2);
  };

  // Profil kaydedildikten sonra Gate profili görünce onboarding'den çıkarır; bu yüzden sadece yenilemek yeter.
  const finish = async () => { await refreshProfile(); };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={s.progress}>
        {[1, 2].map((n) => <View key={n} style={[s.bar, { backgroundColor: n <= step ? t.primary : t.border }]} />)}
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {step === 1 ? (
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <Text style={[s.title, { color: t.text }]}>Seni tanıyalım</Text>
            <Text style={[s.sub, { color: t.textSecondary }]}>Yoldaşın seni bu isimle görecek. Sonradan değiştirebilirsin.</Text>
            <Field label="Kullanıcı adı" value={username} onChangeText={(v) => setUsername(v.toLowerCase())} placeholder="ornek_ad" autoCapitalize="none" autoCorrect={false} maxLength={24} error={error || undefined} onSubmitEditing={saveProfile} />
            <Button label="Devam et" onPress={saveProfile} loading={busy} />
            <Button label="Farklı bir hesapla giriş yap" variant="ghost" onPress={signOut} />
          </ScrollView>
        ) : (
          <>
            <View style={{ paddingHorizontal: space.xl, paddingTop: space.lg, gap: 6 }}>
              <Text style={[s.title, { color: t.text }]}>Bugün neyin üzerinde çalışıyorsun?</Text>
              <Text style={[s.sub, { color: t.textSecondary }]}>İlk hedefini ekle, seni bekleyen yoldaşlar görünsün.</Text>
            </View>
            <GoalForm
              submitLabel="Partner aramaya başla"
              busy={addGoal.isPending}
              error={addGoal.isError ? friendlyError(addGoal.error, 'Hedef kaydedilemedi. Tekrar dene.') : undefined}
              onSubmit={(v) => addGoal.mutate(v, { onSuccess: () => { haptic.success(); finish(); } })}
              secondary={{ label: 'Şimdilik geç', onPress: finish }}
            />
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  progress: { flexDirection: 'row', gap: 6, paddingHorizontal: space.xl, paddingTop: space.md },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  content: { flexGrow: 1, justifyContent: 'center', padding: space.xl, gap: space.lg },
  title: { fontSize: 28, fontWeight: '800', lineHeight: 34 },
  sub: { fontSize: 15, lineHeight: 22 },
});
