// Yerel Postgres (PGlite) üzerinde Supabase ortamını taklit eder:
// roller (anon/authenticated), auth.uid(), varsayılan yetkiler ve tüm migration'lar.
// Canlı veritabanına dokunmaz, hesap açmaz.
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations');

const SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create publication supabase_realtime;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text,
    owner uuid, metadata jsonb default '{}'::jsonb, created_at timestamptz default now()
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  grant usage on schema auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export const A = 'aaaaaaaa-0000-0000-0000-00000000000a';
export const B = 'bbbbbbbb-0000-0000-0000-00000000000b';
export const C = 'cccccccc-0000-0000-0000-00000000000c';

export type Who = string | null | 'admin' | 'service';

export async function createDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SHIM);
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql') && !f.includes('cron')) // pg_cron yerelde yok
    .sort();
  for (const f of files) await db.exec(readFileSync(join(migrationsDir, f), 'utf8'));
  for (const [id, name] of [[A, 'ali'], [B, 'veli'], [C, 'can']]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [id, `${name}@test.dev`]);
    await db.query('insert into public.profiles (id, username) values ($1, $2)', [id, `${name}_test`]);
  }
  return db;
}

// who: kullanıcı kimliği (authenticated), null (anon) ya da 'admin' (yetki kontrolü yok, sadece hazırlık için).
// Oturumun "iat" (verilme zamanı, saniye). Varsayılan: şimdi. Hesap silme gibi yakın zaman isteyen testler için değiştirilebilir.
let iatOverride: number | null = null;
export const setIat = (secondsAgo: number | null) => {
  iatOverride = secondsAgo === null ? null : Math.floor(Date.now() / 1000) - secondsAgo;
};

export async function q(db: PGlite, who: Who, sql: string, params: unknown[] = []) {
  if (who === 'admin') return (await db.query(sql, params)).rows as any[];
  if (who === 'service') {
    await db.exec('set role service_role');
    try {
      return (await db.query(sql, params)).rows as any[];
    } finally {
      await db.exec('reset role');
    }
  }
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [who ?? '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    who ? JSON.stringify({ sub: who, iat: iatOverride ?? Math.floor(Date.now() / 1000) }) : '',
  ]);
  await db.exec(`set role ${who ? 'authenticated' : 'anon'}`);
  try {
    return (await db.query(sql, params)).rows as any[];
  } finally {
    await db.exec('reset role');
  }
}

// Hata beklenen çağrılar için: hata mesajını döndürür, hata yoksa null.
export async function fails(db: PGlite, who: Who, sql: string, params: unknown[] = []): Promise<string | null> {
  try {
    await q(db, who, sql, params);
    return null;
  } catch (e: any) {
    return String(e.message ?? e);
  }
}

export const one = (rows: any[]) => rows[0];

export const D = 'dddddddd-0000-0000-0000-00000000000d';

export async function mkUser(db: PGlite, id: string, name: string) {
  await q(db, 'admin', 'insert into auth.users (id, email) values ($1, $2)', [id, `${name}@test.dev`]);
  await q(db, 'admin', 'insert into public.profiles (id, username) values ($1, $2)', [id, `${name}_test`]);
}

export async function mkGoal(db: PGlite, uid: string, title: string, opts: { category?: string; level?: string; status?: string } = {}) {
  return one(await q(db, 'admin',
    'insert into goals (user_id, category_id, title, level, status) values ($1, $2, $3, $4, $5) returning id',
    [uid, opts.category ?? 'study', title, opts.level ?? 'Orta', opts.status ?? 'active'])).id as string;
}

// Ortak hazırlık: A ve B'nin aynı kategoride açık hedefi var.
export async function twoGoals(db: PGlite, category = 'study') {
  const ga = one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level) values ($1, $2, 'A hedefi', 'Orta') returning id", [A, category])).id;
  const gb = one(await q(db, 'admin', "insert into goals (user_id, category_id, title, level) values ($1, $2, 'B hedefi', 'Orta') returning id", [B, category])).id;
  return { ga, gb };
}

// A, B'ye istek gönderir, B kabul eder. Ortaklık kimliğini döndürür.
export async function makePartnership(db: PGlite) {
  const { ga, gb } = await twoGoals(db);
  const req = one(await q(db, A, 'select send_request($1, $2) as id', [ga, gb])).id;
  const pid = one(await q(db, B, 'select accept_request($1) as id', [req])).id;
  return { ga, gb, req, pid };
}
