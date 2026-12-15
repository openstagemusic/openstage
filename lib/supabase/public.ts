import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./env";

/**
 * Client Supabase **senza cookie**, per le letture pubbliche.
 *
 * Le pagine pubbliche leggono solo dati pubblici, e la RLS li lascia leggere
 * anche a un visitatore anonimo: qui non serve la sessione. Il vantaggio è che
 * questa funzione si può chiamare dentro `unstable_cache`, che non può toccare
 * `cookies()`.
 *
 * Non usarlo mai per dati privati: senza sessione la RLS vede un anonimo.
 */
export function createPublicClient() {
  return createSupabaseClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * True quando la richiesta porta un cookie di sessione Supabase.
 *
 * I nomi sono `sb-<project-ref>-auth-token` (a volte spezzati in `.0`, `.1`…).
 * Senza cookie non c'è nessuna sessione da rinnovare: chiamare `getUser()`
 * sarebbe solo un giro di rete in più su ogni pagina pubblica.
 */
export function hasSupabaseAuthCookie(cookies: { name: string }[]): boolean {
  return cookies.some(
    (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token")
  );
}
