/**
 * The library's filters on a phone, which has no room for a button for each: one button opens all of
 * them along the bottom of the screen, and what's picked stays over the list as a bubble that a tap
 * takes off (CvsPage.tsx).
 */
import type { ReactNode } from 'react';
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark';
import { Choices } from './Choices.tsx';
import { Popover } from './Popover.tsx';
import { Icon } from './Sidebar.tsx';

export interface FilterGroup {
  label: string;
  options: { id: string; label: ReactNode; count?: number }[];
  chosen: string | null;
  onChoose: (id: string) => void;
}

/** It stays open while they're picked, since more than one can be on. */
export function CvFilter({ groups, onClose }: { groups: FilterGroup[]; onClose: () => void }) {
  return (
    <Popover title="Filter and sort" anchor={null} sheet onClose={onClose}>
      {groups.map((group) => (
        <section key={group.label} className="filter-group">
          <h3>{group.label}</h3>
          <Choices {...group} />
        </section>
      ))}
      <div className="row modal-actions">
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Popover>
  );
}

export function FilterBubbles({ bubbles }: { bubbles: { name: string; icon?: ReactNode; onRemove: () => void }[] }) {
  if (!bubbles.length) return null;
  return (
    <div className="chips list-chips" role="group" aria-label="Filters that are on">
      {bubbles.map(({ name, icon, onRemove }) => (
        <button key={name} type="button" className="chip on" aria-label={`Stop filtering by ${name}`} onClick={onRemove}>
          {icon}
          {name}
          <Icon of={faXmark} />
        </button>
      ))}
    </div>
  );
}
