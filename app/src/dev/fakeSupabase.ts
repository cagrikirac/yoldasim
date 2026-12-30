// Yalnızca önizleme modu: Supabase istemcisinin küçük bir bellek içi taklidi.
// Filtreleri, sıralamayı ve temel yazma işlemlerini destekler; ilişkili (embed) alanlar örnek veride hazırdır.
import { dayKey } from '../lib/streak';
import { makeFixtures, ME, uid } from './fixtures';
import { previewImages } from './previewImages';

type Result = { data: any; error: { message: string; code?: string } | null };

export function createFakeSupabase(mode: string) {
  const store: Record<string, any[]> = makeFixtures() as any;
  let session: any = mode === 'signedout' ? null : { access_token: 'fake', user: { id: ME, email: 'onizleme@yoldasim.app' } };
  const listeners = new Set<(event: string, s: any) => void>();
  const emit = () => listeners.forEach((l) => l(session ? 'SIGNED_IN' : 'SIGNED_OUT', session));

  if (mode === 'onboarding') store.profiles = store.profiles.filter((p) => p.id !== ME);

  const today = () => dayKey(new Date());
  const scene = (path: string) => (path.includes('chat') ? previewImages.chat : path.includes('report') ? previewImages.report : previewImages.desk);

  class Query implements PromiseLike<Result> {
    private filters: ((r: any) => boolean)[] = [];
    private op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
    private payload: any;
    private ord: { col: string; asc: boolean } | null = null;
    private lim = Infinity;
    private mode: 'many' | 'one' | 'maybe' = 'many';
    private returning = false;
    constructor(private table: string) {}

    select(_cols?: string) { if (this.op !== 'select') this.returning = true; return this; }
    insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
    update(p: any) { this.op = 'update'; this.payload = p; return this; }
    upsert(p: any) { this.op = 'upsert'; this.payload = p; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
    neq(c: string, v: any) { this.filters.push((r) => r[c] !== v); return this; }
    in(c: string, vs: any[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
    is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
    gte(c: string, v: any) { this.filters.push((r) => r[c] >= v); return this; }
    lt(c: string, v: any) { this.filters.push((r) => r[c] < v); return this; }
    order(col: string, o?: { ascending?: boolean }) { this.ord = { col, asc: o?.ascending !== false }; return this; }
    limit(n: number) { this.lim = n; return this; }
    single() { this.mode = 'one'; return this; }
    maybeSingle() { this.mode = 'maybe'; return this; }

    private rows() {
      let rows = (store[this.table] ?? []).filter((r) => this.filters.every((f) => f(r)));
      if (this.ord) {
        const { col, asc } = this.ord;
        rows = [...rows].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (asc ? 1 : -1));
      }
      return rows.slice(0, this.lim);
    }

    private exec(): Result {
      const t = (store[this.table] ??= []);
      if (this.op === 'insert' || this.op === 'upsert') {
        const list = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((p: any) => ({ id: uid(), created_at: new Date().toISOString(), ...p }));
        if (this.op === 'upsert') {
          for (const p of list) {
            const i = t.findIndex((r) => r.user_id !== undefined && r.user_id === p.user_id);
            if (i >= 0) t[i] = { ...t[i], ...p }; else t.push(p);
          }
        } else t.push(...list);
        return { data: this.returning ? (this.mode === 'many' ? list : list[0]) : null, error: null };
      }
      if (this.op === 'update') {
        const rows = this.rows();
        rows.forEach((r) => Object.assign(r, this.payload));
        return { data: null, error: null };
      }
      if (this.op === 'delete') {
        const del = new Set(this.rows());
        store[this.table] = t.filter((r) => !del.has(r));
        return { data: null, error: null };
      }
      const rows = this.rows();
      if (this.mode === 'many') return { data: rows, error: null };
      if (this.mode === 'one' && !rows.length) return { data: null, error: { message: 'no rows', code: 'PGRST116' } };
      return { data: rows[0] ?? null, error: null };
    }

    then<T1 = Result, T2 = never>(ok?: ((v: Result) => T1 | PromiseLike<T1>) | null, err?: ((e: any) => T2 | PromiseLike<T2>) | null) {
      return new Promise<Result>((resolve) => setTimeout(() => resolve(this.exec()), 120)).then(ok, err);
    }
  }

  const fail = (message: string): Result => ({ data: null, error: { message, code: 'P0001' } });
  const ok = (data: any = null): Result => ({ data, error: null });

  const rpcHandlers: Record<string, (a: any) => Result> = {
    discover_goals: (a) => {
      const skipped = new Set(store.goal_skips.filter((s) => s.user_id === ME).map((s) => s.goal_id));
      const requested = new Set(store.partner_requests.filter((r) => r.from_user === ME && r.status === 'pending').map((r) => r.to_user));
      const q = (a.p_query ?? '').toLowerCase();
      return ok(
        store.discover.filter(
          (g) => !skipped.has(g.goal_id) && !requested.has(g.owner_id) && (!a.p_category || g.category_id === a.p_category) &&
            (!q || g.title.toLowerCase().includes(q) || g.username.includes(q)),
        ),
      );
    },
    check_in: (a) => {
      const p = store.partnerships.find((x) => x.id === a.p_partnership);
      if (!p || p.status !== 'active') return fail('Ortaklık aktif değil');
      const profile = store.profiles.find((x) => x.id === ME);
      if (a.p_photo_path && !profile?.adult_confirmed_at) return fail('Fotoğraf paylaşmak için 18 yaşından büyük olduğunu onaylamalısın');
      let row = store.check_ins.find((c) => c.partnership_id === p.id && c.user_id === ME && c.day === today());
      if (!row) {
        row = { id: uid(), partnership_id: p.id, user_id: ME, day: today(), note: a.p_note ?? null, has_photo: false, photo_path: null, created_at: new Date().toISOString() };
        store.check_ins.push(row);
        p.total_check_ins += 1;
      }
      if (a.p_photo_path) {
        if (row.photo_path) return fail("Bugünkü check-in'ine zaten fotoğraf eklendi");
        Object.assign(row, { photo_path: a.p_photo_path, has_photo: true });
      }
      return ok();
    },
    send_request: (a) => {
      const target = store.discover.find((d) => d.goal_id === a.p_to_goal);
      if (!target) return fail('Hedef bulunamadı ya da artık müsait değil');
      store.partner_requests.push({
        id: uid(), from_user: ME, to_user: target.owner_id, from_goal: a.p_from_goal, to_goal: a.p_to_goal, status: 'pending', created_at: new Date().toISOString(),
        goal: { title: target.title, category_id: target.category_id }, receiver: { username: target.username },
      });
      return ok(uid());
    },
    accept_request: (a) => {
      const r = store.partner_requests.find((x) => x.id === a.p_request);
      if (!r) return fail('İstek bulunamadı');
      r.status = 'accepted';
      const id = uid();
      store.partnerships.push({
        id, user_a: r.from_user, user_b: ME, goal_a: r.from_goal, goal_b: r.to_goal, category_id: r.goal.category_id, title: r.goal.title, status: 'active',
        streak: 0, best_streak: 0, both_miss_run: 0, miss_run_a: 0, miss_run_b: 0, carry_from_a: 0, carry_from_b: 0, total_check_ins: 0,
        last_settled_day: today(), created_at: new Date().toISOString(), end_reason: null,
        pa: { username: r.sender.username }, pb: { username: 'cagri' },
      });
      store.partner_requests = store.partner_requests.filter((x) => x !== r);
      return ok(id);
    },
    decline_request: (a) => { store.partner_requests = store.partner_requests.filter((x) => x.id !== a.p_request); return ok(); },
    cancel_request: (a) => { store.partner_requests = store.partner_requests.filter((x) => x.id !== a.p_request); return ok(); },
    set_goal_status: (a) => { const g = store.goals.find((x) => x.id === a.p_goal); if (g) g.status = a.p_status; return ok(); },
    update_goal: (a) => { const g = store.goals.find((x) => x.id === a.p_goal); if (g) Object.assign(g, { title: a.p_title, level: a.p_level }); return ok(); },
    set_goal_availability: (a) => { const g = store.goals.find((x) => x.id === a.p_goal); if (g) g.goal_availability = a.p_slots; return ok(); },
    end_partnership: (a) => { const p = store.partnerships.find((x) => x.id === a.p_id); if (p) Object.assign(p, { status: 'ended', end_reason: 'user' }); return ok(); },
    confirm_adult: () => { const p = store.profiles.find((x) => x.id === ME); if (p) p.adult_confirmed_at = new Date().toISOString(); return ok(); },
    send_photo_message: (a) => {
      const profile = store.profiles.find((x) => x.id === ME);
      if (!profile?.adult_confirmed_at) return fail('Fotoğraf paylaşmak için 18 yaşından büyük olduğunu onaylamalısın');
      store.messages.push({ id: uid(), partnership_id: a.p_partnership, sender_id: ME, body: a.p_caption ?? '', photo_path: a.p_path, created_at: new Date().toISOString() });
      return ok(uid());
    },
    nudge_partner: () => ok(),
    register_push_token: () => ok(),
    remove_push_token: () => ok(),
    my_blocks: () => ok(store.blocks),
    is_admin: () => ok(mode === 'admin'),
    admin_list_reports: (a) => ok(store.admin_reports.filter((r) => !a.p_status || r.status === a.p_status)),
    admin_resolve_report: (a) => { const r = store.admin_reports.find((x) => x.id === a.p_id); if (r) Object.assign(r, { status: a.p_status, admin_note: a.p_note }); return ok(); },
    admin_set_suspended: (a) => { store.admin_reports.forEach((r) => { if (r.reported_id === a.p_user) r.reported_suspended = a.p_suspended; }); return ok(); },
    delete_my_account: () => ok(),
  };

  return {
    from: (table: string) => new Query(table),
    rpc: (name: string, args: any = {}) => new Promise<Result>((resolve) => setTimeout(() => resolve((rpcHandlers[name] ?? (() => fail(`Bilinmeyen RPC: ${name}`)))(args)), 120)),
    storage: {
      from: () => ({
        upload: async (path: string) => ({ data: { path }, error: null }),
        createSignedUrl: async (path: string) => ({ data: { signedUrl: scene(path) }, error: null }),
      }),
    },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => {},
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: (cb: (e: string, s: any) => void) => {
        listeners.add(cb);
        return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
      },
      signOut: async () => { session = null; emit(); return { error: null }; },
      signInWithPassword: async () => { session = { access_token: 'fake', user: { id: ME, email: 'onizleme@yoldasim.app' } }; emit(); return { data: { session }, error: null }; },
      signUp: async () => ({ data: { session: null }, error: null }),
      verifyOtp: async () => { session = { access_token: 'fake', user: { id: ME, email: 'onizleme@yoldasim.app' } }; emit(); return { data: { session }, error: null }; },
      resend: async () => ({ error: null }),
      signInWithOAuth: async () => ({ data: { url: null }, error: null }),
      setSession: async () => ({ data: { session }, error: null }),
    },
  };
}
