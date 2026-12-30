# Yoldaşım: kurulum ve yayın hazırlığı

Bu belge, kodun dışında **senin yapman gereken** kurulumları sırayla anlatır. Her adımın sonunda nasıl doğrulanacağı yazılıdır.

## 1. Veritabanı migration'ları (Supabase → SQL Editor)

Sırayla çalıştır, her biri hatasız bitmeli:

| Dosya | Ne yapar |
|---|---|
| `0001_init.sql`, `0002_cron.sql`, `0003_lock_functions.sql` | Zaten çalıştırıldı |
| `0004_integrity_and_streak.sql` | Hedef durumları, yinelenen kayıt kısıtları, engelleme kuralları, idempotent gün kapanışı |
| `0005_product_features.sql` | "Geç", müsaitlik, hedef yaşam döngüsü, ortaklığı bitirme, şikayet ve admin, bildirim kuyruğu, hesap silme |
| `0006_cron_notifications.sql` | Akşam hatırlatmaları (pg_cron açık olmalı) |
| `0007_photos.sql` | Fotoğraflı check-in ve sohbet: özel kova, medya kayıtları, yaş onayı, 48 saatlik süre, şikayet kanıtı |

Doğrulama: `npm test` yerel Postgres'te tüm migration'ları çalıştırır ve 100+ testle davranışı doğrular. Canlı veritabanında ilk kullanımda aşağıdaki "elle test" listesini uygula.

## 2. İlk admin hesabı

Moderasyon paneli yalnızca `admins` tablosundaki kullanıcılara açılır. Tabloya API üzerinden kimse yazamaz; SQL Editor'de kendi kullanıcı kimliğinle ekle:

```sql
insert into public.admins (user_id)
select id from public.profiles where username = 'KULLANICI_ADIN';
```

Profil › Moderasyon satırı görünürse tamamdır.

## 3. Bildirimler (Expo Push)

Uzak bildirimler **Expo Go'da ve web'de çalışmaz**; bir geliştirme derlemesi (development build) gerekir.

1. `npx eas-cli login`, sonra `npx eas-cli init` (EAS proje kimliğini `app.json` içine yazar; bildirim jetonu için gerekli).
2. Edge Function'ı yayınla (Supabase CLI gerekir):
   ```bash
   npx supabase login
   npx supabase link --project-ref PROJE_KODUN
   npx supabase secrets set PUSH_WEBHOOK_SECRET=UZUN_RASTGELE_BIR_DEGER
   npx supabase functions deploy send-push --no-verify-jwt
   ```
3. Supabase Dashboard › **Database › Webhooks** › yeni webhook: tablo `notification_outbox`, olay `INSERT`, tür *Supabase Edge Functions* › `send-push`, başlık `x-webhook-secret: AYNI_DEGER`.
4. iOS için Apple Developer hesabında push anahtarı (APNs) EAS'a yüklenir: `npx eas-cli credentials`.
5. Android için Firebase (FCM) ayarı EAS belgelerindeki adımlarla yapılır.

Doğrulama: iki cihazla bir istek gönder; alıcıya bildirim gelmeli. Kaçan bildirimler için ek olarak her dakika `send-push` çağıran bir zamanlanmış görev eklenebilir.

## 3b. Fotoğraflar (Storage) ve silme görevi

Migration `0007` `photos` adlı **özel** kovayı kendisi oluşturur (JPEG, en fazla 500 KB). Doğrulama: Dashboard › Storage › `photos` kovasında *Public bucket* kapalı olmalı.

Süresi dolan fotoğrafların **fiilen silinmesi** için Edge Function yayınla:

```bash
npx supabase secrets set PURGE_SECRET=UZUN_RASTGELE_BIR_DEGER
npx supabase functions deploy purge-media --no-verify-jwt
```

Sonra Dashboard › Integrations › **Cron** › yeni görev: *Supabase Edge Function* › `purge-media`, **saatte bir**, başlık `x-webhook-secret: AYNI_DEGER`.

> Erişim, 48 saat dolar dolmaz veritabanı kurallarıyla kapanır (imzalı adres üretilemez). Bu görev depodaki dosya kalıntısını temizler; çalışmazsa dosyalar erişilemez ama depoda durur ve depolama maliyeti artar. Görevin çalıştığını Cron geçmişinden ve Storage kovasının boyutundan izle.

## 4. Google ve Apple ile giriş

Kod hazır. Düğmeler yalnızca `EXPO_PUBLIC_OAUTH_PROVIDERS` tanımlıysa görünür.

**Google:** Google Cloud Console › OAuth istemcisi (Web) oluştur › yönlendirme adresi olarak Supabase'in gösterdiği `https://PROJE.supabase.co/auth/v1/callback`. Supabase › Authentication › Providers › Google'a istemci kimliği ve sırrı yaz.

**Apple:** Apple Developer › Services ID + Sign in with Apple anahtarı. Supabase › Providers › Apple'a bilgileri yaz. (Sırlar sadece Supabase panelinde durur, uygulamaya girmez.)

**Her ikisi için:** Supabase › Authentication › URL Configuration › *Redirect URLs* listesine `yoldasim://auth-callback` ekle. Sonra `app/.env.local` içine:

```
EXPO_PUBLIC_OAUTH_PROVIDERS=google,apple
```

> iOS'ta üçüncü taraf giriş sunuyorsan Apple ile giriş de sunmak zorundasın; ikisini birlikte aç.

## 5. E-posta doğrulaması ve özel SMTP (yayından önce zorunlu)

Geliştirmede onay kapalı olabilir. Yayında:

1. Bir alan adı al, Resend veya Brevo gibi bir servisten SMTP bilgisi üret.
2. Supabase › Authentication › SMTP Settings'e gir.
3. Authentication › Sign In / Providers › **Confirm email** açık olsun.
4. Authentication › Emails › *Confirm signup* şablonunda `{{ .Token }}` (6 haneli kod) ya da bağlantı kullan; uygulamadaki kod ekranı kodla çalışır.
5. Rate limit ayarlarını gözden geçir.

## 6. Ortam değişkenleri: geliştirme ve üretim ayrımı

| Değişken | Nerede | Not |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY` | `app/.env.local` (yerel), EAS ortam değişkenleri (derleme) | Sadece *publishable/anon* anahtar. `service_role` anahtarı **asla** uygulamaya girmez. |
| `EXPO_PUBLIC_OAUTH_PROVIDERS` | aynı | `google,apple` |
| `EXPO_PUBLIC_PRIVACY_URL`, `EXPO_PUBLIC_KVKK_URL`, `EXPO_PUBLIC_TERMS_URL` | aynı | Hukuki metinler yayınlanınca adreslerini yaz |
| `EXPO_PUBLIC_PREVIEW` | **yalnızca** `npm run preview` | Üretimde tanımlı olmamalı; üretim paketinde sahte veri kodu yer almaz (doğrulandı) |

**Öneri:** Üretim için ayrı bir Supabase projesi aç (Frankfurt), geliştirme projesiyle karıştırma. Aynı migration'ları üretimde de sırayla çalıştır. EAS'ta ortam değişkenlerini `preview` ve `production` için ayrı tanımla:

```bash
npx eas-cli env:create --name EXPO_PUBLIC_SUPABASE_URL --environment production
```

## 7. Hata izleme (crash reporting)

Kodda tek bir bağlantı noktası var: `src/lib/platform.ts › setErrorSink`. Öneri: **Sentry** (`npx expo install @sentry/react-native`, `npx @sentry/wizard -i reactNative`) ve `setErrorSink((e, ctx) => Sentry.captureException(e, { extra: ctx }))`. Hesap ve DSN sende olmalı; kişisel veri (e-posta, mesaj içeriği) hata kayıtlarına eklenmemeli.

## 8. Geliştirme derlemesi ve yayın derlemesi

```bash
npx eas-cli build --profile development --platform android   # gerçek cihazda bildirim vb. testi
npx eas-cli build --profile production --platform all        # mağaza derlemesi
```

`app.json` içindeki `com.yoldasim.app` **yer tutucudur**. Kendi paket adını seç ve mağazaya çıkmadan önce değiştir (sonradan değiştirilemez).

## 9. Girişsiz arayüz önizlemesi

```bash
npm run preview            # normal kullanıcı, örnek veriyle
npm run preview admin      # moderasyon paneli açık
npm run preview onboarding # ilk kullanım akışı
```

Bu mod gerçek sunucuya bağlanmaz; yalnızca arayüzü gezmek içindir.

## Canlıda ilk kullanımda elle test edilecekler

Bunlar yerel veritabanıyla birebir doğrulanamayan, Supabase'e özgü noktalardır:

- **Hesap silme** (`delete_my_account`): fonksiyon `auth.users` satırını siler. Supabase'de bu yetki normalde vardır, ama ilk kez **test hesabıyla** dene.
- **pg_cron** görevleri: Dashboard › Integrations › Cron'da `settle-days`, `reminders-evening`, `reminders-last-call` görünmeli ve çalıştırma geçmişinde hata olmamalı.
- **Gerçek zamanlı sohbet**: iki cihazda mesajlaş.
- **Fotoğraf yükleme** (`photos` kovası): iki hesapla check-in fotoğrafı yükle; yoldaş görebilmeli, üçüncü bir hesap göremeyici. Storage politikalarının canlıda `storage.objects` üzerinde doğru çalıştığını bu deneme doğrular.
- **RLS**: normal bir hesapla `admin_list_reports` çağrılınca "Yetkin yok" dönmeli.
