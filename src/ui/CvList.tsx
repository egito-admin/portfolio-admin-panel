/** The library's table: a row for each folder, CV, letter or layout, and a column for each thing about it. */
import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { faFolder } from '@fortawesome/free-solid-svg-icons/faFolder';
import { ago, madeOn } from '../content/time.ts';
import { cvTitle } from '../content/cvs.ts';
import type { Category, CvDocument, Folder, Purpose } from '../cv/api.ts';
import { emailOf } from '../cv/email.ts';
import { byWhom, inOrder, listOf, pathName, siteIsBehind, type List, type Sort, type SortBy } from '../cv/library.ts';
import { useWorkspace } from '../workspace.tsx';
import { CommentCount } from './CommentCount.tsx';
import { Cells, ListRow, ListTable, type Column } from './ListTable.tsx';
import { Icon } from './Sidebar.tsx';
import { TagIcon } from './TagIcon.tsx';

/** A CV with no category gets a plain page. */
const NO_CATEGORY = 'file-lines';

export const CategoryIcon = ({ category }: { category: Category | undefined }) => <TagIcon icon={category?.icon ?? NO_CATEGORY} />;
/** A CV has its category's icon, a letter an envelope, an email an at sign, a direct message a speech bubble and a layout a palette. */
export const DocumentIcon = ({ cv, categories }: { cv: Pick<CvDocument, 'kind' | 'purpose' | 'categoryId'>; categories: Category[] }) =>
  listOf(cv) === 'cv' ? <CategoryIcon category={categories.find((category) => category.id === cv.categoryId)} /> : <TagIcon icon={cv.kind === 'layout' ? 'palette' : { cv: 'file-lines', letter: 'envelope', email: 'at', dm: 'comment' }[cv.purpose]} />;

const exact = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });
export const howMany = (count: number, purpose: Purpose = 'cv') => `${count} ${purpose === 'cv' ? (count === 1 ? 'CV' : 'CVs') : count === 1 ? 'letter' : 'letters'}`;

type Row = ComponentProps<'tr'>;

/** What each list sorts by, with its heading. */
const SORTS: Record<SortBy, string> = { name: 'Name', category: 'Category', folder: 'Folder', layout: 'Layout', edited: 'Edited', created: 'Created' };
export const sortsOf = (list: List, withFolder: boolean) => (Object.keys(SORTS) as SortBy[]).filter((by) => (list === 'layout' ? !['category', 'folder', 'layout'].includes(by) : (by !== 'folder' || withFolder) && (by !== 'layout' || !isOnlyText(list)))).map((id) => ({ id, label: SORTS[id] }));
const isOnlyText = (list: List) => list === 'email' || list === 'dm';
/** A date starts with the newest, and a name with A. */
export const sortBy = (by: SortBy): Sort => ({ by, down: by === 'edited' || by === 'created' });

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
  isSortedElsewhere: boolean;
  onOpenFolder: (id: string) => void;
  /** What a row can do: open its menu, be dragged, and take what's dropped on it. */
  rowOf: (cv: CvDocument) => Row;
  rowOfFolder: (folder: Folder) => Row;
  menuOf: (cv: CvDocument) => (event: MouseEvent) => void;
  menuOfFolder: (folder: Folder) => (event: MouseEvent) => void;
}

export function CvList({ list, shown, foldersShown, documents, folders, categories, noteCounts, withFolder, nameOf, countIn, sort, onSort, isSortedElsewhere, onOpenFolder, rowOf, rowOfFolder, menuOf, menuOfFolder }: Props) {
  const { changes, cvEdits } = useWorkspace();
  const nameOfDocument = (id: string | null) => documents.find((other) => other.id === id)?.name;
  const categoryOf = (cv: CvDocument) => categories.find((category) => category.id === cv.categoryId);
  const columns: Column<CvDocument, SortBy>[] = [
    ...(list !== 'layout'
      ? [
          { sort: 'category' as const, label: SORTS.category, show: (cv: CvDocument) => categoryOf(cv)?.name ?? <span className="none">None</span> },
          ...(withFolder ? [{ sort: 'folder' as const, label: SORTS.folder, show: (cv: CvDocument) => (cv.folderId ? pathName(folders, cv.folderId) : <span className="none">None</span>) }] : []),
          ...(list === 'email' ? [{ label: 'To', show: (cv: CvDocument) => emailOf(cv.content)?.fields.To || <span className="none">Nobody yet</span> }] : []),
          ...(isOnlyText(list) ? [] : [{ sort: 'layout' as const, label: SORTS.layout, show: (cv: CvDocument) => (cv.isText ? <span className="none">Only text</span> : (nameOfDocument(cv.layoutId) ?? <span className="none">None</span>)) }]),
        ]
      : [
          { label: 'For', show: (cv: CvDocument) => (cv.purpose === 'cv' ? 'CVs' : 'Cover letters') },
          { label: 'Used by', show: (cv: CvDocument) => howMany(documents.filter((other) => other.layoutId === cv.id && other.status !== 'trashed').length, cv.purpose) },
        ]),
    {
      sort: 'edited',
      isNewestFirst: sortBy('edited').down,
      label: SORTS.edited,
      show: (cv) => (
        <>
          <span title={exact(cv.updatedAt)}>{ago(cv.updatedAt)}</span>
          <small>by {byWhom(nameOf(cv.updatedBy))}</small>
        </>
      ),
    },
    {
      sort: 'created',
      isNewestFirst: sortBy('created').down,
      label: SORTS.created,
      show: (cv) => (
        <>
          <span title={exact(cv.createdAt)}>{madeOn(cv.createdAt)}</span>
          <small>by {byWhom(nameOf(cv.createdBy))}</small>
        </>
      ),
    },
  ];

  const signs = (cv: CvDocument): ReactNode[] => {
    const behind = siteIsBehind(cv, documents.find((other) => other.id === cv.layoutId));
    return [
      cv.frozenAt && (
        <span key="sent" className="badge info" title={`Sent ${exact(cv.frozenAt)}`}>
          Sent{cv.sentTo ? `: ${cv.sentTo}` : ''}
        </span>
      ),
      cv.sitePath && (
        <span key="site" className={`badge ${behind ? 'warn' : 'good'}`}>
          {behind ? 'Site has an older one' : 'On the site'}: {cvTitle(cv.sitePath)}
        </span>
      ),
      ...changes.filter((change) => change.cv?.id === cv.id).map((change) => (
        <span key={change.path} className="badge warn" title="Its PDF is in Changes, to replace the one on the site">
          PDF in Changes: {cvTitle(change.path)}
        </span>
      )),
      cvEdits.some((edit) => edit.id === cv.id) && (
        <span key="edited" className="badge warn" title="It changed since it was published in Changes">
          In Changes
        </span>
      ),
      cv.isTemplate && (
        <span key="template" className="badge">
          Template
        </span>
      ),
      ...cv.tags.map((tag) => (
        <span key={`tag ${tag}`} className="badge" title="Tag">
          {tag}
        </span>
      )),
    ].filter(Boolean);
  };
  return (
    <ListTable headings={[{ label: SORTS.name, sort: 'name' }, ...columns]} sort={sort} onSort={onSort} isSortedElsewhere={isSortedElsewhere}>
      {foldersShown.map((folder) => (
        <ListRow
          key={folder.id}
          {...rowOfFolder(folder)}
          icon={<Icon of={faFolder} />}
          isFolder
          name={
            <button type="button" className="list-open" onClick={() => onOpenFolder(folder.id)}>
              {folder.name}
            </button>
          }
          menuFor={`the folder ${folder.name}`}
          onMenu={menuOfFolder(folder)}
        >
          <td className="list-wide" colSpan={columns.length}>
            {howMany(countIn(folder.id), list === 'letter' ? 'letter' : 'cv')}
          </td>
        </ListRow>
      ))}
      {inOrder(shown, sort, { category: (cv) => categoryOf(cv)?.name, folder: (cv) => (cv.folderId ? pathName(folders, cv.folderId) : undefined), layout: (cv) => nameOfDocument(cv.layoutId) }).map((cv) => (
        <ListRow
          key={cv.id}
          {...rowOf(cv)}
          icon={<DocumentIcon cv={cv} categories={categories} />}
          name={
            <>
              <a className="list-open" href={`#/cvs/${cv.id}`} draggable={false}>
                {cv.name}
              </a>
              <CommentCount count={noteCounts[cv.id]} />
            </>
          }
          badges={signs(cv)}
          menuFor={cv.name}
          onMenu={menuOf(cv)}
        >
          <Cells item={cv} columns={columns} />
        </ListRow>
      ))}
    </ListTable>
  );
}
