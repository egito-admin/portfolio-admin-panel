/** Signing out, once it's confirmed: of this browser, or of everything. The dialog goes outside of any pop-up, since pressing it closes those. */
import { useState, type ReactNode } from 'react';
import { useAuth } from '../auth.tsx';
import { disconnectClaude } from '../claude.ts';
import { supabase } from '../supabase.ts';
import { Modal } from './Modal.tsx';

/** Ends this browser's session last, so if a step fails the person is still here to try again. */
async function signOutEverywhere() {
  const end = async (scope: 'others' | 'local') => {
    const { error } = await supabase.auth.signOut({ scope });
    if (error) throw error;
  };
  await end('others');
  await disconnectClaude();
  await end('local');
}

export function useSignOut(): [ReactNode, () => void] {
  const [isOpen, setOpen] = useState(false);
  return [isOpen ? <SignOutDialog onClose={() => setOpen(false)} /> : null, () => setOpen(true)];
}

function SignOutDialog({ onClose }: { onClose: () => void }) {
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (leave: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await leave();
    } catch (failure) {
      setError(`That didn't finish: ${(failure as Error).message}`);
      setBusy(false);
    }
  };
  return (
    <Modal title="Sign out?" onClose={onClose}>
      <p>This signs you out of this browser. Your saved changes stay, and Claude and your other devices stay connected.</p>
      <p className="hint">
        <strong>Sign out everywhere</strong> also signs you out of the panel and Wander on every device, and disconnects Claude. Access that's already open can last up to an hour more.
      </p>
      {error && <p className="error">{error}</p>}
      <div className="row modal-actions">
        <button type="button" autoFocus onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="danger" disabled={busy} onClick={() => void run(signOutEverywhere)}>
          Sign out everywhere
        </button>
        <button type="button" className="danger-solid" disabled={busy} onClick={() => void run(signOut)}>
          Sign out
        </button>
      </div>
    </Modal>
  );
}
