-- Her gün 00:00 UTC (= 03:00 Türkiye) biten günü seriye işler.
-- Önce Dashboard > Database > Extensions bölümünden "pg_cron" eklentisini aç,
-- sonra bu dosyayı SQL Editor'de çalıştır.

create extension if not exists pg_cron;

select cron.schedule('settle-days', '0 0 * * *', $$ select public.settle_all() $$);
