import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth.tsx';
import { GOOGLE_SIGN_IN_CLIENT_ID } from '../config.ts';
import { createNonce, loadGoogle } from '../googleSignIn.ts';

/**
 * Google's own sign-in button (https://developers.google.com/identity/gsi/web). Google
 * signs the person in for this page and hands it a token, which Supabase turns into a
 * session. Going through Supabase's redirect instead would make Google's page name the
 * Supabase project's address, not this site's.
 */
export function GoogleButton() {
  const { signIn } = useAuth();
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  // Counts refused sign-ins, since each new try needs a new nonce.
  const [refused, setRefused] = useState(0);

  useEffect(() => {
    let current = true;
    const show = async () => {
      const [nonce] = await Promise.all([createNonce(), loadGoogle()]);
      if (!current || !box.current) return;
      const { id } = window.google!.accounts;
      id.initialize({
        client_id: GOOGLE_SIGN_IN_CLIENT_ID,
        nonce: nonce.hashed,
        callback: async ({ credential }) => {
          if (!(await signIn({ token: credential, nonce: nonce.raw })) && current) setRefused((count) => count + 1);
        },
      });
      id.renderButton(box.current, { theme: 'filled_blue', size: 'large' });
    };
    show().catch((failure: Error) => current && setError(failure.message));
    return () => {
      current = false;
    };
  }, [signIn, refused]);

  return error ? <p className="error">{error}</p> : <div ref={box} className="google-button" />;
}
