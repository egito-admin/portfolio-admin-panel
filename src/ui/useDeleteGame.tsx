/**
 * Deleting a game, after a confirmation pop-up: from the games list and from the
 * portfolio mock. Returns the pop-up to render and the function that asks, then deletes.
 * A game whose pictures or clips others use stays, since the site wouldn't build without them.
 */
import type { ReactNode } from 'react';
import { mediaLibrary, usedByOthers } from '../content/media.ts';
import { pageTitle } from '../content/mdx.ts';
import { inGames, pagePath } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { useConfirm } from './Confirm.tsx';

export function useDeleteGame(): [ReactNode, (slug: string) => Promise<void>] {
  const ws = useWorkspace();
  const [confirmDialog, confirm] = useConfirm();
  const ask = async (slug: string) => {
    const titleOf = (of: string) => pageTitle(ws.textOf(pagePath(of))) ?? of;
    const title = titleOf(slug);
    const used = ws.content ? usedByOthers(mediaLibrary(ws.content, ws.changes), slug) : [];
    if (used.length) throw new Error(`${title} can't be deleted while other games use its files: ${used.map(({ path, user }) => `${inGames(path)} in ${titleOf(user)}`).join(', ')}. Change those games and commit that first.`);
    const yes = await confirm({
      title: `Delete ${title}?`,
      body: <p>Its page, cover, clip and pictures are deleted, and it leaves the game list. Once committed, it can be brought back from Deleted games.</p>,
      action: 'Delete game',
    });
    if (yes) await ws.deleteGame(slug);
  };
  return [confirmDialog, ask];
}
