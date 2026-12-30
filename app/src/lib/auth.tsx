import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { removePushToken } from './push';
import { supabase } from './supabase';

export type Profile = {
  id: string;
  username: string;
  bio: string;
  avatar_url: string | null;
  available_times: string[];
  adult_confirmed_at: string | null;
};

type AuthContext = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthContext | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setProfile(null);
      return;
    }
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    setProfile((data as Profile | null) ?? null);
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadProfile(data.session?.user.id);
      if (active) setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      // Bu geri çağrının içinde başka supabase çağrısı beklemek kilitlenmeye yol açabilir; sonraya bırak.
      setTimeout(() => loadProfile(next?.user.id), 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const value = useMemo<AuthContext>(
    () => ({
      session,
      profile,
      loading,
      refreshProfile: () => loadProfile(session?.user.id),
      signOut: async () => {
        await removePushToken(); // önce token bu hesaptan silinir, sonra oturum kapanır
        await supabase.auth.signOut();
      },
    }),
    [session, profile, loading, loadProfile],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthContext {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth, AuthProvider içinde kullanılmalı');
  return v;
}

// Supabase hata metinlerini kullanıcıya gösterilecek Türkçe cümlelere çevirir.
export function authMessage(error: { message: string; code?: string } | null): string {
  if (!error) return '';
  const m = error.message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-posta ya da şifre hatalı.';
  if (m.includes('email not confirmed')) return 'E-postanı henüz onaylamadın. Gelen kutunu kontrol et.';
  if (m.includes('already registered') || m.includes('already been registered')) return 'Bu e-posta ile zaten bir hesap var. Giriş yapmayı dene.';
  if (m.includes('rate limit') || error.code === 'over_email_send_rate_limit') return 'Çok sık denedin. Biraz bekleyip tekrar dene.';
  if (m.includes('password') && m.includes('characters')) return 'Şifre en az 8 karakter olmalı.';
  if (m.includes('invalid') && m.includes('email')) return 'Geçerli bir e-posta gir.';
  if (m.includes('token') && (m.includes('expired') || m.includes('invalid'))) return 'Kod hatalı ya da süresi dolmuş.';
  if (m.includes('network') || m.includes('fetch')) return 'Bağlantı kurulamadı. İnternetini kontrol et.';
  return 'Bir sorun oluştu. Tekrar dene.';
}
