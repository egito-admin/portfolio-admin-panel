/**
 * What's over a list on a phone, which has no room for a button for each filter: the search, one button
 * that opens the filters and the order along the bottom of the screen, and a ... menu of what can be done.
 * Each filter that's on shows as a bubble over the list, which a tap takes off.
 */
import { useState, type ReactNode } from 'react';
import { faEllipsis } from '@fortawesome/free-solid-svg-icons/faEllipsis';
import { faSliders } from '@fortawesome/free-solid-svg-icons/faSliders';
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark';
import { Choices } from './Choices.tsx';
import { sortTo, type Heading, type Sort } from './ListTable.tsx';
import { useMenu, type MenuItem } from './Menu.tsx';
import { Popover } from './Popover.tsx';
import { Icon } from './Sidebar.tsx';

export interface FilterGroup {
  label: string;
  options: { id: string; label: string; icon?: ReactNode; count?: number | null; /** What its bubble says, when its label alone isn't clear there. */ bubble?: string }[];
  chosen: string | null;
  /** What's chosen when it leaves nothing out, or null for none of them. Without it, like for the order, it never has a bubble. */
  usual?: string | null;
  /** One that's used less, or has many options, as a field to pick from. */
  isField?: boolean;
  /** It gets an option's id, or `usual`. */
  onChoose(id: string | null): void;
}

/** The order of a table (ListTable.tsx), from its headings. */
export const sortGroup = <By extends string>(headings: Heading<By>[], sort: Sort<By>, onSort: (sort: Sort<By>) => void): FilterGroup => ({
  label: 'Sort by',
  options: headings.flatMap(({ sort, label }) => (sort ? [{ id: sort, label }] : [])),
  chosen: sort.by,
  onChoose: (by: By) => onSort(sortTo(headings, by)),
});

interface Props {
  /** What's searched, for screen readers. */
  label: string;
  text: string;
  onText: (text: string) => void;
  groups: FilterGroup[];
  /** What the ... menu has. Without any, there's no menu. */
  more?: MenuItem[];
  /** What has to stay in sight, after the bubbles. */
  children?: ReactNode;
}

export function ListTools({ label, text, onText, groups, more = [], children }: Props) {
  const [menu, menuOf] = useMenu();
  const [isOpen, setIsOpen] = useState(false);
  const on = groups.filter(({ usual, chosen }) => usual !== undefined && chosen !== usual);
  const close = () => setIsOpen(false);
  return (
    <>
      {menu}
      <div className="list-tools is-short">
        <input type="search" value={text} onChange={(event) => onText(event.target.value)} placeholder="Search" aria-label={label} />
        <button type="button" className={on.length ? 'on' : ''} aria-haspopup="dialog" aria-label={titleOf(groups)} onClick={() => setIsOpen(true)}>
          <Icon of={faSliders} />
        </button>
        {more.length > 0 && (
          <button type="button" aria-haspopup="menu" aria-label="More actions" onClick={menuOf('More actions', () => more)}>
            <Icon of={faEllipsis} />
          </button>
        )}
      </div>
      {(on.length > 0 || children) && (
        <div className="chips list-chips filter-bubbles" role="group" aria-label="Filters that are on">
          {on.map(({ label, options, chosen, usual, onChoose }) => {
            const option = options.find(({ id }) => id === chosen);
            const name = option?.bubble ?? option?.label ?? chosen;
            return (
              <button key={label} type="button" className="chip on" aria-label={`Stop filtering by ${name}`} onClick={() => onChoose(usual!)}>
                {option?.icon}
                {name}
                <Icon of={faXmark} />
              </button>
            );
          })}
          {children}
        </div>
      )}
      {isOpen && <Filters groups={groups} onClear={on.length ? () => on.forEach(({ usual, onChoose }) => onChoose(usual!)) : undefined} onClose={close} />}
    </>
  );
}

export const FilterField = ({ label, options, chosen, onChoose }: FilterGroup) => (
  <label className="field">
    <span>{label}</span>
    <select value={chosen ?? ''} onChange={(event) => onChoose(event.target.value || null)}>
      <option value="">Any</option>
      {options.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  </label>
);

const titleOf = (groups: FilterGroup[]) => (groups.some(({ usual }) => usual === undefined) ? 'Filter and sort' : 'Filter');

/** It stays open while they're picked, since more than one can be on. With only one thing to pick, picking it closes it. */
function Filters({ groups, onClear, onClose }: { groups: FilterGroup[]; onClear?: () => void; onClose: () => void }) {
  const isOnly = groups.length === 1;
  return (
    <Popover title={titleOf(groups)} anchor={null} sheet onClose={onClose}>
      {groups.map(({ label, options, chosen, usual, isField, onChoose }) =>
        isField ? (
          <div key={label} className="filter-group">
            <FilterField {...{ label, options, chosen, onChoose }} />
          </div>
        ) : (
          <section key={label} className="filter-group">
            <h3>{label}</h3>
            <Choices
              label={label}
              chosen={chosen}
              options={options.map(({ id, label, icon, count }) => ({ id, label: <>{icon} {label}</>, count }))}
              // A second tap takes off one that can be off.
              onChoose={(id) => (onChoose(usual === null && id === chosen ? null : id), isOnly && onClose())}
            />
          </section>
        ),
      )}
      {!isOnly && (
        <div className="row modal-actions filter-done">
          {onClear && (
            <button type="button" onClick={onClear}>
              Clear
            </button>
          )}
          <button type="button" className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      )}
    </Popover>
  );
}
