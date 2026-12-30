// Moderasyon paneli. Yetki sunucuda denetlenir (is_admin + fonksiyon içi kontrol); bu ekran sadece bir arayüzdür.
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { PhotoView } from '../../components/PhotoView';
import { Button, Card, EmptyState, ErrorState, Pill, Segmented, Skeleton } from '../../components/ui';
import { AdminReport, ReportStatus, useAdminReports, useIsAdmin, useResolveReport, useSuspendUser } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { confirmAction } from '../../lib/platform';
import { space, useTheme } from '../../theme';

const CATEGORY: Record<string, string> = {
  harassment: 'Taciz', spam: 'Spam', inappropriate: 'Uygunsuz içerik', fraud: 'Dolandırıcılık / kötüye kullanım', other: 'Diğer',
};
const STATUS_TABS: { id: ReportStatus; label: string }[] = [
  { id: 'pending', label: 'Bekleyen' },
  { id: 'reviewing', label: 'İnceleniyor' },
  { id: 'resolved', label: 'Çözüldü' },
  { id: 'rejected', label: 'Reddedildi' },
];

export default function Admin() {
  const t = useTheme();
  const isAdmin = useIsAdmin();
  const [status, setStatus] = useState<ReportStatus>('pending');
  const reports = useAdminReports(status);
  const resolve = useResolveReport();
  const suspend = useSuspendUser();

  if (isAdmin.isLoading) return <View style={{ padding: space.lg }}><Skeleton height={80} r={16} /></View>;
  if (!isAdmin.data) return <EmptyState icon="lock-closed-outline" title="Bu alana erişimin yok" body="Moderasyon paneli yalnızca yetkili hesaplara açıktır." />;

  const toggleSuspend = async (r: AdminReport) => {
    if (!r.reported_id) return;
    const next = !r.reported_suspended;
    const ok = await confirmAction({
      title: next ? `${r.reported_username} kısıtlansın mı?` : 'Kısıtlama kaldırılsın mı?',
      message: next ? 'Kullanıcı keşiften kalkar, istek/mesaj gönderemez ve aktif ortaklıkları sona erer.' : undefined,
      confirmLabel: next ? 'Kısıtla' : 'Kaldır',
      destructive: next,
    });
    if (ok) suspend.mutate({ userId: r.reported_id, suspended: next });
  };

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ padding: space.lg, gap: space.md }}>
      <Segmented options={STATUS_TABS} value={status} onChange={setStatus} />
      {reports.isLoading && <Skeleton height={120} r={16} />}
      {reports.isError && <ErrorState message={friendlyError(reports.error)} onRetry={() => reports.refetch()} />}
      {!reports.isLoading && !reports.isError && (reports.data ?? []).length === 0 && (
        <EmptyState icon="checkmark-done-outline" title="Bu listede şikayet yok" />
      )}
      {(reports.data ?? []).map((r) => (
        <Card key={r.id}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Pill label={CATEGORY[r.category] ?? r.category} icon="flag-outline" tone="primary" />
            {r.reported_suspended && <Pill label="Kısıtlı" icon="ban-outline" />}
          </View>
          <Text style={{ color: t.text, fontSize: 15 }}>
            <Text style={{ fontWeight: '700' }}>{r.reporter_username ?? 'silinmiş hesap'}</Text> şikayet etti:{' '}
            <Text style={{ fontWeight: '700' }}>{r.reported_username ?? 'silinmiş hesap'}</Text>
          </Text>
          {!!r.description && <Text style={{ color: t.textSecondary, lineHeight: 20 }}>{r.description}</Text>}
          {!!r.message_body && <View style={{ backgroundColor: t.surfaceAlt, borderRadius: 10, padding: 10 }}><Text style={{ color: t.textMuted, fontSize: 12 }}>Şikayet edilen mesaj</Text><Text style={{ color: t.text }}>{r.message_body}</Text></View>}
          {!!r.goal_title && <View style={{ backgroundColor: t.surfaceAlt, borderRadius: 10, padding: 10 }}><Text style={{ color: t.textMuted, fontSize: 12 }}>Şikayet edilen hedef</Text><Text style={{ color: t.text }}>{r.goal_title}</Text></View>}
          {!!r.photo_path && <PhotoView path={r.photo_path} createdAt={r.created_at} ignoreExpiry />}
          {!!r.admin_note && <Text style={{ color: t.textSecondary, fontSize: 13 }}>Not: {r.admin_note}</Text>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {r.status === 'pending' && <Button label="İncele" variant="secondary" small onPress={() => resolve.mutate({ id: r.id, status: 'reviewing' })} />}
            {(r.status === 'pending' || r.status === 'reviewing') && (
              <>
                <Button label="Çözüldü" small onPress={() => resolve.mutate({ id: r.id, status: 'resolved' })} />
                <Button label="Reddet" variant="secondary" small onPress={() => resolve.mutate({ id: r.id, status: 'rejected' })} />
              </>
            )}
            {r.reported_id && <Button label={r.reported_suspended ? 'Kısıtı kaldır' : 'Kullanıcıyı kısıtla'} variant="danger" small onPress={() => toggleSuspend(r)} />}
          </View>
        </Card>
      ))}
      {(resolve.isError || suspend.isError) && <Text style={{ color: t.danger }}>{friendlyError(resolve.error ?? suspend.error)}</Text>}
    </ScrollView>
  );
}
