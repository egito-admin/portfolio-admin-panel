/**
 * The career context (contextApi.ts): every file, in its folders. Each opens in an editor of its own
 * (ContextEditor.tsx), and an edit, the Owner's too, waits on the Changes page until it's published there.
 */
import { useState } from 'react';
import { faFileLines } from '@fortawesome/free-solid-svg-icons/faFileLines';
import { faFolder } from '@fortawesome/free-solid-svg-icons/faFolder';
import { contextFolderPath, contextPath } from '../content/cardRoute.ts';
import { filesIn, foldersIn, isInside, nameOf, titleOf, topFolder, trailTo } from '../content/contextFiles.ts';
import { orderBy } from '../content/order.ts';
import { ago } from '../content/time.ts';
import type { ContextFile, Proposal } from '../contextApi.ts';
import { CommentCount } from './CommentCount.tsx';
import { Cells, ListRow, ListTable, type Column, type Sort } from './ListTable.tsx';
import { ListTools, sortGroup } from './ListTools.tsx';
import { Icon } from './Sidebar.tsx';
import { BarActions } from './TopBar.tsx';
import { useContextFiles, useFileMenu, type Listed } from './useContextFiles.tsx';
import { useNarrow } from './useNarrow.ts';
import { useStored } from './useStored.ts';

type By = 'name' | 'folder' | 'edited';
const editedAt = ({ file, waiting }: Listed) => waiting?.updated_at ?? file!.updated_at;
const VALUE: Record<By, (one: Listed) => string> = { name: ({ path }) => titleOf(path), folder: ({ path }) => path, edited: editedAt };

/** What waits for a file, in a few words. */
export const stateOf = ({ content, base_version, is_draft, returned_at, approved_at }: Proposal) =>
  returned_at ? 'Sent back' : content === null ? 'Being deleted' : approved_at ? 'Approved' : is_draft ? 'Being edited' : base_version === 0 ? 'New, in review' : 'In review';

export function ContextPage({ folder: asked }: { folder: string | null }) {
  const read = useContextFiles();
  const { files, list, error } = read;
  const actions = useFileMenu(read);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useStored<Sort<By>>('context-sort', { by: 'name', down: false });
  const narrow = useNarrow();

  if (!files || !list) return error ? <p className="error">{error}</p> : <p className="empty">Reading the context…</p>;
  const paths = list.map(({ path }) => path);
  const top = topFolder(paths);
  // Its last file may be gone by now.
  const folder = asked && paths.some((path) => isInside(path, asked)) ? asked : top;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const isLooking = words.length > 0;
  const shown = isLooking ? list.filter(({ path, file, waiting }) => isInside(path, folder) && words.every((word) => `${path}\n${waiting?.content ?? file?.content ?? ''}`.toLowerCase().includes(word))) : list.filter(({ path }) => filesIn([path], folder).length);
  const folders = isLooking ? [] : foldersIn(paths, folder);
  const columns: Column<Listed, By>[] = [
    ...(isLooking ? [{ sort: 'folder' as const, label: 'Folder', show: ({ path }: Listed) => path.slice(0, path.lastIndexOf('/')) || <span className="none">None</span> }] : []),
    { sort: 'edited', isNewestFirst: true, label: 'Edited', show: (one) => <span title={new Date(editedAt(one)).toLocaleString()}>{ago(editedAt(one))}</span> },
  ];
  const headings = [{ sort: 'name' as const, label: 'Name' }, ...columns];
  const howMany = (inside: string) => {
    const count = paths.filter((path) => isInside(path, inside)).length;
    return `${count} ${count === 1 ? 'file' : 'files'}`;
  };
  const trail = trailTo(folder, top);

  return (
    <div className="page list-page">
      <BarActions>
        <button type="button" className="primary" onClick={() => actions.addTo(folder)}>
          New file
        </button>
      </BarActions>
      <header className="page-head">
        <h1>Context</h1>
        <p>What Claude reads before it writes about my work. Changes to it wait on the Changes page until the Owner publishes them.</p>
      </header>
      {(actions.error ?? error) && <p className="error">{actions.error ?? error}</p>}
      {narrow ? (
        <ListTools label="Search the files" text={search} onText={setSearch} groups={[sortGroup(headings, sort, setSort)]} more={[{ label: 'Download a backup', run: () => download(files) }]} />
      ) : (
        <div className="list-tools">
          <input type="search" aria-label="Search the files" placeholder="Search names and text" value={search} onChange={(event) => setSearch(event.target.value)} />
          <button type="button" title="Every published file with its exact text, as one file" onClick={() => download(files)}>
            Download a backup
          </button>
        </div>
      )}
      {trail.length > 1 && (
        <div className="cv-folder-bar">
          <nav aria-label="Folder">
            {trail.map((one) =>
              one === folder ? (
                <strong key={one}>{nameOf(one)}</strong>
              ) : (
                <span key={one}>
                  <a className="button ghost small" href={`#${contextFolderPath(one)}`}>
                    {nameOf(one) || 'All files'}
                  </a>{' '}
                  /{' '}
                </span>
              ),
            )}
          </nav>
        </div>
      )}
      {folders.length || shown.length ? (
        <ListTable headings={headings} sort={sort} onSort={setSort} isSortedElsewhere={narrow}>
          {folders.map((one) => (
            <ListRow
              key={one}
              icon={<Icon of={faFolder} />}
              isFolder
              name={
                <a className="list-open" href={`#${contextFolderPath(one)}`}>
                  {nameOf(one)}
                </a>
              }
              badges={list.some(({ path, waiting }) => waiting && isInside(path, one)) ? [<span key="waiting" className="badge warn">Has changes</span>] : []}
              menuFor={`the folder ${nameOf(one)}`}
              onMenu={actions.menuOfFolder(one)}
            >
              <td className="list-wide" colSpan={columns.length}>
                {howMany(one)}
              </td>
            </ListRow>
          ))}
          {orderBy(shown, sort.down, VALUE[sort.by]).map((one) => (
            <ListRow
              key={one.path}
              icon={<Icon of={faFileLines} />}
              name={
                <>
                  <a className="list-open" href={`#${contextPath(one.path)}`}>
                    {titleOf(one.path)}
                  </a>
                  <CommentCount count={one.comments} />
                </>
              }
              badges={one.waiting ? [<span key="waiting" className={`badge ${one.waiting.approved_at ? 'good' : 'warn'}`}>{stateOf(one.waiting)}</span>] : []}
              menuFor={titleOf(one.path)}
              onMenu={actions.menuOf(one)}
            >
              <Cells item={one} columns={columns} />
            </ListRow>
          ))}
        </ListTable>
      ) : (
        <p className="empty">{isLooking ? 'Nothing here matches.' : 'No files yet. "New file" starts one.'}</p>
      )}
      {actions.dialogs}
    </div>
  );
}

/** Every published file with its exact text, as one JSON file. */
function download(files: ContextFile[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(files, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `context-${new Date().toISOString().slice(0, 10)}.json` });
  link.click();
  URL.revokeObjectURL(url);
}
