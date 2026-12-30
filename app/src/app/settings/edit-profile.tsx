import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';
import { router } from 'expo-router';
import { Button, Field } from '../../components/ui';
import { useUpdateProfile } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { friendlyError } from '../../lib/errors';
import { haptic } from '../../lib/platform';
import { space, useTheme } from '../../theme';

const USERNAME_RE = /^[a-z0-9_]{3,24}$/;

export default function EditProfile() {
  const t = useTheme();
  const { profile } = useAuth();
  const update = useUpdateProfile();
  const [username, setUsername] = useState(profile?.username ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [error, setError] = useState('');

  const save = () => {
    const name = username.trim().toLowerCase();
    if (!USERNAME_RE.test(name)) return setError('Kullanıcı adı 3-24 karakter olmalı; küçük harf, rakam ve _ kullanabilirsin.');
    setError('');
    update.mutate(
      { username: name, bio: bio.trim() },
      {
        onSuccess: () => { haptic.success(); router.back(); },
        onError: (e: unknown) => setError((e as { code?: string })?.code === '23505' ? 'Bu kullanıcı adı alınmış, başka bir tane dene.' : friendlyError(e, 'Profil kaydedilemedi. Tekrar dene.')),
      },
    );
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg }} keyboardShouldPersistTaps="handled">
        <Field label="Kullanıcı adı" value={username} onChangeText={(v) => setUsername(v.toLowerCase())} autoCapitalize="none" autoCorrect={false} maxLength={24} />
        <Field label="Kısa tanıtım" value={bio} onChangeText={setBio} multiline maxLength={280} placeholder="Ne çalışıyorsun, neyi hedefliyorsun?" style={{ minHeight: 100, paddingTop: space.md, textAlignVertical: 'top' }} />
        {!!error && <Text style={{ color: t.danger, fontSize: 14 }}>{error}</Text>}
        <Button label="Kaydet" onPress={save} loading={update.isPending} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
