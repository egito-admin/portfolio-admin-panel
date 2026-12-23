/**
 * The CVs in their folders, on the left of an open CV or a comparison, to go from one to
 * another, compare the open one with another, add one, or do what the library's menu does
 * (useCvMenu.tsx). It belongs to the panel's frame (App.tsx),
 * so it stays as it is while the page beside it changes.
 */
import { createContext, useContext, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { faFolder } from '@fortawesome/free-solid-svg-icons/faFolder';
import { faFolderTree } from '@fortawesome/free-solid-svg-icons/faFolderTree';
import { faPalette } from '@fortawesome/free-solid-svg-icons/faPalette';
import { cvComparePath } from '../content/history.ts';
import type { CvDocument } from '../cv/api.ts';
import { matches } from '../cv/library.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { useStored } from '../cv/useStored.ts';
import { CommentCount } from './CommentCount.tsx';
import { CategoryIcon } from './CvList.tsx';
import { Divider } from './Divider.tsx';
import { useHistory } from './History.tsx';
import { useCvMenu } from './useCvMenu.tsx';
import { useNarrow } from './useNarrow.ts';

/** In pixels. A phone's is set in the styles. */
const WIDTH = 272;
const widthOf = (pixels: number) => `min(${pixels}px, 45vw)`;

interface SidebarState {
  open: boolean;
  width: number;
  setWidth: (width: number) => void;
  setOpen: (open: boolean) => void;
  /** After a CV is picked. On a phone the list covers the page, so it goes away. */
  picked: () => void;
}

const SidebarContext = createContext<SidebarState | null>(null);

export function CvSidebarProvider({ children }: { children: ReactNode }) {
  const narrow = useNarrow();
  // A computer has room for it, so there it's still open next time.
  const [beside, setBeside] = useStored('sidebar', false);
  const [over, setOver] = useState(false);
  const [width, setWidth] = useStored('sidebar-width', WIDTH);
  const state: SidebarState = { open: narrow ? over : beside, setOpen: narrow ? setOver : setBeside, picked: () => setOver(false), width, setWidth };
  return <SidebarContext.Provider value={state}>{children}</SidebarContext.Provider>;
}

export function useCvSidebar(): SidebarState {
  const state = useContext(SidebarContext);
  if (!state) throw new Error('useCvSidebar needs a CvSidebarProvider');
  return state;
}

/** The list's width, for the frame that holds it and the page beside it. */
export function useSidebarWidth(): CSSProperties | undefined {
  const { width } = useCvSidebar();
  return useNarrow() ? undefined : ({ '--cvs-width': widthOf(width) } as CSSProperties);
}

function Icon({ of: { icon } }: { of: typeof faFolder }) {
  return (
    <svg className="tag-glyph" viewBox={`0 0 ${icon[0]} ${icon[1]}`} aria-hidden="true">
      <path fill="currentColor" d={icon[4] as string} />
    </svg>
  );
}

export function CvSidebarButton() {
  const { open, setOpen } = useCvSidebar();
  const label = open ? 'Hide the list of CVs' : 'Show the list of CVs, to switch or compare';
  return (
    <button type="button" className={`icon-button cv-sidebar-button${open ? ' on' : ''}`} aria-pressed={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
      <Icon of={faFolderTree} />
    </button>
  );
}

type Mode = 'open' | 'compare';

/** `id` is the open CV, and `other` the one it's being compared with. */
export function CvSidebar({ id, other }: { id: string; other: string | null }) {
  const library = useLibrary();
  const { documents, folders, categories, noteCounts, error } = library;
  const { setOpen, picked, width, setWidth } = useCvSidebar();
  const history = useHistory();
  const open = (cv: CvDocument) => {
    window.location.hash = `/cvs/${cv.id}`;
    picked();
  };
  // The history drawer follows the CV that's open, so another one's activity opens that CV too.
  const actions = useCvMenu({
    library,
    open,
    seeActivity: (cv) => (open(cv), history.showCv(cv.id)),
    onGone: (cv) => {
      // There's nothing left to show on this page.
      if (cv.id === id || cv.id === other) window.location.hash = '/cvs';
    },
  });
  const narrow = useNarrow();
  const [search, setSearch] = useState('');
  const [closed, setClosed] = useStored<string[]>('sidebar-closed', []);
  // A choice is for the page it was made on. Each page starts with what it's doing.
  const page = `${id} ${other}`;
  const [choice, setChoice] = useState<{ page: string; mode: Mode } | null>(null);
  const mode = choice?.page === page ? choice.mode : other ? 'compare' : 'open';
  const current = documents?.find((cv) => cv.id === id);

  const shown = useMemo(
    () =>
      (documents ?? [])
        .filter((cv) => cv.status === 'active' || cv.id === id || cv.id === other)
        // A CV is only compared with a CV, and a layout with a layout.
        .filter((cv) => mode === 'open' || cv.kind === current?.kind)
        .filter((cv) => matches(cv, search, categories.find((category) => category.id === cv.categoryId)?.name, ''))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [documents, categories, search, mode, current?.kind, id, other],
  );

  /** The same menu as a right-click, for who doesn't think of one or has no mouse. */
  const more = (name: string, onClick: (event: MouseEvent) => void) => (
    <button type="button" className="icon-button cv-side-more" aria-haspopup="menu" aria-label={`Actions for ${name}`} onClick={onClick}>
      ⋯
    </button>
  );

  const row = (cv: CvDocument) => {
    const inside = (
      <>
        {cv.kind === 'cv' ? <CategoryIcon category={categories.find((category) => category.id === cv.categoryId)} /> : <Icon of={faPalette} />}
        <span>{cv.name}</span>
        <CommentCount count={noteCounts[cv.id]} />
        {other && (cv.id === id || cv.id === other) && <span className={`cv-side-dot ${cv.id === id ? 'gone' : 'new'}`} title={cv.id === id ? 'On the left' : 'On the right'} />}
      </>
    );
    return (
      <li key={cv.id} className="cv-side-item" onContextMenu={actions.menuOf(cv)}>
        {mode === 'compare' && cv.id === id ? (
          <span className="cv-side-row on" aria-current="page">
            {inside}
          </span>
        ) : (
          <a className={`cv-side-row${cv.id === id || cv.id === other ? ' on' : ''}`} aria-current={cv.id === (other ?? id) ? 'page' : undefined} href={mode === 'compare' ? `#${cvComparePath(id, cv.id)}` : `#/cvs/${cv.id}`} onClick={picked}>
            {inside}
          </a>
        )}
        {more(cv.name, actions.menuOf(cv))}
      </li>
    );
  };

  /** A heading that opens and closes, with what's in it. While searching they're all open. */
  const group = (key: string, name: string, items: ReactNode[], menu?: (event: MouseEvent) => void) => {
    const open = search.trim() !== '' || !closed.includes(key);
    return (
      items.length > 0 && (
        <li key={key}>
          <div className="cv-side-item" onContextMenu={menu}>
            <button type="button" className="cv-side-row cv-side-folder" aria-expanded={open} onClick={() => setClosed(open ? [...closed, key] : closed.filter((item) => item !== key))}>
              <span className={`history-chevron${open ? ' open' : ''}`}>›</span>
              <Icon of={key === 'layouts' ? faPalette : faFolder} />
              <span>{name}</span>
            </button>
            {menu && more(`the folder ${name}`, menu)}
          </div>
          {open && <ul>{items}</ul>}
        </li>
      )
    );
  };
  /** The folders in one that have something to show, then its CVs. */
  const inFolder = (parent: string): ReactNode[] => [...foldersIn(parent), ...shown.filter((cv) => cv.folderId === parent).map(row)];
  const foldersIn = (parent: string | null): ReactNode[] => folders.filter((folder) => folder.parentId === parent).flatMap((folder) => group(folder.id, folder.name, inFolder(folder.id), actions.menuOfFolder(folder)) || []);
  const groups = [
    ...foldersIn(null),
    group('none', 'No folder', shown.filter((cv) => cv.kind === 'cv' && cv.folderId === null).map(row)),
    group('layouts', 'Layouts', shown.filter((cv) => cv.kind === 'layout').map(row)),
  ].filter(Boolean);

  const list = (
    <aside className="cv-sidebar" aria-label="CVs" onContextMenu={actions.menuOfSpace(current?.folderId ?? null, current?.categoryId ?? null)}>
      <header>
        <strong>CVs</strong>
        <button type="button" className="small" disabled={!actions.canMake} title="It starts in the folder and the category of the open one" onClick={() => actions.newCv(current?.folderId ?? null, current?.categoryId ?? null)}>
          New CV
        </button>
        <button type="button" className="close" aria-label="Close the list of CVs" onClick={() => setOpen(false)}>
          ✕
        </button>
      </header>
      <div className="mode-switch" role="group" aria-label="What picking a CV does">
        {(['open', 'compare'] as const).map((item) => (
          <button key={item} type="button" className={mode === item ? 'on' : ''} aria-pressed={mode === item} onClick={() => setChoice({ page, mode: item })}>
            {item === 'open' ? 'Open' : 'Compare'}
          </button>
        ))}
      </div>
      {mode === 'compare' && current && (
        <p className="hint">
          {documents!.some((cv) => cv.id !== id && cv.kind === current.kind && cv.status === 'active') ? (
            <>
              Pick {current.kind === 'cv' ? 'a CV' : 'a layout'} to compare with <strong>{current.name}</strong>.
            </>
          ) : (
            `There's no other ${current.kind === 'cv' ? 'CV' : 'layout'} to compare it with.`
          )}
        </p>
      )}
      <input type="search" aria-label="Search the CVs" placeholder="Search names and tags" value={search} onChange={(event) => setSearch(event.target.value)} />
      {actions.messages}
      {error && !documents ? <p className="error">{error}</p> : !documents ? <p className="hint">Reading the CVs…</p> : groups.length ? <ul className="cv-side-list">{groups}</ul> : <p className="hint">Nothing here matches.</p>}
    </aside>
  );
  return (
    <>
      {list}
      {actions.dialogs}
      {!narrow && <Divider className="cv-sidebar-divider" label="Between the list of CVs and the page" within=".shell" variable="--cvs-width" value={width} initial={WIDTH} limits={[180, 480]} step={16} sizeAt={(x) => x} css={widthOf} onChange={setWidth} />}
    </>
  );
}
