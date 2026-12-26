/**
 * The panel's main page: the real portfolio in a frame, with the draft's content and the
 * saved changes laid over it, and editing controls on it. The site's own script does the
 * laying over (scripts/panel-bridge.ts in the portfolio). This side says what to show,
 * and acts on the controls: a pencil opens the game, the site settings or the hero's
 * games, a cross deletes a game after a confirmation, dropping a card saves the new
 * order, and the card at the end of the grid adds a game.
 *
 * The frame is another origin (the live site, or the portfolio's dev server locally), so
 * the two only talk through messages, and each checks where a message came from.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth.tsx';
import { SITE_ORIGIN } from '../config.ts';
import { coverOf } from '../content/cover.ts';
import { mergeOrder, mockState, staleCovers } from '../content/mockState.ts';
import { draftStatus } from '../api.ts';
import { useNews } from '../news.ts';
import { atLeast, pagePath, SITE_PATH, THEME_PATH } from '../content/paths.ts';
import type { GamesFocus } from './GamesPage.tsx';
import { useWorkspace } from '../workspace.tsx';
import { SiteSettings } from './SitePage.tsx';
import { BarActions } from './TopBar.tsx';
import { HelloMatcher } from '../content/hello.ts';
import { GameDialog } from './GameDialog.tsx';
import { useDeleteGame } from './useDeleteGame.tsx';

/** How long a page in the frame gets to say hello after its load event before the mock says the site lacks its script. */
const HELLO_WAIT = 6000;

export function MockPage({ openGame, openGames }: { openGame: (slug: string) => void; openGames: (focus: GamesFocus) => void }) {
  const ws = useWorkspace();
  const { role } = useAuth();
  const frame = useRef<HTMLIFrameElement>(null);
  const [path, setPath] = useState<string | null>(null);
  const [silent, setSilent] = useState(false);
  const hello = useRef(new HelloMatcher());
  /** The Site settings drawer, and the field a pencil asked for, counted so the same pencil twice flashes twice. */
  const [drawer, setDrawer] = useState<{ focus?: string; count: number } | null>(null);
  const [covers, setCovers] = useState<Record<string, string>>({});
  /** The game shown over the mock with its saved changes, from a click on it in the site (site:open). */
  const [shown, setShown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteDialog, askDelete] = useDeleteGame();
  const canSite = atLeast(role, 'admin');
  const order = ws.order();
  /** Files the draft has and the live site doesn't yet, so the frame's built ones are old. */
  const [unpublished, setUnpublished] = useState<string[]>([]);

  const lookAtDraft = useCallback(
    () =>
      void draftStatus().then(
        (status) => setUnpublished(status.draft ? status.files.map((file) => file.path) : []),
        () => setUnpublished([]),
      ),
    [],
  );
  useEffect(lookAtDraft, [lookAtDraft, ws.content]);
  useNews('site', lookAtDraft);

  // Pictures for the covers the page in the frame has old or none of.
  useEffect(() => {
    let cancelled = false;
    const now = (slug: string) => coverOf(ws.textOf(pagePath(slug)));
    const wanted = staleCovers(order, {
      now,
      built: (slug) => coverOf(ws.branchText(pagePath(slug))),
      replaced: (path) => ws.changeOf(path)?.kind === 'file',
      unpublished,
    });
    Promise.all(wanted.map(async (slug) => [slug, await ws.urlOf(now(slug)!)] as const)).then((pairs) => {
      if (!cancelled) setCovers(Object.fromEntries(pairs.filter((pair): pair is readonly [string, string] => Boolean(pair[1]))));
    });
    return () => {
      cancelled = true;
    };
    // order is a new array each render, so it's compared by its text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.join(), ws.changes, ws.content, unpublished]);

  const state = useMemo(
    () =>
      mockState({
        themeJson: ws.textOf(THEME_PATH),
        siteJson: ws.textOf(SITE_PATH),
        pages: Object.fromEntries(order.map((slug) => [slug, ws.textOf(pagePath(slug))])),
        order,
        covers,
        can: { games: true, site: canSite },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ws.textOf, order.join(), covers, canSite],
  );

  const post = () => frame.current?.contentWindow?.postMessage({ type: 'panel:state', state: latest.current.state }, SITE_ORIGIN);
  const latest = useRef({ state, order, post, askDelete, openGame, openGames, canSite });
  latest.current = { state, order, post, askDelete, openGame, openGames, canSite };

  // Every change to what the mock shows goes to the page in the frame at once.
  useEffect(() => {
    if (path !== null) post();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, path]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== SITE_ORIGIN || event.source !== frame.current?.contentWindow) return;
      const message = event.data as { type?: string; path?: string; slug?: string; field?: string; order?: unknown };
      const now = latest.current;
      if (message.type === 'site:hello') {
        hello.current.hello();
        setPath(typeof message.path === 'string' ? message.path : '/');
        setSilent(false);
        now.post();
        // A game's own page in the frame has the post as it was built, so the panel shows its saved version over it.
        const game = typeof message.path === 'string' ? /^\/games\/([a-z0-9-]+)\/?$/.exec(message.path)?.[1] : undefined;
        if (game) setShown(game);
      } else if (message.type === 'site:open' && typeof message.slug === 'string') {
        setShown(message.slug);
      } else if (message.type === 'site:new') {
        now.openGames('new');
      } else if (message.type === 'site:edit') {
        if (typeof message.slug === 'string') now.openGame(message.slug);
        // The hero's games are any member's to pick, like the order.
        else if (message.field === 'hero') now.openGames('hero');
        else if (now.canSite) setDrawer((open) => ({ focus: typeof message.field === 'string' ? message.field : undefined, count: (open?.count ?? 0) + 1 }));
      } else if (message.type === 'site:delete' && typeof message.slug === 'string') {
        now.askDelete(message.slug).catch((failure: Error) => setError(failure.message));
      } else if (message.type === 'site:reorder' && Array.isArray(message.order)) {
        const next = mergeOrder(message.order.filter((slug): slug is string => typeof slug === 'string'), now.order);
        if (next.join() !== now.order.join()) ws.saveOrder(next).catch((failure: Error) => setError(failure.message));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [ws]);

  /** Each page the frame loads says hello, or the site doesn't have the bridge yet. */
  const onLoad = () => {
    const load = hello.current.load();
    if (load !== null) window.setTimeout(() => hello.current.silent(load) && setSilent(true), HELLO_WAIT);
  };

  return (
    <div className="mock">
      {deleteDialog}
      {shown && <GameDialog key={shown} slug={shown} onClose={() => setShown(null)} onEdit={() => openGame(shown)} />}
      {/* In the panel's own bar, not a second bar under it. */}
      <BarActions>
        {canSite && (
          <button type="button" className={drawer ? 'on' : ''} aria-pressed={Boolean(drawer)} onClick={() => setDrawer(drawer ? null : { count: 0 })}>
            Site settings
          </button>
        )}
        <button type="button" className="help-button" aria-label="How the mock works" title="Drag a game to move it (on a touch screen, hold it first). ✎ edits, ✕ deletes, + adds a game. Changes save like any other edit, and reach the site when someone commits.">
          ?
        </button>
      </BarActions>
      {silent && (
        <p className="banner-warning">
          This page of the site doesn't have the mock's script yet, so it shows the published site with nothing laid over it. The script arrives with the next publish.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <div className="mock-body">
        {drawer && (
          <aside className="mock-drawer" aria-label="Site settings">
            <header>
              <strong>Site settings</strong>
              <button type="button" className="close" aria-label="Close" onClick={() => setDrawer(null)}>
                ✕
              </button>
            </header>
            <SiteSettings focus={drawer.focus} flash={drawer.count} />
          </aside>
        )}
        <iframe
          ref={frame}
          className="mock-frame"
          title="The portfolio, with the draft and the saved changes"
          src={`${SITE_ORIGIN}/`}
          onLoad={onLoad}
          // The site keeps its scripts and its own links, but can't take over the panel's
          // tab or open anything but a new tab.
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms"
        />
      </div>
    </div>
  );
}
