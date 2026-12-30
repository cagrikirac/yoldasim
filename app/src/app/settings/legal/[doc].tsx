// Yasal metinler için uygulama içi erişim noktası. Hukuki metnin kendisi burada YAZILMAZ:
// yayınlanınca ilgili adres ortam değişkenine (EXPO_PUBLIC_*_URL) yazılır ve bu ekran o adresi açar.
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Button, Card, SectionTitle } from '../../../components/ui';
import { space, useTheme } from '../../../theme';

const DOCS: Record<string, { title: string; url?: string }> = {
  privacy: { title: 'Gizlilik politikası', url: process.env.EXPO_PUBLIC_PRIVACY_URL },
  kvkk: { title: 'KVKK aydınlatma metni', url: process.env.EXPO_PUBLIC_KVKK_URL },
  terms: { title: 'Kullanım şartları', url: process.env.EXPO_PUBLIC_TERMS_URL },
};

// Bilgilendirme amaçlı veri özeti: uygulamanın hangi verileri neden işlediği (hukuki metin değildir).
const DATA_SUMMARY: { what: string; why: string }[] = [
  { what: 'E-posta ve şifre (ya da Google/Apple hesap kimliği)', why: 'Hesap oluşturma ve giriş' },
  { what: 'Kullanıcı adı ve kısa tanıtım', why: 'Diğer kullanıcılara görünen profilin' },
  { what: 'Hedeflerin, seviyen ve müsait saatlerin', why: 'Uygun partnerleri bulma ve eşleştirme' },
  { what: 'Partner istekleri ve ortaklıkların', why: 'Eşleşme ve ortak seri takibi' },
  { what: 'Check-in kayıtları ve notların', why: 'Seri hesaplama, yoldaşınla paylaşım' },
  { what: 'Mesajların', why: 'Yoldaşınla sohbet' },
  { what: 'Bildirim adresi (cihaz jetonu) ve tercihlerin', why: 'Hatırlatma ve bildirim gönderme' },
  { what: 'Engelleme ve şikayet kayıtları', why: 'Güvenlik ve moderasyon' },
];

export default function LegalDoc() {
  const t = useTheme();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const d = DOCS[doc ?? ''] ?? { title: 'Belge' };

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ padding: space.lg, gap: space.md }}>
      <Text accessibilityRole="header" style={{ color: t.text, fontSize: 22, fontWeight: '800' }}>{d.title}</Text>
      {d.url ? (
        <Button label="Metni aç" icon="open-outline" onPress={() => WebBrowser.openBrowserAsync(d.url!)} />
      ) : (
        <Card>
          <Text style={{ color: t.textSecondary, lineHeight: 22 }}>
            Bu metin yayınlanınca burada görünecek. Uygulamanın kullandığı veriler aşağıda özetlenmiştir.
          </Text>
        </Card>
      )}

      <SectionTitle title="Hangi verileri işliyoruz?" />
      <Card>
        {DATA_SUMMARY.map((r) => (
          <View key={r.what} style={{ gap: 2, paddingVertical: 4 }}>
            <Text style={{ color: t.text, fontSize: 15, fontWeight: '600' }}>{r.what}</Text>
            <Text style={{ color: t.textSecondary, fontSize: 13 }}>{r.why}</Text>
          </View>
        ))}
      </Card>
      <Text style={{ color: t.textMuted, fontSize: 13, lineHeight: 19 }}>
        Hesabını istediğin zaman Profil › Hesabı sil bölümünden silebilirsin. Silinen ve saklanan veriler o ekranda açıkça listelenir.
      </Text>
    </ScrollView>
  );
}
