/**
 * The games in the order the site shows them. Dragging a game (or its arrows) rewrites
 * order.json, the one list the site reads its order from. New games start from a title
 * and a cover, which is all the site needs to build one, or as a copy of another game,
 * pictures and clips included (Duplicate, duplicate.ts). The Hero toggles pick which games
 * play behind the name at the top of the homepage (hero.json).
 */
import { useEffect, useRef, useState } from 'react';
import { loadDeletions, restoreGame, type Deletion } from '../api.ts';
import { coverOf } from '../content/cover.ts';
import { duplicatePage } from '../content/duplicate.ts';
import { toWebp } from '../content/images.ts';
import { pageTitle } from '../content/mdx.ts';
import { GAMES_DIR, HERO_PATH, ORDER_PATH, SHARED, SLUG, gameOf, hoverClipPath, ownCoverPath, pagePath, slugFrom } from '../content/paths.ts';
import { useNoteCounts } from '../postNotes.ts';
import { useWorkspace } from '../workspace.tsx';
import { CommentCount } from './CommentCount.tsx';
import { useMenu } from './Menu.tsx';
import { BarActions } from './TopBar.tsx';
import { useCoverUrl } from './useCoverUrl.ts';
import { useDeleteGame } from './useDeleteGame.tsx';
import { useNarrow } from './useNarrow.ts';

/** Where the page opens, from the mock's pencils: the New game form, or the Hero toggles. */
export type GamesFocus = 'new' | 'hero';

export function GamesPage({ open, focus }: { open: (slug: string) => void; focus?: GamesFocus }) {
  const [confirmDialog, askDelete] = useDeleteGame();
  const [menu, menuOf] = useMenu();
  const isPhone = useNarrow();
  const ws = useWorkspace();
  const order = ws.order();
  const hero = ws.hero();
  const noteCounts = useNoteCounts();
  const [dragging, setDragging] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What opened the New game form: a game's Duplicate button (its slug), or the mock's new card (null). */
  const [from, setFrom] = useState<{ slug: string | null; count: number } | null>(focus === 'new' ? { slug: null, count: 1 } : null);
  const heroHint = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (focus !== 'hero' || !heroHint.current) return;
    heroHint.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    heroHint.current.classList.add('field-flash');
  }, [focus]);

  const toggleHero = (slug: string) =>
    ws.saveHero(hero.includes(slug) ? hero.filter((item) => item !== slug) : [...hero, slug]).catch((failure: Error) => setError(failure.message));

  const saveOrder = (next: string[]) => ws.saveOrder(next).catch((failure: Error) => setError(failure.message));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [slug] = next.splice(from, 1);
    next.splice(to, 0, slug);
    saveOrder(next);
  };

  const start = (slug: string | null) => setFrom((now) => ({ slug, count: (now?.count ?? 0) + 1 }));
  const canBeHero = (slug: string) => hero.includes(slug) || ws.heroReady.includes(slug);
  const deleteGame = (slug: string) => askDelete(slug).catch((failure: Error) => setError(failure.message));

  return (
    <div className="page">
      {confirmDialog}
      {menu}
      {isPhone && (
        <BarActions>
          <button type="button" className="primary" onClick={() => start(null)}>
            New game
          </button>
        </BarActions>
      )}
      <div className="page-head">
        <h1>Games</h1>
        <p>Top to bottom is the order on the site. {isPhone ? 'Move a game with its arrows.' : 'Drag a game, or use its arrows.'}</p>
        <p ref={heroHint} className="hint" hidden={!ws.exists(HERO_PATH)}>
          {isPhone ? 'The ⋯ menu' : '★ Hero'} picks the games whose clips play behind your name at the top of the homepage, in a shuffled order. A game needs its clip encoded first
          (src/config/hero.ts and <code>npm run hero:encode</code> in the site's repo).
        </p>
      </div>
      {error && <p className="error">{error}</p>}
      <ol className="game-list">
        {order.map((slug, index) => (
          <li
            key={slug}
            draggable
            className={dragging === index ? 'dragging' : ''}
            onDragStart={() => setDragging(index)}
            onDragEnd={() => setDragging(null)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => {
              if (dragging !== null) move(dragging, index);
              setDragging(null);
            }}
          >
            <span className="grip" aria-hidden="true">
              ⋮⋮
            </span>
            <Thumb slug={slug} />
            <button type="button" className="game-name" onClick={() => open(slug)}>
              <strong>
                {pageTitle(ws.textOf(pagePath(slug))) ?? slug} <CommentCount count={noteCounts[slug]} />
              </strong>
              <small>{slug}{ws.changes.some((change) => gameOf(change.path) === slug) ? ' · has saved changes' : ''}</small>
              {isPhone && hero.includes(slug) && <span className="badge info">★ Hero</span>}
            </button>
            <div className="block-actions">
              {/* Until the site has its hero list, an empty one would replace the hero's games with only the ones ticked here. */}
              {!isPhone && ws.exists(HERO_PATH) && <HeroToggle on={hero.includes(slug)} ready={ws.heroReady.includes(slug)} toggle={() => toggleHero(slug)} />}
              <button type="button" title="Move up" disabled={index === 0} onClick={() => move(index, index - 1)}>
                ↑
              </button>
              <button type="button" title="Move down" disabled={index === order.length - 1} onClick={() => move(index, index + 1)}>
                ↓
              </button>
              {isPhone ? (
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-label={`More for ${pageTitle(ws.textOf(pagePath(slug))) ?? slug}`}
                  onClick={menuOf(slug, () => [
                    ...(ws.exists(HERO_PATH) && canBeHero(slug) ? [{ label: hero.includes(slug) ? 'Take out of the hero' : 'Play in the hero', run: () => void toggleHero(slug) }] : []),
                    { label: 'Duplicate', run: () => start(slug) },
                    null,
                    { label: 'Delete', danger: true, run: () => void deleteGame(slug) },
                  ])}
                >
                  ⋯
                </button>
              ) : (
                <>
                  <button type="button" title="Start a new game from this one's layout" onClick={() => start(slug)}>
                    Duplicate
                  </button>
                  <button type="button" title="Delete" className="danger" onClick={() => deleteGame(slug)}>
                    Delete
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
      <NewGame order={order} saveOrder={saveOrder} open={open} from={from} startBlank={() => setFrom(null)} />
      <DeletedGames />
    </div>
  );
}

function HeroToggle({ on, ready, toggle }: { on: boolean; ready: boolean; toggle: () => void }) {
  const title = on ? 'Plays behind your name at the top. Click to take it out.' : ready ? 'Play its clip behind your name at the top' : "It has no hero clip yet. Encode one in the site's repo first.";
  return (
    <button type="button" className={on ? 'hero-toggle on' : 'hero-toggle'} aria-pressed={on} title={title} disabled={!on && !ready} onClick={toggle}>
      ★ Hero
    </button>
  );
}

/** Games deleted in a commit, which can come back as saved changes. */
function DeletedGames() {
  const ws = useWorkspace();
  const [list, setList] = useState<Deletion[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    loadDeletions().then(setList, (failure: Error) => setMessage(failure.message));
  }, [ws.content]);
  if (!list.length) return null;
  return (
    <details className="panel">
      <summary>Deleted games ({list.length})</summary>
      {message && <p className="hint">{message}</p>}
      <ul className="plain-list">
        {list.map((item) => (
          <li key={item.slug}>
            <span>
              {item.slug} <small>deleted {new Date(item.deletedAt).toLocaleDateString()}</small>
            </span>
            <button
              type="button"
              onClick={async () => {
                try {
                  await restoreGame(item.slug);
                  await ws.reload();
                  setMessage(`${item.slug} is back as saved changes. Commit to put it on the draft.`);
                } catch (failure) {
                  setMessage((failure as Error).message);
                }
              }}
            >
              Restore
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Thumb({ slug }: { slug: string }) {
  const { textOf, urlOf } = useWorkspace();
  const url = useCoverUrl(coverOf(textOf(pagePath(slug))), urlOf);
  return url ? <img className="thumb" src={url} alt="" loading="lazy" /> : <span className="thumb" />;
}

interface NewGameProps {
  order: string[];
  saveOrder: (order: string[]) => Promise<unknown>;
  open: (slug: string) => void;
  /** The game to copy, or null for a blank game, counted so the same button pressed again still brings the form into view. */
  from: { slug: string | null; count: number } | null;
  startBlank: () => void;
}

function NewGame({ order, saveOrder, open, from, startBlank }: NewGameProps) {
  const ws = useWorkspace();
  const panel = useRef<HTMLDetailsElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const source = from?.slug ? ws.textOf(pagePath(from.slug)) : undefined;
  const sourceTitle = from?.slug ? (pageTitle(source) ?? from.slug) : null;

  // Duplicate opens this form and brings it into view, ready for the new title.
  useEffect(() => {
    if (!from || !panel.current) return;
    panel.current.open = true;
    panel.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    titleInput.current?.focus({ preventScroll: true });
  }, [from]);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [cover, setCover] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finalSlug = slug || slugFrom(title);
  const taken = finalSlug && (finalSlug === SHARED || ws.exists(pagePath(finalSlug)));

  /** A copy keeps the source's cover unless a new one is picked. A new game needs one. */
  const sourceCover = coverOf(source);
  const needsCover = !sourceCover && !cover;

  /** One of the source game's files, downloaded to be saved under a new path. */
  const download = async (path: string) => {
    const url = await ws.urlOf(path);
    const response = url ? await fetch(url) : null;
    if (!response?.ok) throw new Error(`Couldn't download ${path.slice(GAMES_DIR.length + 1)} to copy it. Nothing was saved.`);
    return response.blob();
  };

  const create = async () => {
    setError(null);
    if (!title.trim() || !SLUG.test(finalSlug) || taken || needsCover) return;
    setBusy(true);
    try {
      let page = `---\ntitle: ${JSON.stringify(title.trim())}\nimg: ./${finalSlug}.webp\ntags: []\n---\n\n### The project\n\nWrite about the project here.\n`;
      if (from?.slug && source) {
        const copy = duplicatePage(source, title.trim(), from.slug, finalSlug);
        const files: [string, string][] = copy.media.map(([before, after]) => [`${GAMES_DIR}/${before}`, `${GAMES_DIR}/${after}`]);
        if (!cover) files.push([sourceCover!, ownCoverPath(finalSlug)]);
        if (ws.exists(hoverClipPath(from.slug))) files.push([hoverClipPath(from.slug), hoverClipPath(finalSlug)]);
        // Everything is downloaded before anything is saved, so a failed download leaves no half-copied game behind.
        const blobs = await Promise.all(files.map(([before]) => download(before)));
        // The repo only takes WebP pictures and MP4 clips.
        for (const [index, [, after]] of files.entries()) await ws.upload(after, blobs[index], after.endsWith('.mp4') ? 'video/mp4' : 'image/webp');
        page = copy.page;
      }
      if (cover) await ws.upload(ownCoverPath(finalSlug), await toWebp(cover), 'image/webp');
      await ws.saveText(pagePath(finalSlug), page);
      await saveOrder([finalSlug, ...order]);
      open(finalSlug);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <details ref={panel} className="panel new-game">
      <summary>{sourceTitle ? `New game, from ${sourceTitle}` : 'New game'}</summary>
      {sourceTitle && (
        <div className="duplicate-note">
          <p className="hint">
            A copy of the whole page, pictures and clips included, under the new title. Its files are copied into the new game's folder, so changing or deleting either game leaves the other alone.
          </p>
          <button type="button" className="small ghost" onClick={startBlank}>
            Start blank instead
          </button>
        </div>
      )}
      <label className="field">
        <span>Title</span>
        <input ref={titleInput} value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="field">
        <span>Address</span>
        <input value={finalSlug} onChange={(event) => setSlug(event.target.value)} placeholder="made from the title" />
        <small>The page will be /games/{finalSlug || '…'}/. Lowercase words joined by dashes.</small>
        {finalSlug && !SLUG.test(finalSlug) && <small className="warning">Only lowercase letters, numbers and dashes.</small>}
        {taken && <small className="warning">That address is taken already.</small>}
      </label>
      <label className="field">
        <span>Cover picture</span>
        <input type="file" accept="image/*" onChange={(event) => setCover(event.target.files?.[0] ?? null)} />
        <small>{sourceCover ? `Leave it empty to copy ${sourceTitle}'s cover.` : 'Every game needs one.'} It's converted to WebP, up to 1920px wide.</small>
      </label>
      {error && <p className="error">{error}</p>}
      <button type="button" className="primary" disabled={busy || !title.trim() || needsCover || !SLUG.test(finalSlug) || Boolean(taken)} onClick={create}>
        {busy ? 'Creating…' : 'Create game'}
      </button>
      <p className="hint">It goes first in the order. Move it after creating it.</p>
    </details>
  );
}
