import { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { usePhotoPicker } from '../../components/PhotoGate';
import { PhotoView } from '../../components/PhotoView';
import { ReportSheet } from '../../components/ReportSheet';
import { Button, ErrorState, Sheet, SheetItem, Skeleton, Snackbar } from '../../components/ui';
import { ChatMessage, useBlockUser, useMessages, usePartnerships, useSendMessage, useSendPhotoMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { friendlyError } from '../../lib/errors';
import { confirmAction, haptic } from '../../lib/platform';
import { radius, space, Theme, useTheme } from '../../theme';

const QUICK = ['Başladım', 'Bitirdim', 'Bugün zor', 'Yarın devam', 'Aferin'];

export default function Chat() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const { id } = useLocalSearchParams<{ id: string }>();
  const uid = useAuth().session?.user.id;
  const list = usePartnerships({ includeEnded: true });
  const messages = useMessages(id);
  const send = useSendMessage(id);
  const sendPhoto = useSendPhotoMessage(id);
  const picker = usePhotoPicker();
  const block = useBlockUser();
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<ChatMessage | null>(null);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const hideToast = useCallback(() => setToast(null), []);

  const p = list.data?.find((x) => x.id === id);
  const active = p?.status === 'active';
  const partnerName = p?.partnerName ?? 'Sohbet';

  const submit = (body = text) => {
    const clean = body.trim();
    if (!clean || !active) return;
    haptic.tap();
    setText('');
    send.mutate(clean, { onError: () => setText(clean) });
  };

  const attach = async () => {
    const photo = await picker.pick();
    if (photo) sendPhoto.mutate({ photo }, { onSuccess: () => haptic.success() });
  };

  const blockPartner = async () => {
    setPicked(null);
    if (!p?.partnerId) return;
    const ok = await confirmAction({ title: `${partnerName} engellensin mi?`, message: 'Ortaklık biter ve bu sohbet ikinize de kapanır.', confirmLabel: 'Engelle', destructive: true });
    if (ok) block.mutate(p.partnerId, { onSuccess: () => router.replace('/(tabs)/messages'), onError: (e) => setToast(friendlyError(e)) });
  };

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen
        options={{
          title: partnerName,
          headerRight: () => p ? (
            <Pressable accessibilityLabel="Ortaklık detayı" hitSlop={10} onPress={() => router.push(`/partnership/${p.id}`)}>
              <Ionicons name="flame-outline" size={22} color={t.primary} />
            </Pressable>
          ) : null,
        }}
      />

      {messages.isLoading ? (
        <View style={{ padding: space.lg, gap: space.md }}><Skeleton height={44} width="60%" r={16} /><Skeleton height={44} width="45%" r={16} style={{ alignSelf: 'flex-end' }} /><Skeleton height={44} width="55%" r={16} /></View>
      ) : messages.isError ? (
        <ErrorState message={friendlyError(messages.error, 'Mesajlar yüklenemedi.')} onRetry={() => messages.refetch()} />
      ) : (
        <FlatList
          ref={listRef}
          data={messages.data ?? []}
          keyExtractor={(m) => m.id}
          contentContainerStyle={s.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={<Text style={s.empty}>Sohbeti sen başlat. Bugünkü planınızı konuşun!</Text>}
          renderItem={({ item }) => {
            const mine = item.sender_id === uid;
            return (
              <Pressable
                onLongPress={() => { if (!mine) { haptic.tap(); setPicked(item); } }}
                delayLongPress={350}
                accessibilityHint={mine ? undefined : 'Şikayet etmek için uzun bas'}
                style={[s.bubble, mine ? s.mine : s.theirs, item.photo_path ? { width: '78%' } : null]}
              >
                {!!item.photo_path && (
                  <PhotoView path={item.photo_path} createdAt={item.created_at} mine={mine} compact onReport={mine ? undefined : () => setReporting(item)} />
                )}
                {!!item.body && <Text style={[mine ? s.mineText : s.theirsText, item.photo_path ? { marginTop: 8 } : null]}>{item.body}</Text>}
              </Pressable>
            );
          }}
        />
      )}

      {active ? (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.quick} keyboardShouldPersistTaps="always">
            {QUICK.map((q) => (
              <Pressable key={q} onPress={() => submit(q)} style={s.quickChip} accessibilityRole="button" accessibilityLabel={`Hızlı yanıt: ${q}`}>
                <Text style={s.quickText}>{q}</Text>
              </Pressable>
            ))}
          </ScrollView>
          {send.isError && <Text style={s.error}>{friendlyError(send.error, 'Mesaj gönderilemedi. Tekrar dene.')}</Text>}
          {sendPhoto.isError && <Text style={s.error}>{friendlyError(sendPhoto.error, 'Fotoğraf gönderilemedi. Tekrar dene.')}</Text>}
          {!!picker.error && <Text style={s.error}>{picker.error}</Text>}
          {sendPhoto.isPending && <Text style={[s.error, { color: t.textSecondary }]}>Fotoğraf gönderiliyor…</Text>}
          <View style={s.composer}>
            <Pressable onPress={attach} disabled={sendPhoto.isPending} style={s.attach} accessibilityRole="button" accessibilityLabel="Fotoğraf gönder">
              <Ionicons name="image-outline" size={22} color={t.primary} />
            </Pressable>
            <TextInput
              style={s.input}
              accessibilityLabel="Mesaj yaz"
              value={text}
              onChangeText={setText}
              placeholder="Mesaj yaz"
              placeholderTextColor={t.textMuted}
              onSubmitEditing={() => submit()}
              returnKeyType="send"
              maxLength={2000}
            />
            <Pressable onPress={() => submit()} style={[s.send, !text.trim() && { opacity: 0.5 }]} accessibilityRole="button" accessibilityLabel="Gönder">
              <Ionicons name="arrow-up" size={20} color={t.onPrimary} />
            </Pressable>
          </View>
        </View>
      ) : p ? (
        <View style={s.ended}>
          <Text style={s.endedText}>Bu ortaklık sona erdi. Geçmiş mesajlar saklanıyor, yeni mesaj gönderilemez.</Text>
          <Button label="Partner bul" small variant="secondary" onPress={() => router.replace('/(tabs)/discover')} />
        </View>
      ) : null}

      {picker.element}
      <Sheet visible={!!picked} onClose={() => setPicked(null)} title="Mesaj">
        <SheetItem icon="flag-outline" label="Mesajı şikayet et" onPress={() => { setReporting(picked); setPicked(null); }} />
        <SheetItem icon="ban-outline" label={`${partnerName} kişisini engelle`} destructive onPress={blockPartner} />
      </Sheet>

      {reporting && p?.partnerId && (
        <ReportSheet
          visible
          reportedId={p.partnerId}
          messageId={reporting.id}
          partnershipId={p.id}
          onClose={() => setReporting(null)}
          onDone={() => { setReporting(null); setToast('Şikayetin alındı. İstersen kişiyi engelleyebilirsin.'); }}
        />
      )}
      <Snackbar message={toast} onHide={hideToast} />
    </KeyboardAvoidingView>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    list: { padding: space.lg, gap: space.sm, flexGrow: 1 },
    empty: { color: t.textSecondary, textAlign: 'center', marginTop: 40 },
    bubble: { maxWidth: '80%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg },
    mine: { alignSelf: 'flex-end', backgroundColor: t.primary },
    theirs: { alignSelf: 'flex-start', backgroundColor: t.surface, borderWidth: 1, borderColor: t.border },
    mineText: { color: t.onPrimary, fontSize: 15, lineHeight: 21 },
    theirsText: { color: t.text, fontSize: 15, lineHeight: 21 },
    quick: { gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm },
    quickChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: t.primarySoft },
    quickText: { color: t.primary, fontSize: 14, fontWeight: '600' },
    error: { color: t.danger, fontSize: 13, textAlign: 'center', paddingBottom: space.sm },
    composer: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderTopWidth: 1, borderTopColor: t.border, backgroundColor: t.surface },
    input: { flex: 1, backgroundColor: t.bg, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 10, color: t.text, borderWidth: 1, borderColor: t.border },
    attach: { width: 42, height: 42, borderRadius: 21, backgroundColor: t.primarySoft, alignItems: 'center', justifyContent: 'center' },
    send: { width: 42, height: 42, borderRadius: 21, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center' },
    ended: { padding: space.lg, gap: space.sm, alignItems: 'center', backgroundColor: t.surfaceAlt },
    endedText: { color: t.textSecondary, textAlign: 'center', lineHeight: 20 },
  });
