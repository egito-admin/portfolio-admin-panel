/**
 * The panel's main page: the real portfolio in a frame, with the draft's content and the
 * saved changes laid over it, and editing controls on it. The site's own script does the
 * laying over (scripts/panel-bridge.ts in the portfolio). This side says what to show,
 * and acts on the controls: a pencil opens the game or the site settings, a cross
 * deletes a game after a confirmation, and dropping a card saves the new order.
 *
 * The frame is another origin (the live site, or the portfolio's dev server locally), so
 * the two only talk through messages, and each checks where a message came from.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth.tsx';
import { SITE_ORIGIN } from '../config.ts';
import { mergeOrder, mockState } from '../content/mockState.ts';
import { atLeast, coverPath, pagePath, SITE_PATH, THEME_PATH } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { SiteSettings } from './SitePage.tsx';
import { BarActions } from './TopBar.tsx';
import { useDeleteGame } from './useDeleteGame.tsx';

/** How long a page in the frame gets to say hello before the mock says the site lacks its script. */
const HELLO_WAIT = 6000;

export function MockPage({ openGame }: { openGame: (slug: string) => void }) {
  const ws = useWorkspace();
  const { role } = useAuth();
  const frame = useRef<HTMLIFrameElement>(null);
  const [path, setPath] = useState<string | null>(null);
  const [silent, setSilent] = useState(false);
  /** When the page in the frame last said hello, to tell a page without the bridge from a slow one. */
  const lastHello = useRef(0);
  const [drawer, setDrawer] = useState<{ info: boolean } | null>(null);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [deleteDialog, askDelete] = useDeleteGame();
  const canSite = atLeast(role, 'admin');
  const order = ws.order();

  // Pictures for covers replaced but not committed, or for games the site has no card for
  // yet: the built ones on the page are the old ones, or none.
  useEffect(() => {
    let cancelled = false;
    const wanted = order.filter((slug) => ws.changeOf(coverPath(slug))?.kind === 'file' || ws.branchText(pagePath(slug)) === undefined);
    Promise.all(wanted.map(async (slug) => [slug, await ws.urlOf(coverPath(slug))] as const)).then((pairs) => {
      if (!cancelled) setCovers(Object.fromEntries(pairs.filter((pair): pair is readonly [string, string] => Boolean(pair[1]))));
    });
    return () => {
      cancelled = true;
    };
    // order is a new array each render, so it's compared by its text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.join(), ws.changes, ws.content]);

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
  const latest = useRef({ state, order, post, askDelete, openGame, canSite });
  latest.current = { state, order, post, askDelete, openGame, canSite };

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
        lastHello.current = Date.now();
        setPath(typeof message.path === 'string' ? message.path : '/');
        setSilent(false);
        now.post();
      } else if (message.type === 'site:edit') {
        if (typeof message.slug === 'string') now.openGame(message.slug);
        else if (now.canSite) setDrawer({ info: true });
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

  /**
   * Each page the frame loads says hello close to its load, or the site doesn't have the
   * bridge yet. Close on either side: the live site's scripts run before its load event,
   * so its hello comes first, while the dev server's often comes after.
   */
  const onLoad = () => {
    const loadedAt = Date.now();
    window.setTimeout(() => {
      if (Math.abs(lastHello.current - loadedAt) > HELLO_WAIT) setSilent(true);
    }, HELLO_WAIT);
  };

  return (
    <div className="mock">
      {deleteDialog}
      {/* In the panel's own bar, not a second bar under it. */}
      <BarActions>
        {canSite && (
          <button type="button" className={drawer ? 'on' : ''} aria-pressed={Boolean(drawer)} onClick={() => setDrawer(drawer ? null : { info: false })}>
            Site settings
          </button>
        )}
        <button type="button" className="help-button" aria-label="How the mock works" title="Drag a game to move it. ✎ edits, ✕ deletes. Changes save like any other edit, and reach the site when someone commits.">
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
            <SiteSettings key={drawer.info ? 'info' : 'all'} openInfo={drawer.info} />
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
