/** Signing out, once it's confirmed. The dialog goes outside of any pop-up, since pressing it closes those. */
import type { ReactNode } from 'react';
import { useAuth } from '../auth.tsx';
import { useConfirm } from './Confirm.tsx';

export function useSignOut(): [ReactNode, () => Promise<void>] {
  const { signOut } = useAuth();
  const [dialog, confirm] = useConfirm();
  const ask = async () => {
    if (await confirm({ title: 'Sign out?', body: 'Your saved changes stay. To come back, sign in with Google again.', action: 'Sign out' })) await signOut();
  };
  return [dialog, ask];
}
