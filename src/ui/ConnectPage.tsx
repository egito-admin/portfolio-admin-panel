/**
 * Where Supabase sends someone who adds the career connector to their Claude account: they
 * sign in here and allow it, and go back to Claude. The database decides what the connection
 * reaches, which is only the career context and what that person asks Claude to edit from the panel
 * (the context and Claude migrations in egito-backend).
 *
 * Supabase only knows the apps added in its dashboard. An app's name there is just text, so what
 * counts is where the access gets sent, and only Claude's own addresses can be allowed.
 */
import { useEffect, useState } from 'react';
import { useAuth } from '../auth.tsx';
import { isClaude } from '../content/connect.ts';
import { atLeast } from '../content/paths.ts';
import { supabase } from '../supabase.ts';
import { GoogleButton } from './GoogleButton.tsx';

const { oauth } = supabase.auth;

export function ConnectPage({ authorizationId }: { authorizationId: string }) {
  const { loading, session, role, error: signInError, signOut } = useAuth();
  const [sendsTo, setSendsTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const userId = session?.user.id;

  useEffect(() => {
    if (!userId) return;
    let current = true;
    oauth.getAuthorizationDetails(authorizationId).then(({ data, error: failure }) => {
      if (!current) return;
      if (failure) setError(failure.message);
      // Allowed before, so there's nothing to ask.
      else if ('redirect_url' in data) window.location.replace(data.redirect_url);
      else setSendsTo(data.redirect_uri);
    });
    return () => {
      current = false;
    };
  }, [authorizationId, userId]);

  /** Both answers send the browser back to the app that asked. */
  const answer = async (allow: boolean) => {
    setBusy(true);
    const { error: failure } = await (allow ? oauth.approveAuthorization(authorizationId) : oauth.denyAuthorization(authorizationId));
    if (failure) {
      setError(failure.message);
      setBusy(false);
    }
  };

  let body;
  if (loading) body = <p>Loading…</p>;
  else if (!session) {
    body = (
      <>
        <p>Sign in to connect Claude to the panel.</p>
        <GoogleButton />
        {signInError && <p className="error">{signInError}</p>}
      </>
    );
  } else if (error) body = <p className="error">{error}. Go back to Claude and connect again.</p>;
  else if (sendsTo === null) body = <p>Checking the request…</p>;
  else if (!isClaude(sendsTo)) body = <p className="error">This request would send your access to {sendsTo}, which isn't Claude. Close this page.</p>;
  else if (!atLeast(role, 'admin')) body = <p>You're signed in as {session.user.email}, and only the Owner and Admins can connect Claude.</p>;
  else {
    body = (
      <>
        <p>
          Claude will be able to read the career context and propose changes to it, as {session.user.email}. When you press Edit with Claude on a CV or a game, it can also edit that one, and its edits wait on the Changes page like yours.
        </p>
        <p>It can't approve or publish anything, or reach anything else here.</p>
        <div className="row">
          <button type="button" className="primary" disabled={busy} onClick={() => answer(true)}>
            Allow
          </button>
          <button type="button" disabled={busy} onClick={() => answer(false)}>
            Don't allow
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="gate">
      <h1>Connect Claude</h1>
      {body}
      {session && (
        <div className="row">
          <button type="button" onClick={signOut}>
            Use another account
          </button>
        </div>
      )}
    </div>
  );
}
