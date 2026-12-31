/** The context's files in their folders, on the left of an open one, to go from one to another. */
import { useState, type ReactNode } from 'react';
import { faFileLines } from '@fortawesome/free-solid-svg-icons/faFileLines';
import { faFolder } from '@fortawesome/free-solid-svg-icons/faFolder';
import { contextPath } from '../content/cardRoute.ts';
import { filesIn, folderOf, foldersIn, nameOf, titleOf, topFolder } from '../content/contextFiles.ts';
import { CommentCount } from './CommentCount.tsx';
import { stateOf } from './ContextPage.tsx';
import { Icon, Sidebar, useSidebar } from './Sidebar.tsx';
import { useContextFiles, useFileMenu } from './useContextFiles.tsx';
import { useStored } from './useStored.ts';

export function ContextSidebar({ file: open }: { file: string }) {
  const read = useContextFiles();
  const { list, error } = read;
  const actions = useFileMenu(read);
  const { picked } = useSidebar('context');
  const [search, setSearch] = useState('');
  const [closed, setClosed] = useStored<string[]>('context-sidebar-closed', []);

  const looked = search.trim().toLowerCase();
  const paths = (list ?? []).map(({ path }) => path).filter((path) => path.toLowerCase().includes(looked));
  const row = (path: string) => {
    const one = list!.find((item) => item.path === path)!;
    return (
      <li key={path} className="sidebar-item" onContextMenu={actions.menuOf(one)}>
        {/* In place of the open one, so going back still leaves the editor. */}
        <a className={`sidebar-row${path === open ? ' on' : ''}`} aria-current={path === open ? 'page' : undefined} href={`#${contextPath(path)}`} onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey) return;
          event.preventDefault();
          window.location.replace(`#${contextPath(path)}`);
          picked();
        }}>
          <Icon of={faFileLines} />
          <span>{titleOf(path)}</span>
          <CommentCount count={one.comments} />
          {one.waiting && <span className="sidebar-dot new" title={stateOf(one.waiting)} />}
        </a>
        <button type="button" className="icon-button sidebar-more" aria-haspopup="menu" aria-label={`Actions for ${titleOf(path)}`} onClick={actions.menuOf(one)}>
          ⋯
        </button>
      </li>
    );
  };
  const inFolder = (folder: string): ReactNode[] => [
    ...foldersIn(paths, folder).map((one) => {
      // While searching they're all open.
      const isOpen = looked !== '' || !closed.includes(one);
      return (
        <li key={one}>
          <div className="sidebar-item">
            <button type="button" className="sidebar-row sidebar-folder" aria-expanded={isOpen} onClick={() => setClosed(isOpen ? [...closed, one] : closed.filter((item) => item !== one))}>
              <span className={`history-chevron${isOpen ? ' open' : ''}`}>›</span>
              <Icon of={faFolder} />
              <span>{nameOf(one)}</span>
            </button>
          </div>
          {isOpen && <ul>{inFolder(one)}</ul>}
        </li>
      );
    }),
    ...filesIn(paths, folder).sort((a, b) => titleOf(a).localeCompare(titleOf(b))).map(row),
  ];

  return (
    <>
      <Sidebar
        list="context"
        title="Context"
        action={
          <button type="button" className="small" title="It starts in the folder of the open one" onClick={() => actions.addTo(folderOf(open))}>
            New file
          </button>
        }
      >
        <input type="search" aria-label="Search the files" placeholder="Search names" value={search} onChange={(event) => setSearch(event.target.value)} />
        {(actions.error ?? error) && <p className="error">{actions.error ?? error}</p>}
        {!list ? !error && <p className="hint">Reading the context…</p> : paths.length ? <ul className="sidebar-list">{inFolder(topFolder(paths))}</ul> : <p className="hint">Nothing here matches.</p>}
      </Sidebar>
      {actions.dialogs}
    </>
  );
}
