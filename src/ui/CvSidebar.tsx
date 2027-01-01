/**
 * The CVs, letters and emails in their folders, on the left of an open one or a comparison, to go from one to
 * another, compare the open one with another, add one, or do what the library's menu does
 * (useCvMenu.tsx).
 */
import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faFolder } from '@fortawesome/free-solid-svg-icons/faFolder';
import { cvComparePath } from '../content/history.ts';
import type { CvDocument } from '../cv/api.ts';
import { listOf, matches, nounOf } from '../cv/library.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { useStored } from './useStored.ts';
import { leaveTo } from './back.ts';
import { CommentCount } from './CommentCount.tsx';
import { CategoryIcon } from './CvList.tsx';
import { DOCUMENT_ICON } from './documentIcon.ts';
import { useHistory } from './History.tsx';
import { Icon, Sidebar, useSidebar } from './Sidebar.tsx';
import { useCvMenu } from './useCvMenu.tsx';

const GROUP_ICON: Record<string, IconDefinition> = { letters: DOCUMENT_ICON.letter, emails: DOCUMENT_ICON.email, messages: DOCUMENT_ICON.dm, layouts: DOCUMENT_ICON.layout };

type Mode = 'open' | 'compare';

/** `id` is the open CV, and `other` the one it's being compared with. */
export function CvSidebar({ id, other }: { id: string; other: string | null }) {
  const library = useLibrary();
  const { documents, folders, categories, noteCounts, error } = library;
  const { picked } = useSidebar('cvs');
  const history = useHistory();
  const open = (cv: CvDocument) => {
    // In place of the open one, so going back still leaves the editor.
    window.location.replace(`#/cvs/${cv.id}`);
    picked();
  };
  // The history drawer follows the CV that's open, so another one's activity opens that CV too.
  const actions = useCvMenu({
    library,
    open,
    seeActivity: (cv) => (open(cv), history.showCv(cv.id)),
    onGone: (cv) => {
      // There's nothing left to show on this page.
      if (cv.id === id || cv.id === other) leaveTo('/cvs');
    },
  });
  const [search, setSearch] = useState('');
  const [closed, setClosed] = useStored<string[]>('cv-sidebar-closed', []);
  // A choice is for the page it was made on. Each page starts with what it's doing.
  const page = `${id} ${other}`;
  const [choice, setChoice] = useState<{ page: string; mode: Mode } | null>(null);
  const mode = choice?.page === page ? choice.mode : other ? 'compare' : 'open';
  const current = documents?.find((cv) => cv.id === id);
  const list = current ? listOf(current) : null;

  const shown = useMemo(
    () =>
      (documents ?? [])
        .filter((cv) => cv.status === 'active' || cv.id === id || cv.id === other)
        // A CV is only compared with a CV, a letter with a letter and a layout with a layout.
        .filter((cv) => mode === 'open' || list === null || listOf(cv) === list)
        .filter((cv) => matches(cv, search, categories.find((category) => category.id === cv.categoryId)?.name, ''))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [documents, categories, search, mode, list, id, other],
  );

  /** The same menu as a right-click, for who doesn't think of one or has no mouse. */
  const more = (name: string, onClick: (event: MouseEvent) => void) => (
    <button type="button" className="icon-button sidebar-more" aria-haspopup="menu" aria-label={`Actions for ${name}`} onClick={onClick}>
      ⋯
    </button>
  );

  const row = (cv: CvDocument) => {
    const inside = (
      <>
        {listOf(cv) === 'cv' ? <CategoryIcon category={categories.find((category) => category.id === cv.categoryId)} /> : <Icon of={DOCUMENT_ICON[listOf(cv)]} />}
        <span>{cv.name}</span>
        <CommentCount count={noteCounts[cv.id]} />
        {other && (cv.id === id || cv.id === other) && <span className={`sidebar-dot ${cv.id === id ? 'gone' : 'new'}`} title={cv.id === id ? 'On the left' : 'On the right'} />}
      </>
    );
    return (
      <li key={cv.id} className="sidebar-item" onContextMenu={actions.menuOf(cv)}>
        {mode === 'compare' && cv.id === id ? (
          <span className="sidebar-row on" aria-current="page">
            {inside}
          </span>
        ) : (
          <a className={`sidebar-row${cv.id === id || cv.id === other ? ' on' : ''}`} aria-current={cv.id === (other ?? id) ? 'page' : undefined} href={mode === 'compare' ? `#${cvComparePath(id, cv.id)}` : `#/cvs/${cv.id}`} onClick={picked}>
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
          <div className="sidebar-item" onContextMenu={menu}>
            <button type="button" className="sidebar-row sidebar-folder" aria-expanded={open} onClick={() => setClosed(open ? [...closed, key] : closed.filter((item) => item !== key))}>
              <span className={`history-chevron${open ? ' open' : ''}`}>›</span>
              <Icon of={GROUP_ICON[key] ?? faFolder} />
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
    group('none', 'CVs in no folder', shown.filter((cv) => listOf(cv) === 'cv' && cv.folderId === null).map(row)),
    group('letters', 'Letters in no folder', shown.filter((cv) => listOf(cv) === 'letter' && cv.folderId === null).map(row)),
    group('emails', 'Emails in no folder', shown.filter((cv) => listOf(cv) === 'email' && cv.folderId === null).map(row)),
    group('messages', 'Direct messages in no folder', shown.filter((cv) => listOf(cv) === 'dm' && cv.folderId === null).map(row)),
    group('layouts', 'Layouts', shown.filter((cv) => cv.kind === 'layout').map(row)),
  ].filter(Boolean);

  return (
    <>
      <Sidebar
        list="cvs"
        title="CVs and letters"
        onContextMenu={actions.menuOfSpace(current?.folderId ?? null, current?.categoryId ?? null)}
        action={
          <button type="button" className="small" disabled={!actions.canMake(list ?? 'cv')} title="It starts in the folder and the category of the open one" onClick={() => actions.newOne(list ?? 'cv', current?.folderId ?? null, current?.categoryId ?? null)}>
            New {current ? nounOf(current) : 'CV'}
          </button>
        }
      >
        <div className="mode-switch" role="group" aria-label="What picking one does">
          {(['open', 'compare'] as const).map((item) => (
            <button key={item} type="button" className={mode === item ? 'on' : ''} aria-pressed={mode === item} onClick={() => setChoice({ page, mode: item })}>
              {item === 'open' ? 'Open' : 'Compare'}
            </button>
          ))}
        </div>
        {mode === 'compare' && current && (
          <p className="hint">
            {documents!.some((cv) => cv.id !== id && listOf(cv) === list && cv.status === 'active') ? (
              <>
                Pick {list === 'email' ? 'an' : 'a'} {nounOf(current)} to compare with <strong>{current.name}</strong>.
              </>
            ) : (
              `There's no other ${nounOf(current)} to compare it with.`
            )}
          </p>
        )}
        <input type="search" aria-label="Search the CVs and letters" placeholder="Search names and tags" value={search} onChange={(event) => setSearch(event.target.value)} />
        {actions.messages}
        {error && !documents ? <p className="error">{error}</p> : !documents ? <p className="hint">Reading the library…</p> : groups.length ? <ul className="sidebar-list">{groups}</ul> : <p className="hint">Nothing here matches.</p>}
      </Sidebar>
      {actions.dialogs}
    </>
  );
}
