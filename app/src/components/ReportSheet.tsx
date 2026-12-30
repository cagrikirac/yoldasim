import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ReportCategory, useReport } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { haptic } from '../lib/platform';
import { space, useTheme } from '../theme';
import { Button, Field, Sheet } from './ui';

const REASONS: { id: ReportCategory; label: string }[] = [
  { id: 'harassment', label: 'Taciz' },
  { id: 'spam', label: 'Spam' },
  { id: 'inappropriate', label: 'Uygunsuz içerik' },
  { id: 'fraud', label: 'Dolandırıcılık / kötüye kullanım' },
  { id: 'other', label: 'Diğer' },
];

// Şikayet formu. Bağlam (mesaj/hedef/ortaklık) verilirse sunucu, şikayet edenin o kaydı gerçekten görebildiğini doğrular.
export function ReportSheet({
  visible, onClose, onDone, reportedId, goalId, messageId, checkInId, partnershipId,
}: {
  visible: boolean;
  onClose: () => void;
  onDone: () => void;
  reportedId: string;
  goalId?: string;
  messageId?: string;
  checkInId?: string;
  partnershipId?: string;
}) {
  const t = useTheme();
  const report = useReport();
  const [category, setCategory] = useState<ReportCategory>('harassment');
  const [description, setDescription] = useState('');

  const send = () =>
    report.mutate(
      { reportedId, category, description, goalId, messageId, checkInId, partnershipId },
      {
        onSuccess: () => {
          haptic.success();
          setDescription('');
          onDone();
        },
      },
    );

  return (
    <Sheet visible={visible} onClose={onClose} title="Şikayet et">
      <Text style={{ color: t.textSecondary, fontSize: 14, marginBottom: space.xs }}>Şikayetin gizli tutulur ve ekibimiz tarafından incelenir.</Text>
      {REASONS.map((r) => {
        const on = r.id === category;
        return (
          <Pressable key={r.id} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => setCategory(r.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? t.primary : t.textMuted} />
            <Text style={{ color: t.text, fontSize: 16 }}>{r.label}</Text>
          </Pressable>
        );
      })}
      <Field value={description} onChangeText={setDescription} placeholder="Ek açıklama (isteğe bağlı)" maxLength={500} multiline style={{ minHeight: 72, textAlignVertical: 'top', paddingTop: 12 }} />
      {report.isError && <Text style={{ color: t.danger, fontSize: 14 }}>{friendlyError(report.error, 'Şikayet gönderilemedi. Tekrar dene.')}</Text>}
      <View style={{ marginTop: space.sm }}>
        <Button label="Şikayeti gönder" onPress={send} loading={report.isPending} />
      </View>
    </Sheet>
  );
}
