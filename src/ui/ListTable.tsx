/**
 * The table of a page that's a list, like the documents or the jobs: headings that sort it, and rows with
 * an icon, a name, badges and a menu. A click anywhere on a row does what its name does (`list-open`).
 * On a phone each row is a card.
 */
import type { ComponentProps, MouseEvent, ReactNode } from 'react';

export interface Sort<By extends string> {
  by: By;
  /** From Z to A, and the newest first. */
  down: boolean;
}
export interface Heading<By extends string> {
  label: string;
  /** What it sorts by. Without it, it's only a heading. */
  sort?: By;
  /** Whether the first click puts the newest on top. */
  isNewestFirst?: boolean;
}
/** What it sorts by after someone picks one of the headings. */
export const sortTo = <By extends string>(headings: Heading<By>[], by: By): Sort<By> => ({ by, down: !!headings.find(({ sort }) => sort === by)?.isNewestFirst });
export interface Column<Item, By extends string> extends Heading<By> {
  show: (item: Item) => ReactNode;
}

/** Picking rows to do something with several at once. */
interface Pick {
  isOn: boolean;
  label: string;
  /** It keeps its place while it can't be picked. */
  isOff?: boolean;
  onChange: (isOn: boolean) => void;
}
const Tick = ({ isOn, label, isOff, onChange }: Pick) => (
  <label className="list-pick" title={label}>
    <input type="checkbox" className="tick" aria-label={label} disabled={isOff} checked={isOn} onChange={(event) => onChange(event.target.checked)} />
  </label>
);

interface TableProps<By extends string> {
  /** The first one is the name's. */
  headings: Heading<By>[];
  sort: Sort<By>;
  onSort: (sort: Sort<By>) => void;
  /** Picks all of the rows. */
  pick?: Pick;
  /** The page has its own way to sort it on a phone. */
  isSortedElsewhere?: boolean;
  children: ReactNode;
}

export function ListTable<By extends string>({ headings, sort, onSort, pick, isSortedElsewhere, children }: TableProps<By>) {
  const sortable = headings.filter((heading): heading is Heading<By> & { sort: By } => heading.sort !== undefined);
  return (
    <>
      {/* In place of the headings, which a phone has no room for. */}
      {!isSortedElsewhere && (
        <label className="list-sort">
          Sort by
          <select value={sort.by} onChange={(event) => onSort(sortTo(headings, event.target.value as By))}>
            {sortable.map((heading) => (
              <option key={heading.sort} value={heading.sort}>
                {heading.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <table className="list-table">
        <thead>
          <tr>
            {headings.map(({ label, sort: by, isNewestFirst = false }, index) =>
              by === undefined ? (
                <th key={label}>
                  <span>{label}</span>
                </th>
              ) : (
                <th key={label} aria-sort={sort.by !== by ? undefined : sort.down ? 'descending' : 'ascending'}>
                  {index === 0 && pick && <Tick {...pick} />}
                  <button type="button" className="ghost" onClick={() => onSort({ by, down: sort.by === by ? !sort.down : isNewestFirst })}>
                    {label} <span aria-hidden="true">{sort.by !== by ? '' : sort.down ? '▼' : '▲'}</span>
                  </button>
                </th>
              ),
            )}
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </>
  );
}

interface RowProps extends ComponentProps<'tr'> {
  icon: ReactNode;
  isFolder?: boolean;
  /** Its name, with the class `list-open` on what opens it. */
  name: ReactNode;
  badges?: ReactNode[];
  /** Its cells, after the name's. */
  children: ReactNode;
  /** What the menu's button is for, and what opens it: a right-click on the row does too. */
  menuFor: string;
  onMenu: (event: MouseEvent) => void;
  /** Buttons for what's done most, beside the menu's. */
  quick?: ReactNode;
  pick?: Pick;
}

export function ListRow({ icon, isFolder, name, badges = [], children, menuFor, onMenu, quick, pick, ...row }: RowProps) {
  return (
    <tr {...row} className={[row.className, pick?.isOn && 'picked'].filter(Boolean).join(' ') || undefined} onContextMenu={onMenu}>
      <td className="list-name">
        <div>
          {pick && <Tick {...pick} />}
          <span className={isFolder ? 'list-icon folder' : 'list-icon'}>{icon}</span>
          <span>
            {name}
            {badges.length > 0 && <span className="badges">{badges}</span>}
          </span>
        </div>
      </td>
      {children}
      <td className="list-more">
        <span>
          {quick}
          <button type="button" className="icon-button" aria-haspopup="menu" aria-label={`Actions for ${menuFor}`} onClick={onMenu}>
            ⋯
          </button>
        </span>
      </td>
    </tr>
  );
}

export const Cells = <Item, By extends string>({ item, columns }: { item: Item; columns: Column<Item, By>[] }) =>
  columns.map(({ label, show }) => (
    <td key={label} data-label={label}>
      {show(item)}
    </td>
  ));
