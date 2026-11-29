/**
 * The games in the order the site shows them. Dragging a game (or its arrows) rewrites
 * order.json, the one list the site reads its order from. New games start from a title
 * and a cover, which is all the site needs to build one.
 */
import { useEffect, useState } from 'react';
import { loadDeletions, restoreGame, type Deletion } from '../api.ts';
import { toWebp } from '../content/images.ts';
import { pageTitle } from '../content/mdx.ts';
import { GAMES_DIR, ORDER_PATH, SLUG, coverPath, gameOf, pagePath, slugFrom } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { useConfirm } from './Confirm.tsx';

const formatOrder = (order: string[]) => `${JSON.stringify(order, null, 2)}\n`;

export function GamesPage({ open }: { open: (slug: string) => void }) {
  const [confirmDialog, confirm] = useConfirm();
  const ws = useWorkspace();
  const order = ws.order();
  const [dragging, setDragging] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saveOrder = (next: string[]) => ws.saveText(ORDER_PATH, formatOrder(next)).catch((failure: Error) => setError(failure.message));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [slug] = next.splice(from, 1);
    next.splice(to, 0, slug);
    saveOrder(next);
  };

  const deleteGame = async (slug: string) => {
    const title = pageTitle(ws.textOf(pagePath(slug))) ?? slug;
    const yes = await confirm({
      title: `Delete ${title}?`,
      body: <p>Its page, cover, clip and pictures are deleted, and it leaves the game list. Once committed, it can be brought back from Deleted games.</p>,
      action: 'Delete game',
    });
    if (!yes) return;
    const prefix = `${GAMES_DIR}/${slug}`;
    const paths = [...new Set([...(ws.content?.files ?? []), ...(ws.content?.media ?? []), ...ws.changes].map((file) => file.path))].filter(
      (path) => gameOf(path) === slug && (path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}/`)),
    );
    try {
      await ws.saveText(ORDER_PATH, formatOrder(order.filter((item) => item !== slug)));
      await ws.remove(paths);
    } catch (failure) {
      setError((failure as Error).message);
    }
  };

  return (
    <div className="page">
      {confirmDialog}
      <div className="page-head">
        <h1>Games</h1>
        <p>Top to bottom is the order on the site. Drag a game, or use its arrows.</p>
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
              <strong>{pageTitle(ws.textOf(pagePath(slug))) ?? slug}</strong>
              <small>{slug}{ws.changes.some((change) => gameOf(change.path) === slug) ? ' · has saved changes' : ''}</small>
            </button>
            <div className="block-actions">
              <button type="button" title="Move up" disabled={index === 0} onClick={() => move(index, index - 1)}>
                ↑
              </button>
              <button type="button" title="Move down" disabled={index === order.length - 1} onClick={() => move(index, index + 1)}>
                ↓
              </button>
              <button type="button" title="Delete" className="danger" onClick={() => deleteGame(slug)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ol>
      <NewGame order={order} saveOrder={saveOrder} open={open} />
      <DeletedGames />
    </div>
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
  const { urlOf, changes } = useWorkspace();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    urlOf(coverPath(slug)).then(setUrl);
  }, [slug, urlOf, changes]);
  return url ? <img className="thumb" src={url} alt="" loading="lazy" /> : <span className="thumb" />;
}

function NewGame({ order, saveOrder, open }: { order: string[]; saveOrder: (order: string[]) => Promise<unknown>; open: (slug: string) => void }) {
  const ws = useWorkspace();
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [cover, setCover] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finalSlug = slug || slugFrom(title);
  const taken = finalSlug && ws.exists(pagePath(finalSlug));

  const create = async () => {
    setError(null);
    if (!title.trim() || !SLUG.test(finalSlug) || taken || !cover) return;
    setBusy(true);
    try {
      await ws.upload(coverPath(finalSlug), await toWebp(cover), 'image/webp');
      const page = `---\ntitle: ${JSON.stringify(title.trim())}\nimg: ./${finalSlug}.webp\ntags: []\n---\n\n### The project\n\nWrite about the project here.\n`;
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
    <details className="panel new-game">
      <summary>New game</summary>
      <label className="field">
        <span>Title</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="field">
        <span>Address</span>
        <input value={finalSlug} onChange={(event) => setSlug(event.target.value)} placeholder="made from the title" />
        <small>The page will be /games/{finalSlug || '…'}/. Lowercase words joined by dashes.</small>
        {finalSlug && !SLUG.test(finalSlug) && <small className="warning">Only lowercase letters, numbers and dashes.</small>}
        {taken && <small className="warning">There's a game with that address already.</small>}
      </label>
      <label className="field">
        <span>Cover picture</span>
        <input type="file" accept="image/*" onChange={(event) => setCover(event.target.files?.[0] ?? null)} />
        <small>Every game needs one. It's converted to WebP, up to 1920px wide.</small>
      </label>
      {error && <p className="error">{error}</p>}
      <button type="button" className="primary" disabled={busy || !title.trim() || !cover || !SLUG.test(finalSlug) || Boolean(taken)} onClick={create}>
        {busy ? 'Creating…' : 'Create game'}
      </button>
      <p className="hint">It goes first in the order. Move it after creating it.</p>
    </details>
  );
}
