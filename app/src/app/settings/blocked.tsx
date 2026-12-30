import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Avatar, Button, Card, EmptyState, ErrorState, Skeleton, Snackbar } from '../../components/ui';
import { useBlocks, useUnblock } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { space, useTheme } from '../../theme';

export default function Blocked() {
  const t = useTheme();
  const blocks = useBlocks();
  const unblock = useUnblock();
  const [toast, setToast] = useState<string | null>(null);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
        <Text style={{ color: t.textSecondary, lineHeight: 21 }}>
          Engellediğin kişiler seni ve hedeflerini göremez, sana istek ya da mesaj gönderemez. Engeli kaldırırsan tekrar Keşfet&apos;te görünürsünüz.
        </Text>
        {blocks.isLoading && <Skeleton height={64} r={16} />}
        {blocks.isError && <ErrorState message={friendlyError(blocks.error)} onRetry={() => blocks.refetch()} />}
        {!blocks.isLoading && !blocks.isError && (blocks.data ?? []).length === 0 && (
          <Card><EmptyState icon="shield-checkmark-outline" title="Kimseyi engellemedin" body="Rahatsız edici biriyle karşılaşırsan Keşfet ya da sohbetten engelleyebilirsin." /></Card>
        )}
        {(blocks.data ?? []).map((b) => (
          <Card key={b.blocked_id} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Avatar name={b.username} color={t.textMuted} size={42} />
            <Text style={{ flex: 1, color: t.text, fontSize: 16, fontWeight: '600' }}>{b.username}</Text>
            <Button
              label="Engeli kaldır"
              variant="secondary"
              small
              loading={unblock.isPending && unblock.variables === b.blocked_id}
              onPress={() => unblock.mutate(b.blocked_id, { onSuccess: () => setToast(`${b.username} için engel kaldırıldı.`), onError: (e) => setToast(friendlyError(e)) })}
            />
          </Card>
        ))}
      </ScrollView>
      <Snackbar message={toast} onHide={() => setToast(null)} />
    </View>
  );
}
