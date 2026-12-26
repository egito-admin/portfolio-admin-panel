/**
 * Keeps something on the screen up to date. The database says on the "posts" channel, which
 * every open panel is on, that something changed (portfolio_live.sql in egito-backend), by
 * name alone. Whoever shows it reads it again.
 */
import { useEffect, useRef } from 'react';
import { enter } from './channel.ts';

/**
 * notes: a game's comments. people: who has a role or asks for one. words: the lists of words
 * to avoid. context: the career context. claude: what someone asked Claude to edit. site: a
 * commit to the draft, or a publish. search: where new jobs come from, which ones count, and who hears of them.
 */
export type News = 'notes' | 'people' | 'words' | 'context' | 'claude' | 'site' | 'search' | 'jobs';

/** How often to read while the channel is down, and nothing tells about changes. */
const ASK = 30_000;
/** Several changes in a row are read once. */
const TOGETHER = 300;

/** Calls `read` after each change, except the ones `matters` says no to. The first read, when the page opens, isn't made here. */
export function useNews(news: News, read: () => void, matters: (about: Record<string, unknown>) => boolean = () => true) {
  const latest = useRef({ read, matters });
  latest.current = { read, matters };
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => void (timer ??= setTimeout(() => ((timer = undefined), latest.current.read()), TOGETHER));
    // A channel that was up all along missed nothing. One that comes up later may have.
    let entered = false;
    const seat = enter('posts', { onMessage: (event, about) => void (event === news && latest.current.matters(about) && soon()), onUp: () => void (entered && soon()) });
    entered = true;
    const asking = setInterval(() => !seat.isUp() && !document.hidden && soon(), ASK);
    return () => {
      clearInterval(asking);
      clearTimeout(timer);
      seat.leave();
    };
  }, [news]);
}
