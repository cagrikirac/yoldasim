# Veri envanteri ve yaşam döngüsü

Bu belge **hukuki metin değildir**. Uygulamanın hangi kişisel verileri neden işlediğini ve yaşam döngüsünü teknik olarak özetler; KVKK aydınlatma metni, gizlilik politikası ve mağaza formları için girdi olarak kullanılabilir. Hukuki metinler bir avukatla hazırlanmalıdır.

## Veri envanteri

| Veri | Tablo | Kimler görür | Amaç | Silinince |
|---|---|---|---|---|
| E-posta, şifre özeti / sağlayıcı kimliği | `auth.users` (Supabase) | Sadece kullanıcı ve Supabase | Giriş | Silinir |
| Kullanıcı adı, tanıtım | `profiles` | Diğer giriş yapmış kullanıcılar (engel çiftleri hariç) | Profil | Silinir |
| Hedefler (kategori, açıklama, seviye, durum) | `goals` | Aktif hedefler diğer kullanıcılara görünür; diğer durumlar sadece sahibine | Eşleştirme | Silinir |
| Müsaitlik (gün/saat aralıkları) | `goal_availability` | Hedefi görebilen kullanıcılar | Uyumluluk | Hedefle birlikte silinir |
| "Geç" kayıtları | `goal_skips` | Sadece kullanıcı | Keşfet filtresi | Silinir |
| Partner istekleri | `partner_requests` | Gönderen ve alıcı | Eşleşme | Silinir |
| Ortaklık özeti (seri sayıları, tarih) | `partnerships` | İki üye | Ortak seri | **Saklanır**, silinen kullanıcının kimliği boşaltılır (partner için) |
| Check-in kayıtları ve notlar | `check_ins` | İki üye | Seri, paylaşım | Silinen kullanıcının kayıtları silinir |
| Mesajlar | `messages` | İki üye (engel yokken) | Sohbet | Silinen kullanıcının mesajları silinir |
| Engeller | `blocks` | Sadece engelleyen | Güvenlik | Silinir |
| Şikayetler | `reports` | Şikayet eden (kendininkileri), yetkili moderatörler | Moderasyon | **Saklanır**, kişi bağlantısı boşaltılır |
| Fotoğraflar (check-in ve sohbet) | `storage` kovası `photos` ve `media` | Yalnızca ortaklığın iki üyesi (engel yokken) | Kanıt paylaşımı, sohbet | **48 saat sonra erişim kapanır ve dosya silinir**; hesap silinince hemen silinecekler listesine alınır |
| Fotoğraf meta verisi (boyut, tür, süre) | `media` | Yalnızca sunucu ve yetkili moderatör | Erişim/süre kontrolü | Dosya silindikten 30 gün sonra kayıt da silinir |
| 18+ onayı tarihi | `profiles.adult_confirmed_at` | Kullanıcı ve sunucu | Fotoğraf özellikleri için yaş beyanı | Hesapla birlikte silinir |
| Bildirim cihaz jetonları | `notification_tokens` | Sunucu (kullanıcılar bile okuyamaz) | Bildirim | Silinir, çıkışta da silinir |
| Bildirim tercihleri | `notification_preferences` | Sadece kullanıcı | Bildirim | Silinir |
| Bildirim kuyruğu | `notification_outbox` | Sadece sunucu | Bildirim | Kullanıcıyla birlikte silinir; gönderilenler 30 gün sonra temizlenir |

**Bildirim içeriği:** Mesaj bildirimleri mesajın metnini taşımaz ("Yeni mesaj gönderdi"). Check-in bildirimleri, kullanıcının partnerle zaten paylaştığı notu içerebilir.

**Üçüncü taraflar:** Supabase (veritabanı ve kimlik doğrulama, Frankfurt), Expo (bildirim iletimi), e-posta sağlayıcısı (SMTP; seçilince eklenecek), Google/Apple (isteğe bağlı giriş), hata izleme (seçilirse). Yurt dışına aktarım değerlendirmesi hukuk desteğiyle yapılmalıdır.

## Fotoğrafların yaşam döngüsü ve korunan önlemler

- **Veri minimizasyonu:** Telefonda yeniden boyutlandırılır ve JPEG'e sıkıştırılır (tipik 150-250 KB, sunucu sınırı 500 KB). Yeniden kodlama, konum gibi EXIF meta verisini de temizler.
- **Amaç sınırı ve erişim:** Özel kova, herkese açık adres yok. Görüntüleme kısa ömürlü (60 sn) imzalı adreslerle ve yalnızca ortaklık üyelerine; engelleme ya da ortaklığın bitmesi halinde süre içinde bile erişim kapanır (engel).
- **Saklama süresi:** 48 saat. Süre dolunca erişim veritabanı kurallarıyla anında kapanır, dosya bir sonraki temizlik görevinde (saatlik) fiilen silinir. Yarım kalan yüklemeler 1 gün sonra silinir.
- **İstisna:** Şikayet edilen fotoğraf, ilgili şikayet incelenene kadar saklanır (kanıt), inceleme kapanınca silinir. Bu bir saklama süresi kararıdır; hukuki danışmanlıkla teyit edilmelidir.
- **Günlük sınır:** Kullanıcı başına günde en fazla 10 fotoğraf.
- **Güvenlik varsayılanları:** 18+ beyanı olmadan fotoğraf gönderilemez; gelen fotoğraf kullanıcı dokunmadan açılmaz; her fotoğrafta şikayet, her kullanıcıda engelleme var.
- **Sınırlar:** Sunucu, yaş beyanını doğrulamaz (kendi beyanıdır) ve görsel içeriği **otomatik taramaz**; uygunsuz içerik yalnızca kullanıcı şikayeti ve moderatör incelemesiyle yakalanır. Yaygın kullanımda otomatik görsel tarama (ör. bir moderasyon servisi) eklenmelidir.

## Hesap silme akışı

1. Kullanıcı Profil › Hesabı sil ekranında silinecek/saklanacak verileri görür.
2. Kimliğini yeniden doğrular (şifre ya da Google/Apple). Sunucu, oturumun son 10 dakikada alınmış olmasını **ayrıca** denetler.
3. `delete_my_account` çalışır: aktif ortaklıklar sona erer (istatistikler önce işlenir), kullanıcının fotoğrafları hemen silinecekler listesine alınır, kişisel veriler silinir, `auth.users` satırı silinir.
4. Partner tarafında: ortaklık kaydı ve kendi mesajları/check-in'leri kalır, yoldaşının hedefi yeniden "partner aranıyor" olur.

## Web'den silme (Google Play gereksinimi)

Play, uygulamayı yüklemeden de hesap silme talebi yapılabilen bir web adresi ister. Gerekenler:

- Herkese açık bir sayfa (örn. `https://ALAN_ADIN/hesap-sil`): silinecek/saklanacak veriler, süreç ve iletişim.
- Talebin kimlik doğrulamalı alınması: e-posta ile doğrulama bağlantısı ya da uygulamadaki silme akışına yönlendirme.
- Talep formunu işleyecek bir uç nokta (Supabase Edge Function önerilir) ve talepleri işleyen bir kişi/süreç. **Bu bileşen henüz yok** ve bir alan adı ile hukuki metinlerle birlikte kurulmalıdır.

## Saklama süreleri (karar verilmesi gerekenler)

Aşağıdakiler ürün/hukuk kararıdır, kodda sabitlenmemiştir:

- Şikayet kayıtları ne kadar tutulacak? (Şu an süresiz.)
- Silinmiş hesaplara ait ortaklık özetleri ne zaman tamamen silinecek?
- Yasal talep halinde saklama zorunlulukları var mı?
