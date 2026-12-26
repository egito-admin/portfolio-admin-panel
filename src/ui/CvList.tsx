/** The library's table: a row for each folder, CV, letter or layout, and a column for each thing about it. */
import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { faFolder } from '@fortawesome/free-solid-svg-icons/faFolder';
import { ago, madeOn } from '../content/time.ts';
import { cvTitle } from '../content/cvs.ts';
import type { Category, CvDocument, Folder, Purpose } from '../cv/api.ts';
import { byWhom, inOrder, listOf, NEWEST_FIRST, pathName, siteIsBehind, type List, type Sort, type SortBy } from '../cv/library.ts';
import { useWorkspace } from '../workspace.tsx';
import { CommentCount } from './CommentCount.tsx';
import { TagIcon } from './TagIcon.tsx';

/** A CV with no category gets a plain page. */
const NO_CATEGORY = 'file-lines';

export const CategoryIcon = ({ category }: { category: Category | undefined }) => <TagIcon icon={category?.icon ?? NO_CATEGORY} />;
/** A CV has its category's icon, a letter an envelope and a layout a palette. */
export const DocumentIcon = ({ cv, categories }: { cv: Pick<CvDocument, 'kind' | 'purpose' | 'categoryId'>; categories: Category[] }) =>
  listOf(cv) === 'cv' ? <CategoryIcon category={categories.find((category) => category.id === cv.categoryId)} /> : <TagIcon icon={cv.kind === 'layout' ? 'palette' : 'envelope'} />;

const exact = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });
export const howMany = (count: number, purpose: Purpose = 'cv') => `${count} ${purpose === 'cv' ? (count === 1 ? 'CV' : 'CVs') : count === 1 ? 'letter' : 'letters'}`;

type Row = ComponentProps<'tr'>;

interface Props {
  list: List;
  shown: CvDocument[];
  foldersShown: Folder[];
  documents: CvDocument[];
  folders: Folder[];
  categories: Category[];
  noteCounts: Record<string, number>;
  /** Left out while a folder is open, since every row would say the same. */
  withFolder: boolean;
  nameOf: (user: string | null) => string;
  countIn: (folder: string) => number;
  sort: Sort;
  onSort: (sort: Sort) => void;
  onOpenFolder: (id: string) => void;
  /** What a row can do: open its menu, be dragged, and take what's dropped on it. */
  rowOf: (cv: CvDocument) => Row;
  rowOfFolder: (folder: Folder) => Row;
  menuOf: (cv: CvDocument) => (event: MouseEvent) => void;
  menuOfFolder: (folder: Folder) => (event: MouseEvent) => void;
}

export function CvList({ list, shown, foldersShown, documents, folders, categories, noteCounts, withFolder, nameOf, countIn, sort, onSort, onOpenFolder, rowOf, rowOfFolder, menuOf, menuOfFolder }: Props) {
  const { changes, cvEdits } = useWorkspace();
  const nameOfDocument = (id: string | null) => documents.find((other) => other.id === id)?.name;
  const categoryOf = (cv: CvDocument) => categories.find((category) => category.id === cv.categoryId);
  const columns: { id: SortBy | 'users' | 'purpose'; label: string; show: (cv: CvDocument) => ReactNode }[] = [
    ...(list !== 'layout'
      ? [
          { id: 'category' as const, label: 'Category', show: (cv: CvDocument) => categoryOf(cv)?.name ?? <span className="none">None</span> },
          ...(withFolder ? [{ id: 'folder' as const, label: 'Folder', show: (cv: CvDocument) => (cv.folderId ? pathName(folders, cv.folderId) : <span className="none">None</span>) }] : []),
          { id: 'layout' as const, label: 'Layout', show: (cv: CvDocument) => (cv.isText ? <span className="none">Only text</span> : (nameOfDocument(cv.layoutId) ?? <span className="none">None</span>)) },
        ]
      : [
          { id: 'purpose' as const, label: 'For', show: (cv: CvDocument) => (cv.purpose === 'cv' ? 'CVs' : 'Cover letters') },
          { id: 'users' as const, label: 'Used by', show: (cv: CvDocument) => howMany(documents.filter((other) => other.layoutId === cv.id && other.status !== 'trashed').length, cv.purpose) },
        ]),
    {
      id: 'edited',
      label: 'Edited',
      show: (cv) => (
        <>
          <span title={exact(cv.updatedAt)}>{ago(cv.updatedAt)}</span>
          <small>by {byWhom(nameOf(cv.updatedBy))}</small>
        </>
      ),
    },
    {
      id: 'created',
      label: 'Created',
      show: (cv) => (
        <>
          <span title={exact(cv.createdAt)}>{madeOn(cv.createdAt)}</span>
          <small>by {byWhom(nameOf(cv.createdBy))}</small>
        </>
      ),
    },
  ];
  const sortable = [{ id: 'name' as const, label: 'Name' }, ...columns].filter((column): column is { id: SortBy; label: string; show: never } => column.id !== 'users' && column.id !== 'purpose');
  const heading = (id: SortBy, label: string) => (
    <th key={id} aria-sort={sort.by !== id ? undefined : sort.down ? 'descending' : 'ascending'}>
      <button type="button" className="ghost" onClick={() => onSort({ by: id, down: sort.by === id ? !sort.down : NEWEST_FIRST.includes(id) })}>
        {label} <span aria-hidden="true">{sort.by !== id ? '' : sort.down ? '▼' : '▲'}</span>
      </button>
    </th>
  );

  const signs = (cv: CvDocument): ReactNode[] => {
    const behind = siteIsBehind(cv, documents.find((other) => other.id === cv.layoutId));
    return [
      cv.frozenAt && (
        <span key="sent" className="cv-badge sent" title={`Sent ${exact(cv.frozenAt)}`}>
          Sent{cv.sentTo ? `: ${cv.sentTo}` : ''}
        </span>
      ),
      cv.sitePath && (
        <span key="site" className={`cv-badge ${behind ? 'behind' : 'site'}`}>
          {behind ? 'Site has an older one' : 'On the site'}: {cvTitle(cv.sitePath)}
        </span>
      ),
      ...changes.filter((change) => change.cv?.id === cv.id).map((change) => (
        <span key={change.path} className="cv-badge behind" title="Its PDF is in Changes, to replace the one on the site">
          PDF in Changes: {cvTitle(change.path)}
        </span>
      )),
      cvEdits.some((edit) => edit.id === cv.id) && (
        <span key="edited" className="cv-badge behind" title="Its code was edited since it was approved last">
          Edits in Changes
        </span>
      ),
      cv.isTemplate && (
        <span key="template" className="cv-badge">
          Template
        </span>
      ),
      ...cv.tags.map((tag) => (
        <span key={`tag ${tag}`} className="cv-badge" title="Tag">
          {tag}
        </span>
      )),
    ].filter(Boolean);
  };
  const more = (name: string, open: (event: MouseEvent) => void) => (
    <td className="cv-more">
      <button type="button" className="icon-button" aria-haspopup="menu" aria-label={`Actions for ${name}`} onClick={open}>
        ⋯
      </button>
    </td>
  );

  return (
    <>
      {/* In place of the headings, which a phone has no room for. */}
      <label className="cv-sort">
        Sort by
        <select value={sort.by} onChange={(event) => onSort({ by: event.target.value as SortBy, down: NEWEST_FIRST.includes(event.target.value as SortBy) })}>
          {sortable.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <table className="cv-table">
        <thead>
          <tr>
            {heading('name', 'Name')}
            {columns.map(({ id, label }) => (id === 'users' || id === 'purpose' ? <th key={id}>{label}</th> : heading(id, label)))}
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {foldersShown.map((folder) => (
            <tr key={folder.id} {...rowOfFolder(folder)}>
              <td className="cv-name">
                <div>
                  <span className="cv-icon folder">
                    <svg className="tag-glyph" viewBox={`0 0 ${faFolder.icon[0]} ${faFolder.icon[1]}`} aria-hidden="true">
                      <path fill="currentColor" d={faFolder.icon[4] as string} />
                    </svg>
                  </span>
                  <button type="button" className="cv-open" onClick={() => onOpenFolder(folder.id)}>
                    {folder.name}
                  </button>
                </div>
              </td>
              <td className="cv-wide" colSpan={columns.length}>
                {howMany(countIn(folder.id), list === 'letter' ? 'letter' : 'cv')}
              </td>
              {more(`the folder ${folder.name}`, menuOfFolder(folder))}
            </tr>
          ))}
          {inOrder(shown, sort, { category: (cv) => categoryOf(cv)?.name, folder: (cv) => (cv.folderId ? pathName(folders, cv.folderId) : undefined), layout: (cv) => nameOfDocument(cv.layoutId) }).map((cv) => {
            const said = signs(cv);
            return (
              <tr key={cv.id} {...rowOf(cv)}>
                <td className="cv-name">
                  <div>
                    <span className="cv-icon"><DocumentIcon cv={cv} categories={categories} /></span>
                    <span>
                      <a className="cv-open" href={`#/cvs/${cv.id}`} draggable={false}>
                        {cv.name}
                      </a>
                      <CommentCount count={noteCounts[cv.id]} />
                      {said.length > 0 && <span className="cv-badges">{said}</span>}
                    </span>
                  </div>
                </td>
                {columns.map(({ id, label, show }) => (
                  <td key={id} data-label={label}>
                    {show(cv)}
                  </td>
                ))}
                {more(cv.name, menuOf(cv))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
