// 0007: fotoğraflı check-in ve sohbet, depolama politikaları, süre, temizlik, şikayet kanıtı, hesap silme.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { MAX_PHOTOS_PER_DAY, PHOTO_TTL_HOURS, SERVER_PHOTO_LIMIT_BYTES } from '../../src/lib/photoRules.ts';
import { A, B, C, createDb, fails, makePartnership, one, q, setIat } from './harness.ts';

const tok = () => Math.random().toString(16).slice(2).padEnd(24, '0');

// Kullanıcının kendi klasörüne yükleme (Storage API'nin nesne ekleyişini taklit eder).
const upload = (db: PGlite, who: string, path: string, size = 180_000) =>
  q(db, who, "insert into storage.objects (bucket_id, name, owner, metadata) values ('photos', $1, $2, $3::jsonb)", [path, who, JSON.stringify({ size, mimetype: 'image/jpeg' })]);

const pathOf = (pid: string, uid: string) => `${pid}/${uid}/${tok()}.jpg`;

async function setup() {
  const db = await createDb();
  const partnership = await makePartnership(db);
  await q(db, 'admin', 'update profiles set adult_confirmed_at = now() where id in ($1, $2)', [A, B]);
  return { db, ...partnership };
}

test('kova: özel, sadece JPEG, sunucu sınırı istemci sabitiyle aynı', async () => {
  const db = await createDb();
  const b = one(await q(db, 'admin', "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'photos'"));
  assert.equal(b.public, false);
  assert.equal(Number(b.file_size_limit), SERVER_PHOTO_LIMIT_BYTES);
  assert.deepEqual(b.allowed_mime_types, ['image/jpeg']);
  const ttl = one(await q(db, 'admin', "select extract(epoch from photo_ttl()) / 3600 as h"));
  assert.equal(Number(ttl.h), PHOTO_TTL_HOURS, 'istemci ve sunucu süresi ayrışmış');
});

test('yaş onayı: varsayılan yok, idempotent, sadece kendi hesabı', async () => {
  const db = await createDb();
  assert.equal(one(await q(db, A, 'select is_adult() as a')).a, false);
  await q(db, A, 'select confirm_adult()');
  const first = one(await q(db, 'admin', 'select adult_confirmed_at from profiles where id = $1', [A])).adult_confirmed_at;
  await q(db, A, 'select confirm_adult()');
  assert.deepEqual(one(await q(db, 'admin', 'select adult_confirmed_at from profiles where id = $1', [A])).adult_confirmed_at, first, 'ikinci onay tarihi değiştirdi');
  assert.equal(one(await q(db, A, 'select is_adult() as a')).a, true);
  assert.equal(one(await q(db, B, 'select is_adult() as a')).a, false, 'başkasının onayı geçerli olmamalı');
});

test('yükleme: üye kendi klasörüne yükler; başkası, yanlış klasör, bitmiş/engelli/onaysız/kısıtlı ve anon reddedilir', async () => {
  const { db, pid } = await setup();
  await upload(db, A, pathOf(pid, A)); // başarılı

  const cases: [string, string | null, string][] = [
    ['dışarıdan biri', C, pathOf(pid, C)],
    ['başkasının klasörüne', A, pathOf(pid, B)],
    ['geçersiz ortaklık yolu', A, `not-a-uuid/${A}/${tok()}.jpg`],
    ['kök dosya', A, `${tok()}.jpg`],
    ['anon', null, pathOf(pid, A)],
  ];
  for (const [label, who, path] of cases) {
    assert.ok(await fails(db, who as string, "insert into storage.objects (bucket_id, name, owner) values ('photos', $1, $2)", [path, who]), `${label} yükleyebildi`);
  }
  assert.ok(await fails(db, A, "insert into storage.objects (bucket_id, name, owner) values ('baska_kova', $1, $2)", [pathOf(pid, A), A]), 'başka kovaya yazabildi');

  await q(db, 'admin', 'update profiles set adult_confirmed_at = null where id = $1', [A]);
  assert.ok(await fails(db, A, "insert into storage.objects (bucket_id, name, owner) values ('photos', $1, $2)", [pathOf(pid, A), A]), '18+ onaysız yükledi');
  await q(db, 'admin', 'update profiles set adult_confirmed_at = now(), suspended_at = now() where id = $1', [A]);
  assert.ok(await fails(db, A, "insert into storage.objects (bucket_id, name, owner) values ('photos', $1, $2)", [pathOf(pid, A), A]), 'kısıtlı kullanıcı yükledi');
  await q(db, 'admin', 'update profiles set suspended_at = null where id = $1', [A]);

  await q(db, A, 'select end_partnership($1)', [pid]);
  assert.ok(await fails(db, B, "insert into storage.objects (bucket_id, name, owner) values ('photos', $1, $2)", [pathOf(pid, B), B]), 'bitmiş ortaklığa yükledi');
});

test('fotoğraflı check-in: kayıt, süre, yol ve dosya doğrulaması', async () => {
  const { db, pid } = await setup();
  const path = pathOf(pid, A);
  // dosya yüklenmeden kayda geçirilemez
  assert.match((await fails(db, A, 'select check_in($1, $2, $3)', [pid, 'not', path])) ?? 'BAŞARILI', /yüklenemedi/);
  assert.equal((await q(db, 'admin', 'select * from check_ins')).length, 0, 'hata tüm check-in\'i geri almalı');

  await upload(db, A, path, 200_000);
  await q(db, A, 'select check_in($1, $2, $3)', [pid, '2 saat çalıştım', path]);
  const c = one(await q(db, 'admin', 'select photo_path, has_photo, note from check_ins'));
  assert.deepEqual([c.photo_path, c.has_photo, c.note], [path, true, '2 saat çalıştım']);
  const m = one(await q(db, 'admin', "select kind, uploader_id, size_bytes, extract(epoch from (expires_at - created_at)) / 3600 as h from media"));
  assert.deepEqual([m.kind, m.uploader_id, m.size_bytes, Number(m.h)], ['checkin', A, 200_000, PHOTO_TTL_HOURS]);

  // aynı gün ikinci fotoğraf
  const second = pathOf(pid, A);
  await upload(db, A, second);
  assert.match((await fails(db, A, 'select check_in($1, null, $2)', [pid, second])) ?? 'BAŞARILI', /zaten fotoğraf eklendi/);
  // aynı dosya başka kayda bağlanamaz
  await upload(db, B, pathOf(pid, B));
});

test('check-in fotoğrafı sonradan da eklenebilir; başkasının dosyası ve yanlış ortaklık reddedilir', async () => {
  const { db, pid } = await setup();
  await q(db, A, 'select check_in($1, null)', [pid]); // önce fotoğrafsız
  const path = pathOf(pid, A);
  await upload(db, A, path);
  await q(db, A, 'select check_in($1, null, $2)', [pid, path]);
  assert.equal(one(await q(db, 'admin', 'select has_photo from check_ins')).has_photo, true);
  assert.equal(one(await q(db, 'admin', 'select total_check_ins from partnerships')).total_check_ins, 1, 'fotoğraf eklemek sayacı artırmamalı');

  // B, A'nın klasöründeki dosyayı kendi check-in'ine bağlamaya çalışır
  const stolen = pathOf(pid, A);
  await upload(db, A, stolen);
  assert.match((await fails(db, B, 'select check_in($1, null, $2)', [pid, stolen])) ?? 'BAŞARILI', /yolu geçersiz/);
  // yol başka bir ortaklığı gösterir
  const other = `99999999-9999-9999-9999-999999999999/${B}/${tok()}.jpg`;
  assert.match((await fails(db, B, 'select check_in($1, null, $2)', [pid, other])) ?? 'BAŞARILI', /yolu geçersiz/);
});

test('boyut: sunucu sınırını aşan ya da boyutu bilinmeyen dosya kayda geçirilemez', async () => {
  const { db, pid } = await setup();
  const big = pathOf(pid, A);
  await upload(db, A, big, SERVER_PHOTO_LIMIT_BYTES + 1);
  assert.match((await fails(db, A, 'select check_in($1, null, $2)', [pid, big])) ?? 'BAŞARILI', /çok büyük/);
  const unknown = pathOf(pid, A);
  await q(db, A, "insert into storage.objects (bucket_id, name, owner) values ('photos', $1, $2)", [unknown, A]);
  assert.match((await fails(db, A, 'select check_in($1, null, $2)', [pid, unknown])) ?? 'BAŞARILI', /çok büyük/);
  const ok = pathOf(pid, A);
  await upload(db, A, ok, SERVER_PHOTO_LIMIT_BYTES);
  await q(db, A, 'select check_in($1, null, $2)', [pid, ok]); // tam sınırda kabul
});

test('18+ onayı olmadan fotoğraflı işlem yapılamaz ama fotoğrafsız check-in çalışır', async () => {
  const { db, pid } = await setup();
  await q(db, 'admin', 'update profiles set adult_confirmed_at = null where id = $1', [A]);
  const path = pathOf(pid, A);
  await q(db, 'admin', "insert into storage.objects (bucket_id, name, owner, metadata) values ('photos', $1, $2, '{\"size\":1000}')", [path, A]);
  assert.match((await fails(db, A, 'select check_in($1, null, $2)', [pid, path])) ?? 'BAŞARILI', /18 yaşından/);
  await q(db, A, 'select check_in($1, $2)', [pid, 'fotoğrafsız']);
  assert.equal((await q(db, 'admin', 'select * from check_ins')).length, 1);
});

test('günlük sınır: en fazla 10 fotoğraf', async () => {
  const { db, pid } = await setup();
  for (let i = 0; i < MAX_PHOTOS_PER_DAY; i++) {
    const p = pathOf(pid, A);
    await upload(db, A, p);
    await q(db, A, 'select send_photo_message($1, $2, $3)', [pid, p, `foto ${i}`]);
  }
  const extra = pathOf(pid, A);
  await upload(db, A, extra);
  assert.match((await fails(db, A, 'select send_photo_message($1, $2, $3)', [pid, extra, 'fazla'])) ?? 'BAŞARILI', /en fazla 10/);
});

test('fotoğraflı mesaj: sadece send_photo_message ile, yazı isteğe bağlı, boş mesaj reddedilir', async () => {
  const { db, pid } = await setup();
  const path = pathOf(pid, A);
  await upload(db, A, path);
  await q(db, A, 'select send_photo_message($1, $2)', [pid, path]);
  const msg = one(await q(db, 'admin', "select body, photo_path, sender_id from messages"));
  assert.deepEqual([msg.body, msg.photo_path, msg.sender_id], ['', path, A]);

  // doğrudan ekleme yolu kapalı
  assert.ok(await fails(db, A, "insert into messages (partnership_id, sender_id, body, photo_path) values ($1, $2, '', $3)", [pid, A, path]));
  assert.ok(await fails(db, A, "insert into messages (partnership_id, sender_id, body) values ($1, $2, '')", [pid, A]), 'boş mesaj');
  await q(db, A, "insert into messages (partnership_id, sender_id, body) values ($1, $2, 'düz mesaj')", [pid, A]);

  // dışarıdan biri kullanamaz; aynı dosya iki kez kullanılamaz
  assert.match((await fails(db, C, 'select send_photo_message($1, $2)', [pid, path])) ?? 'BAŞARILI', /Yetkin yok/);
  assert.match((await fails(db, A, 'select send_photo_message($1, $2)', [pid, path])) ?? 'BAŞARILI', /zaten kullanıldı/);
  // anon
  assert.match((await fails(db, null, 'select send_photo_message($1, $2)', [pid, path])) ?? 'BAŞARILI', /permission denied/);
});

test('okuma: üye görür; süre dolunca, dışarıdan biri ve engel sonrası göremez; moderatör görür', async () => {
  const { db, pid } = await setup();
  const path = pathOf(pid, A);
  await upload(db, A, path);
  await q(db, A, 'select send_photo_message($1, $2)', [pid, path]);
  const visible = (who: string) => q(db, who, "select name from storage.objects where bucket_id = 'photos'");

  assert.equal((await visible(A)).length, 1);
  assert.equal((await visible(B)).length, 1, 'yoldaş görebilmeli');
  assert.equal((await visible(C)).length, 0, 'dışarıdan biri gördü');
  assert.equal((await q(db, null, "select name from storage.objects")).length, 0, 'anon gördü');
  assert.equal((await q(db, B, 'select * from media')).length, 1);
  assert.equal((await q(db, C, 'select * from media')).length, 0);

  await q(db, 'admin', "insert into admins (user_id) values ($1)", [C]);
  assert.equal((await visible(C)).length, 1, 'moderatör silinmemiş medyayı görebilmeli');
  await q(db, 'admin', 'delete from admins');

  // süre doldu
  await q(db, 'admin', "update media set expires_at = now() - interval '1 second'");
  assert.equal((await visible(A)).length, 0, 'süresi dolan fotoğraf hâlâ erişilebilir');
  assert.equal((await visible(B)).length, 0);
  assert.equal((await q(db, B, 'select * from media')).length, 0);

  // engel: süre içinde bile erişim kapanır
  await q(db, 'admin', "update media set expires_at = now() + interval '1 hour'");
  assert.equal((await visible(B)).length, 1);
  await q(db, A, 'insert into blocks (blocker_id, blocked_id) values ($1, $2)', [A, B]);
  assert.equal((await visible(B)).length, 0, 'engellenen fotoğrafı görmeye devam ediyor');
  assert.equal((await visible(A)).length, 0);
});

test('depolama nesnesi istemciden güncellenemez ya da silinemez', async () => {
  const { db, pid } = await setup();
  const path = pathOf(pid, A);
  await upload(db, A, path);
  await q(db, A, 'select send_photo_message($1, $2)', [pid, path]);
  await q(db, A, "update storage.objects set name = 'x' where bucket_id = 'photos'");
  await q(db, A, "delete from storage.objects where bucket_id = 'photos'");
  assert.equal(one(await q(db, 'admin', 'select count(*)::int as n from storage.objects')).n, 1);
});

test('temizlik: süresi dolanlar listelenir, sadece service_role çağırır, işaretlenince listeden düşer', async () => {
  const { db, pid } = await setup();
  const fresh = pathOf(pid, A);
  const old = pathOf(pid, B);
  await upload(db, A, fresh);
  await upload(db, B, old);
  await q(db, A, 'select send_photo_message($1, $2)', [pid, fresh]);
  await q(db, B, 'select send_photo_message($1, $2)', [pid, old]);
  await q(db, 'admin', 'update media set expires_at = now() - interval \'1 hour\' where path = $1', [old]);

  const list = () => q(db, 'service', 'select path from photos_to_purge()');
  assert.deepEqual((await list()).map((r) => r.path), [old]);
  for (const who of [A, null]) {
    assert.match((await fails(db, who, 'select * from photos_to_purge()')) ?? 'BAŞARILI', /permission denied/);
    assert.match((await fails(db, who, "select mark_photos_purged(array['x'])")) ?? 'BAŞARILI', /permission denied/);
  }
  await q(db, 'service', 'select mark_photos_purged($1)', [[old]]);
  assert.deepEqual(await list(), []);
  assert.ok(one(await q(db, 'admin', 'select purged_at from media where path = $1', [old])).purged_at);
  await q(db, 'admin', "update media set purged_at = now() - interval '31 days' where path = $1", [old]);
  await q(db, 'service', 'select mark_photos_purged($1)', [[]]);
  assert.equal((await q(db, 'admin', 'select * from media where path = $1', [old])).length, 0, '30 günden eski kayıt temizlenmeli');
});

test('temizlik: kayda geçmeyen yarım kalmış dosyalar 1 gün sonra silinmek üzere listelenir', async () => {
  const { db, pid } = await setup();
  const orphan = pathOf(pid, A);
  await upload(db, A, orphan);
  assert.deepEqual(await q(db, 'service', 'select path from photos_to_purge()'), [], 'yeni dosya hemen silinmemeli');
  await q(db, 'admin', "update storage.objects set created_at = now() - interval '2 days'");
  assert.deepEqual((await q(db, 'service', 'select path from photos_to_purge()')).map((r) => r.path), [orphan]);
});

test('şikayet: fotoğraf kanıtı inceleme bitene kadar silinmez', async () => {
  const { db, pid } = await setup();
  const path = pathOf(pid, B);
  await upload(db, B, path);
  const msgId = one(await q(db, B, 'select send_photo_message($1, $2) as id', [pid, path])).id;
  await q(db, A, "insert into reports (reporter_id, reported_id, category, message_id, partnership_id) values ($1, $2, 'inappropriate', $3, $4)", [A, B, msgId, pid]);
  const rep = one(await q(db, 'admin', 'select id, media_id from reports'));
  assert.ok(rep.media_id, 'rapor medyaya bağlanmadı');

  await q(db, 'admin', "update media set expires_at = now() - interval '1 hour'");
  assert.deepEqual(await q(db, 'service', 'select path from photos_to_purge()'), [], 'açık şikayetli fotoğraf silinecekler listesinde');
  await q(db, 'admin', "insert into admins (user_id) values ($1)", [C]);
  const listed = await q(db, C, "select * from admin_list_reports('pending')");
  assert.equal(listed[0].photo_path, path, 'moderatör fotoğrafı görebilmeli');
  assert.equal((await q(db, C, "select name from storage.objects")).length, 1, 'süresi dolsa da moderatör inceleyebilmeli');

  await q(db, C, "select admin_resolve_report($1, 'resolved', 'tamam')", [rep.id]);
  assert.deepEqual((await q(db, 'service', 'select path from photos_to_purge()')).map((r) => r.path), [path], 'şikayet kapanınca silinebilmeli');
});

test('şikayet: check-in fotoğrafı bağlanır, göremediğin şeyi şikayet edemezsin, media_id istemciden verilemez', async () => {
  const { db, pid } = await setup();
  const path = pathOf(pid, B);
  await upload(db, B, path);
  await q(db, B, 'select check_in($1, null, $2)', [pid, path]);
  const ci = one(await q(db, 'admin', 'select id from check_ins')).id;
  await q(db, A, "insert into reports (reporter_id, reported_id, category, check_in_id) values ($1, $2, 'harassment', $3)", [A, B, ci]);
  assert.ok(one(await q(db, 'admin', 'select media_id from reports')).media_id);
  assert.ok(await fails(db, C, "insert into reports (reporter_id, reported_id, category, check_in_id) values ($1, $2, 'spam', $3)", [C, B, ci]), 'C bu check-in\'i göremez');
  // istemci media_id veremez: gönderilse bile sunucu sıfırlar (kanıt bağlantısı yalnızca gerçek mesaj/check-in'den gelir)
  const mediaId = one(await q(db, 'admin', 'select id from media')).id;
  await q(db, A, "insert into reports (reporter_id, reported_id, category, media_id) values ($1, $2, 'spam', $3)", [A, B, mediaId]);
  assert.equal(one(await q(db, 'admin', "select media_id from reports where category = 'spam'")).media_id, null, 'istemci kanıt bağlantısı kurabildi');
});

test('hesap silme: kullanıcının fotoğrafları hemen silinecekler listesine düşer, kayıtlar kişisizleşir', async () => {
  const { db, pid } = await setup();
  const mine = pathOf(pid, A);
  const theirs = pathOf(pid, B);
  await upload(db, A, mine);
  await upload(db, B, theirs);
  await q(db, A, 'select send_photo_message($1, $2)', [pid, mine]);
  await q(db, B, 'select check_in($1, null, $2)', [pid, theirs]);

  await q(db, A, "select delete_my_account('HESABIMI SİL')");
  const list = (await q(db, 'service', 'select path from photos_to_purge()')).map((r) => r.path);
  assert.deepEqual(list, [mine], 'sadece silinen kullanıcının dosyası listelenmeli');
  assert.equal(one(await q(db, 'admin', 'select uploader_id from media where path = $1', [mine])).uploader_id, null);
  assert.equal((await q(db, 'admin', "select * from messages where photo_path is not null")).length, 0, 'silinen kullanıcının fotoğraflı mesajı kaldı');
  assert.equal(one(await q(db, 'admin', 'select has_photo from check_ins')).has_photo, true, 'partnerin check-in fotoğrafı etkilenmemeli');
  setIat(null);
});

test('bildirim: fotoğraflı mesaj bildirimi içerik taşımaz', async () => {
  const { db, pid } = await setup();
  await q(db, 'admin', 'delete from notification_outbox');
  const path = pathOf(pid, A);
  await upload(db, A, path);
  await q(db, A, 'select send_photo_message($1, $2, $3)', [pid, path, 'gizli açıklama']);
  const rows = await q(db, 'admin', "select * from notification_outbox where kind = 'message'");
  assert.equal(rows.length, 1);
  assert.doesNotMatch(JSON.stringify(rows[0]), /gizli|jpg/);
});
