import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient, type Session } from '@supabase/supabase-js';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_ANON_KEY;

/** False when the .env file is missing — the site then shows a setup notice instead of a blank page. */
export const isAuthConfigured = Boolean(url && key);

const supabase = createClient(url || 'https://not-configured.supabase.co', key || 'not-configured', {
  auth: {
    // PKCE returns ?code=... (not a #hash), so it never clashes with the hash router.
    flowType: 'pkce',
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  },
});

/** Apple sign-in needs a paid Apple developer account, so the button is hidden unless VITE_ENABLE_APPLE=true. */
export const appleEnabled = env.VITE_ENABLE_APPLE === 'true';

/** Where Google / Apple / e-mail links send the user back to (no hash, no query). */
function returnUrl(): string {
  return window.location.origin + window.location.pathname;
}

export interface AuthState {
  session: Session | null;
  loading: boolean;
  configured: boolean;
  signInWithProvider: (provider: 'google' | 'apple') => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, name?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null))
      .finally(() => setLoading(false));

    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const value = useMemo<AuthState>(() => {
    const needConfig = () => {
      if (!isAuthConfigured) throw new Error('auth_not_configured');
    };
    return {
      session,
      loading,
      configured: isAuthConfigured,
      signInWithProvider: async (provider) => {
        needConfig();
        const { error } = await supabase.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo: returnUrl(),
            queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined,
          },
        });
        if (error) throw error;
      },
      signInWithEmail: async (email, password) => {
        needConfig();
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      },
      signUpWithEmail: async (email, password, name) => {
        needConfig();
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: returnUrl(),
            data: name ? { display_name: name } : undefined,
          },
        });
        if (error) throw error;
      },
      signOut: async () => {
        await supabase.auth.signOut();
      },
    };
  }, [session, loading]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export { supabase };
