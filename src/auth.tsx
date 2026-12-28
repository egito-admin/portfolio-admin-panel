/**
 * Who is signed in, and their portfolio role. Sign-in goes through Supabase Auth with
 * Google, like Wander. The role comes from portfolio_members through Row Level Security,
 * never from anything the browser says, and a Wander admin with no portfolio row has none.
 */
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { myRole } from './api.ts';
import type { Role } from './content/paths.ts';
import type { GoogleCredential } from './googleSignIn.ts';
import { supabase } from './supabase.ts';

interface AuthState {
  loading: boolean;
  session: Session | null;
  role: Role | null;
  error: string | null;
  /** Starts a session from Google's button. False if Supabase refused it, with the reason in `error`. */
  signIn: (credential: GoogleCredential) => Promise<boolean>;
  /** Ends the session in this browser only. Claude's connector has a session of its own, which stays. */
  signOut: () => Promise<void>;
  refreshRole: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [starting, setStarting] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  /** Whose role was last looked up. Until it's the signed-in person's, having no role means nothing yet. */
  const [checked, setChecked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setStarting(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;
  const loading = starting || checked !== userId;

  const refreshRole = useCallback(async () => {
    try {
      setRole(await myRole());
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setChecked(userId);
    }
  }, [userId]);

  useEffect(() => {
    if (userId) refreshRole();
    else {
      setRole(null);
      setChecked(null);
    }
  }, [userId, refreshRole]);

  const signIn = useCallback(async ({ token, nonce }: GoogleCredential) => {
    const { error: failure } = await supabase.auth.signInWithIdToken({ provider: 'google', token, nonce });
    setError(failure?.message ?? null);
    return !failure;
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut({ scope: 'local' });
  }, []);

  const value = useMemo(() => ({ loading, session, role, error, signIn, signOut, refreshRole }), [loading, session, role, error, signIn, signOut, refreshRole]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const state = useContext(AuthContext);
  if (!state) throw new Error('useAuth needs an <AuthProvider> above it');
  return state;
}
