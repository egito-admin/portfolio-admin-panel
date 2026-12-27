/** Buttons to pick which part of a list to see, each with how many there are. */
import type { ReactNode } from 'react';

interface Props<Id extends string> {
  label: string;
  options: { id: Id; label: ReactNode; count?: number | null; /** One that matters less, at the end of the row. */ isAside?: boolean }[];
  chosen: Id | null;
  onChoose: (id: Id) => void;
  /** Rounder and smaller, for a second choice under the first. */
  isSmall?: boolean;
}

export function Choices<Id extends string>({ label, options, chosen, onChoose, isSmall }: Props<Id>) {
  const button = (option: Props<Id>['options'][number]) => (
    <button key={option.id} type="button" className={`${isSmall ? 'chip' : ''}${chosen === option.id ? ' on' : ''}`} aria-pressed={chosen === option.id} onClick={() => onChoose(option.id)}>
      {option.label} {typeof option.count === 'number' && <small>{option.count}</small>}
    </button>
  );
  const asides = options.filter(({ isAside }) => isAside);
  return (
    <div className={isSmall ? 'chips list-chips' : 'media-filter'} role="group" aria-label={label}>
      {options.filter(({ isAside }) => !isAside).map(button)}
      {asides.length > 0 && <span className="list-asides">{asides.map(button)}</span>}
    </div>
  );
}
