import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://yxhllviostywckxoehgf.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_5K4DaWJe1oUU5zHqbHnMLA_W_NVEUgU';
const LEGACY_ORIGIN = 'https://petraplan-eight.vercel.app';
// Netlify supplies its stable site URL at build time; never use preview hosts as callbacks.
const HOSTED_ORIGIN = import.meta.env.VITE_PETRAPLAN_ORIGIN as string | undefined;

export const bridgeAuth = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

/**
 * Keep magic-link returns on one stable production domain. Deployment-specific
 * Vercel URLs are immutable snapshots and must not become the auth callback.
 * Local development keeps its local origin.
 */
export function bridgeAuthRedirectUrl(origin = window.location.origin): string {
  const parsed = new URL(origin);
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (isLocal) return new URL('/translator', parsed.origin).toString();
  const target = new URL(HOSTED_ORIGIN || LEGACY_ORIGIN);
  if (target.protocol !== 'https:' || target.origin !== (HOSTED_ORIGIN || LEGACY_ORIGIN)) {
    throw new Error('Ungültige PetraPlan-Anmeldeadresse.');
  }
  if (HOSTED_ORIGIN && parsed.origin !== target.origin) {
    throw new Error('Bitte öffne die stabile PetraPlan-Adresse für die Anmeldung.');
  }
  return new URL('/translator', target.origin).toString();
}

export async function currentAccessToken(): Promise<string | null> {
  const { data } = await bridgeAuth.auth.getSession();
  return data.session?.access_token ?? null;
}
