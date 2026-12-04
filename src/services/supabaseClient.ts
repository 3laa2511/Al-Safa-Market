import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseClientConfigured = Boolean(
  rawUrl &&
    rawAnonKey &&
    /^https?:\/\//i.test(rawUrl) &&
    !rawUrl.includes('YOUR_PROJECT') &&
    !rawAnonKey.includes('YOUR_')
);

export const supabase: SupabaseClient | null = isSupabaseClientConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export async function getSupabaseAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signInAdminWithGoogle(): Promise<void> {
  if (!supabase) {
    throw new Error('SUPABASE_NOT_CONFIGURED');
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/admin`,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) throw error;
}

export async function signInAdminWithEmail(
  email: string,
  password: string
): Promise<{ user: User | null; session: Session | null }> {
  if (!supabase) {
    throw new Error('SUPABASE_NOT_CONFIGURED');
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return { user: data.user, session: data.session };
}

export async function signOutAdmin(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}
