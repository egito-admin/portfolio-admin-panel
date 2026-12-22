import { createClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config.ts';

/**
 * The one Supabase client. Sign-in happens on the page (GoogleButton.tsx), so there's never
 * a session to read from the address bar. The same project and sign-in as Wander, but the portfolio's roles live in their
 * own table, so being someone in one grants nothing in the other.
 */
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { detectSessionInUrl: false, persistSession: true },
});
