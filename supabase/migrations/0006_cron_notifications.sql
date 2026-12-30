-- Bildirim hatırlatmaları (0002'deki pg_cron eklentisi açık olmalı). Saatler UTC; Türkiye = UTC+3.
--   18:00 TR: check-in yapmamış herkese hatırlatma (seri risk altındaysa uyarı tonuyla)
--   23:00 TR: sadece seri o gün bozulabilecek kişilere son çağrı
select cron.schedule('reminders-evening', '0 15 * * *', $$ select public.enqueue_daily_reminders('reminder') $$);
select cron.schedule('reminders-last-call', '0 20 * * *', $$ select public.enqueue_daily_reminders('last_call') $$);

-- Eski (30 günden eski, gönderilmiş) bildirim kayıtlarını temizle.
select cron.schedule('outbox-cleanup', '30 0 * * *',
  $$ delete from public.notification_outbox where sent_at is not null and sent_at < now() - interval '30 days' $$);
