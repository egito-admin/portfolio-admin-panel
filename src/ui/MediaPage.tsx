/**
 * Every picture, clip and icon on the site, with what uses each one, in tabs:
 *
 * - Posts: the files in the games' folders (content/media.ts).
 * - Shared: files any post can use. A plain upload goes here.
 * - Site: the site's own files, like the header background and the tag logos. The site's
 *   build lists them (lib/site-media.ts in the portfolio). Its code names them, so they're
 *   only shown here.
 * - Icons: the Font Awesome icons in use, from the same list.
 * - Unused: the files from the first three that nothing uses.
 * - Heavy: the ones much bigger than the rest (isHeavy).
 * - Storage: everything kept on GitHub and in Supabase, the CVs included, and the space it
 *   takes (StorageTab.tsx). Only for the Owner and Admins.
 *
 * A post's or shared file nothing uses can be deleted, which is a saved change like any
 * other, and put back until it's committed. A used one has no Delete button, since the site
 * can't build without it. Any of them can be replaced under the same name, which changes it
 * everywhere it's used.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../auth.tsx';
import { HEAVY_CLIP_BYTES, HEAVY_PICTURE_BYTES } from '../config.ts';
import { coverOf } from '../content/cover.ts';
import { canPutBack, isClip, isHeavy, isUnused, mediaLibrary, sizeLabel, type MediaFile } from '../content/media.ts';
import { atLeast, BANNER_PATH, hoverClipPath, inGames, pagePath, SHARED } from '../content/paths.ts';
import type { SiteFile, SiteIcon } from '../content/schema.ts';
import { SITE_FOLDERS, siteFolder } from '../content/storage.ts';
import { useWorkspace } from '../workspace.tsx';
import { useConfirm } from './Confirm.tsx';
import { ListTools } from './ListTools.tsx';
import { StorageTab } from './StorageTab.tsx';
import { useFolderTitle } from './useFolderTitle.ts';
import { useMediaUpload } from './useMediaUpload.ts';
import { useMediaUrl } from './useMediaUrl.ts';
import { useNarrow } from './useNarrow.ts';
import { useUploadSizes } from './useUploadSizes.ts';

const TABS = ['Posts', 'Shared', 'Site', 'Icons', 'Unused', 'Heavy', 'Storage'] as const;
type Tab = (typeof TABS)[number];

const WAITING = { added: 'New, not committed', replaced: 'Replaced, not committed', deleted: 'Deleted, not committed' };

export function MediaPage({ start }: { start: Tab }) {
  const ws = useWorkspace();
  const { role } = useAuth();
  const [confirmDialog, confirm] = useConfirm();
  const [tab, setTab] = useState<Tab>(start);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const isPhone = useNarrow();
  const uploadSizes = useUploadSizes();
  const library = useMemo(() => (ws.content ? mediaLibrary(ws.content, ws.changes, uploadSizes) : []), [ws.content, ws.changes, uploadSizes]);
  const site = ws.schema?.media ?? [];
  const icons = ws.schema?.icons ?? [];

  const titleOf = useFolderTitle();
  const wanted = search.trim().toLowerCase();
  const matches = (...names: string[]) => names.some((name) => name.toLowerCase().includes(wanted));
  const found = {
    files: library.filter((file) => matches(inGames(file.path), titleOf(file.folder))),
    site: site.filter((file) => matches(file.path, ...file.usedBy)),
    icons: icons.filter((icon) => matches(icon.name, ...icon.usedBy)),
  };
  const posts = found.files.filter((file) => file.folder !== SHARED);
  const shared = found.files.filter((file) => file.folder === SHARED);
  const siteUnused = found.site.filter((file) => file.usedBy.length === 0);
  // A deletion is on its way out, so its size doesn't matter anymore.
  const heavy = found.files.filter((file) => file.waiting !== 'deleted' && isHeavy(file));
  const siteHeavy = found.site.filter(isHeavy);
  const count: Record<Exclude<Tab, 'Storage'>, number> = {
    Posts: posts.length,
    Shared: shared.length,
    Site: found.site.length,
    Icons: found.icons.length,
    Unused: found.files.filter(isUnused).length + siteUnused.length,
    Heavy: heavy.length + siteHeavy.length,
  };

  const tabs = TABS.filter((name) => name !== 'Storage' || atLeast(role, 'admin')).map((id) => ({ id, label: id, count: id === 'Storage' ? undefined : count[id] }));

  const order = ws.order();
  const place = (folder: string) => (order.includes(folder) ? order.indexOf(folder) : order.length);
  /** Files under a heading per folder, in the site's order of games, with the shared ones last. */
  const byFolder = (files: MediaFile[]) =>
    [...new Set(files.map((file) => file.folder))].sort((a, b) => place(a) - place(b)).map((folder) => ({ folder, files: files.filter((file) => file.folder === folder) }));

  const remove = async (file: MediaFile) => {
    const yes = await confirm({
      title: `Delete ${inGames(file.path)}?`,
      body: <p>{file.waiting === 'added' ? "It was never committed, so it can't be brought back." : 'No game uses it. You can put it back from here until the change is committed.'}</p>,
      action: 'Delete file',
    });
    if (yes) await ws.remove([file.path]);
  };
  const failed = (failure: Error) => setError(failure.message);
  const card = (file: MediaFile) => (
    <FileCard
      key={file.path}
      file={file}
      titleOf={titleOf}
      remove={() => remove(file).catch(failed)}
      putBack={canPutBack(file, ws.exists) || file.waiting === 'replaced' ? () => ws.discard(ws.changeOf(file.path)!).catch(failed) : undefined}
    />
  );

  /** What an empty tab says. */
  const none = (message: string) => <p className="empty">{wanted ? `Nothing here matches "${search.trim()}".` : message}</p>;
  const notListed = "The draft hasn't been built with this list yet. It shows up after its next build.";

  return (
    <div className="page">
      {confirmDialog}
      <div className="page-head">
        <h1>Media</h1>
        <p>Every picture, clip and icon on the site, and what uses each one. Upload to a game or to Shared, then pick the file with "+ Picture or clip" in a write-up.</p>
      </div>
      {isPhone ? (
        <ListTools label="Search the media" text={search} onText={setSearch} groups={[{ label: 'Show', options: tabs, chosen: tab, usual: 'Posts', onChoose: (id: Tab) => setTab(id) }]} />
      ) : (
        <div className="media-bar">
          <div className="media-filter" role="group" aria-label="Which files to show">
            {tabs.map(({ id, count }) => (
              <button key={id} type="button" className={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>
                {id}
                {count !== undefined && ` (${count})`}
              </button>
            ))}
          </div>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name or use" aria-label="Search the media" />
        </div>
      )}
      {error && <p className="error">{error}</p>}

      {tab === 'Posts' &&
        (posts.length === 0
          ? none('No pictures or clips yet.')
          : byFolder(posts).map(({ folder, files }) => (
              <section key={folder}>
                <FolderHead folder={folder} title={titleOf(folder)} />
                <ul className="media-grid">{files.map(card)}</ul>
              </section>
            )))}

      {tab === 'Shared' && (
        <section>
          <FolderHead folder={SHARED} title="Shared" />
          <p className="hint">Files any post can use. They're listed under Shared in every write-up's picture menu.</p>
          {shared.length === 0 ? none('No shared files yet. Upload one to start.') : <ul className="media-grid">{shared.map(card)}</ul>}
        </section>
      )}

      {tab === 'Site' &&
        (found.site.length === 0
          ? none(notListed)
          : SITE_FOLDERS.map(({ folder, title }) => ({ folder, title, files: found.site.filter((file) => siteFolder(file.path) === folder) }))
              .filter(({ files }) => files.length)
              .map(({ folder, title, files }) => (
                <section key={folder}>
                  <div className="media-head">
                    <h2>{title}</h2>
                    <small>{folder}/</small>
                  </div>
                  <SiteGrid files={files} />
                </section>
              )))}

      {tab === 'Icons' &&
        (found.icons.length === 0 ? (
          none(notListed)
        ) : (
          <>
            <p className="hint">
              The site draws these from{' '}
              <a href="https://fontawesome.com/search?ic=free" target="_blank" rel="noreferrer">
                Font Awesome's free set
              </a>
              , by name.
            </p>
            <IconGrid icons={found.icons} />
          </>
        ))}

      {tab === 'Unused' && (
        <>
          {/* A deletion stays listed, so its Put back button doesn't vanish with it. */}
          {byFolder(found.files.filter((file) => isUnused(file) || file.waiting === 'deleted')).map(({ folder, files }) => (
            <section key={folder}>
              <div className="media-head">
                <h2>{titleOf(folder)}</h2>
              </div>
              <ul className="media-grid">{files.map(card)}</ul>
            </section>
          ))}
          {siteUnused.length > 0 && (
            <section>
              <div className="media-head">
                <h2>Site</h2>
              </div>
              <p className="hint">These sit with the site's code, so they're deleted in its repo, not here.</p>
              <SiteGrid files={siteUnused} />
            </section>
          )}
          {count.Unused === 0 && none('Everything is in use.')}
        </>
      )}

      {tab === 'Storage' && <StorageTab search={search} titleOf={titleOf} />}

      {tab === 'Heavy' && (
        <>
          <p className="hint">
            Pictures over {sizeLabel(HEAVY_PICTURE_BYTES)} and clips over {sizeLabel(HEAVY_CLIP_BYTES)}. Clips matter most, since visitors download them as they are. The site makes smaller copies of the pictures.
          </p>
          {byFolder(heavy).map(({ folder, files }) => (
            <section key={folder}>
              <div className="media-head">
                <h2>{titleOf(folder)}</h2>
              </div>
              <ul className="media-grid">{files.map(card)}</ul>
            </section>
          ))}
          {siteHeavy.length > 0 && (
            <section>
              <div className="media-head">
                <h2>Site</h2>
              </div>
              <p className="hint">These sit with the site's code, so they're made smaller in its repo, not here.</p>
              <SiteGrid files={siteHeavy} />
            </section>
          )}
          {count.Heavy === 0 && none('Nothing is heavy.')}
        </>
      )}
    </div>
  );
}

interface UploadButtonProps {
  /** What it does, for screen readers and on hover. */
  label: string;
  text: string;
  /** What it's doing right now, shown in place of `text`. */
  busy: string | null;
  accept: string;
  multiple?: boolean;
  pick: (files: File[]) => void;
}

function UploadButton({ label, text, busy, accept, multiple, pick }: UploadButtonProps) {
  return (
    <label className="upload" title={label}>
      <input
        type="file"
        multiple={multiple}
        accept={accept}
        aria-label={label}
        disabled={Boolean(busy)}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Emptied, so picking the same file again still counts as a change.
          event.target.value = '';
          if (files.length) pick(files);
        }}
      />
      <span>{busy ?? text}</span>
    </label>
  );
}

/** A folder's title and its Upload button. A game being deleted has no button, since nothing could use the file. */
function FolderHead({ folder, title }: { folder: string; title: string }) {
  const { exists } = useWorkspace();
  const { busy, errors, send } = useMediaUpload(folder);
  return (
    <>
      <div className="media-head">
        <h2>{title}</h2>
        {(folder === SHARED || exists(pagePath(folder))) && (
          <UploadButton label={`Upload to ${title}`} text="Upload…" busy={busy} accept="image/*,video/mp4" multiple pick={send} />
        )}
      </div>
      {errors.map((error) => (
        <p key={error} className="error">
          {error}
        </p>
      ))}
    </>
  );
}

interface CardProps {
  path: string;
  size: number | undefined;
  /** What else goes on the line under the name: what it is, its saved change. */
  about?: (string | null | undefined)[];
  /** What uses it, or null for nothing. */
  uses: ReactNode;
  state?: 'unused' | 'deleted';
  children?: ReactNode;
}

function Card({ path, size, about = [], uses, state, children }: CardProps) {
  const url = useMediaUrl(path);
  const name = path.split('/').pop()!;

  return (
    <li className={`media-card ${state ?? ''}`}>
      {!url ? (
        <span className="media-view" />
      ) : isClip(name) ? (
        <video className="media-view" src={url} controls muted playsInline preload="metadata" />
      ) : (
        <a href={url} target="_blank" rel="noreferrer" title="Open it full size">
          <img className="media-view" src={url} alt={name} loading="lazy" />
        </a>
      )}
      <strong title={path}>{name}</strong>
      <small>{[size === undefined ? null : sizeLabel(size), ...about].filter(Boolean).join(' · ')}</small>
      {isHeavy({ path, size }) && <small className="warning">Heavy {isClip(path) ? 'clip' : 'picture'}</small>}
      {uses && <small className={state === 'unused' ? 'warning' : ''}>{uses}</small>}
      {children}
    </li>
  );
}

/** What a game's file is for, when it's more than a picture or clip in a write-up. */
const roleOf = (file: MediaFile, textOf: (path: string) => string | undefined) => (file.usedBy.some((slug) => coverOf(textOf(pagePath(slug))) === file.path) ? 'Cover' : file.path === hoverClipPath(file.folder) ? 'Hover clip' : null);

interface FileCardProps {
  file: MediaFile;
  titleOf: (folder: string) => string;
  remove: () => void;
  /** Takes the deletion or the replacement back. Left out when there's none, or when the whole game is being deleted. */
  putBack?: () => void;
}

/** A post's or shared file. */
function FileCard({ file, titleOf, remove, putBack }: FileCardProps) {
  const { textOf } = useWorkspace();
  const { busy, errors, replace } = useMediaUpload(file.folder);
  const unused = isUnused(file);
  const uses =
    file.waiting === 'deleted'
      ? null
      : unused
        ? 'Not used by any game'
        : file.usedBy.map((slug, index) => (
            <span key={slug}>
              {index === 0 ? 'Used in ' : ', '}
              <a href={`#/games/${slug}`}>{titleOf(slug)}</a>
            </span>
          ));
  return (
    <Card
      path={file.path}
      size={file.size}
      about={[roleOf(file, textOf), file.waiting && WAITING[file.waiting]]}
      uses={uses}
      state={unused ? 'unused' : file.waiting === 'deleted' ? 'deleted' : undefined}
    >
      <div className="media-actions">
        {file.waiting !== 'deleted' && (
          <UploadButton label={`Replace ${inGames(file.path)} everywhere it's used`} text="Replace…" busy={busy} accept={isClip(file.path) ? 'video/mp4' : 'image/*'} pick={([next]) => replace(file.path, next)} />
        )}
        {putBack && (
          <button type="button" className="small" disabled={Boolean(busy)} onClick={putBack}>
            {file.waiting === 'replaced' ? 'Undo replace' : 'Put back'}
          </button>
        )}
        {unused && (
          <button type="button" className="small danger" disabled={Boolean(busy)} onClick={remove}>
            Delete
          </button>
        )}
      </div>
      {errors.map((error) => (
        <small key={error} className="error">
          {error}
        </small>
      ))}
    </Card>
  );
}

function SiteGrid({ files }: { files: SiteFile[] }) {
  const { role } = useAuth();
  return (
    <ul className="media-grid">
      {files.map((file) => (
        <Card
          key={file.path}
          path={file.path}
          size={file.size}
          uses={file.usedBy.length ? `Used by ${file.usedBy.join(', ')}` : 'Not used by the site'}
          state={file.usedBy.length ? undefined : 'unused'}
        >
          {/* The one site picture the panel can replace. */}
          {file.path === BANNER_PATH && atLeast(role, 'admin') && (
            <small>
              <a href="#/site">Replace it in Site settings</a>
            </small>
          )}
        </Card>
      ))}
    </ul>
  );
}

function IconGrid({ icons }: { icons: SiteIcon[] }) {
  return (
    <ul className="media-grid icon-grid">
      {icons.map((icon) => (
        <li key={icon.name} className="media-card">
          <svg viewBox={icon.viewBox} overflow="visible" fill="currentColor" aria-hidden="true">
            <path d={icon.d} />
          </svg>
          <strong title={icon.name}>{icon.name}</strong>
          <small>{icon.usedBy.join(', ')}</small>
        </li>
      ))}
    </ul>
  );
}
