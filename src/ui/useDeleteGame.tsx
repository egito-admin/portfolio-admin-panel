/**
 * Deleting a game, after a confirmation pop-up: from the games list and from the
 * portfolio mock. Returns the pop-up to render and the function that asks, then deletes.
 */
import type { ReactNode } from 'react';
import { pageTitle } from '../content/mdx.ts';
import { pagePath } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { useConfirm } from './Confirm.tsx';

export function useDeleteGame(): [ReactNode, (slug: string) => Promise<void>] {
  const ws = useWorkspace();
  const [confirmDialog, confirm] = useConfirm();
  const ask = async (slug: string) => {
    const title = pageTitle(ws.textOf(pagePath(slug))) ?? slug;
    const yes = await confirm({
      title: `Delete ${title}?`,
      body: <p>Its page, cover, clip and pictures are deleted, and it leaves the game list. Once committed, it can be brought back from Deleted games.</p>,
      action: 'Delete game',
    });
    if (yes) await ws.deleteGame(slug);
  };
  return [confirmDialog, ask];
}
