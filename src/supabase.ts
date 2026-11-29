import { createClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config.ts';

/**
 * The one Supabase client. PKCE: after Google, Supabase sends the browser back with a
 * one-time code that supabase-js exchanges for a session, so no token sits in the address
 * bar. The same project and sign-in as Wander, but the portfolio's roles live in their
 * own table, so being someone in one grants nothing in the other.
 */
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true },
});
