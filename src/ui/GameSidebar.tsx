/** The games in the site's order, on the left of an open one, to go from one to another. */
import { useState, type MouseEvent } from 'react';
import { pageTitle } from '../content/mdx.ts';
import { gameOf, pagePath } from '../content/paths.ts';
import { columnOf } from '../content/review.ts';
import { useNoteCounts } from '../postNotes.ts';
import { useWorkspace } from '../workspace.tsx';
import { CommentCount } from './CommentCount.tsx';
import { Sidebar, useSidebar } from './Sidebar.tsx';

const STATE = { editing: 'Has changes', review: 'In review', approved: 'Approved, waiting to be published', live: 'Going live' } as const;

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** `slug` is the open game. */
export function GameSidebar({ slug }: { slug: string }) {
  const { order, textOf, changes } = useWorkspace();
  const { picked } = useSidebar('games');
  const noteCounts = useNoteCounts();
  const [search, setSearch] = useState('');
  const games = order().map((game) => ({ game, title: pageTitle(textOf(pagePath(game))) ?? game, saved: changes.filter((change) => gameOf(change.path) === game) }));
  const shown = games.filter(({ game, title }) => plain(`${title} ${game}`).includes(plain(search.trim())));

  const pick = (event: MouseEvent<HTMLAnchorElement>) => {
    picked();
    // A new tab or window is the browser's own.
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    // In place of the open game, so the Back arrow still leaves the editor.
    window.location.replace(event.currentTarget.href);
  };

  return (
    <Sidebar
      list="games"
      title="Games"
      action={
        <button type="button" className="small" onClick={() => (picked(), (window.location.hash = '/games?new'))}>
          New game
        </button>
      }
    >
      <input type="search" aria-label="Search the games" placeholder="Search the games" value={search} onChange={(event) => setSearch(event.target.value)} />
      {shown.length > 0 ? (
        <ul className="sidebar-list">
          {shown.map(({ game, title, saved }) => {
            const state = saved.length > 0 && columnOf(saved);
            return (
              <li key={game}>
                <a className={`sidebar-row${game === slug ? ' on' : ''}`} aria-current={game === slug ? 'page' : undefined} href={`#/games/${game}`} onClick={pick}>
                  <span>{title}</span>
                  <CommentCount count={noteCounts[game]} />
                  {state && <span className={`sidebar-dot ${state}`} role="img" aria-label={STATE[state]} title={STATE[state]} />}
                </a>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="hint">No game matches.</p>
      )}
    </Sidebar>
  );
}
