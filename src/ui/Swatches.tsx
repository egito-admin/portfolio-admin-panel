/** A row of colors to pick one from, and a person's own color, which opens them. */
import { useState } from 'react';
import { setMemberColor, type Member } from '../api.ts';
import { PERSON_COLORS } from '../content/colors.ts';
import { readPeople } from '../people.ts';

interface Swatch<T> {
  value: T;
  label: string;
  /** What it looks like, when the value isn't a color itself. Undefined draws an empty one. */
  paint?: string;
}

export function Swatches<T extends string | null>({ label, colors, value, onChange }: { label: string; colors: readonly Swatch<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <span className="swatches" role="group" aria-label={label}>
      {colors.map((color) => (
        <button
          key={color.value}
          type="button"
          className={color.value === null ? 'none' : ''}
          style={{ background: color.paint ?? color.value ?? undefined }}
          title={color.label}
          aria-label={color.label}
          aria-pressed={color.value === value}
          onClick={() => onChange(color.value)}
        />
      ))}
    </span>
  );
}

/** The colors someone can have. One that others have already says whose it is. */
export function PersonColors({ member, people }: { member: Member; people: Member[] }) {
  const [error, setError] = useState<string | null>(null);
  const colors = PERSON_COLORS.map(({ value, label }) => {
    const taken = people.filter((other) => other.userId !== member.userId && other.color === value).map((other) => other.displayName || other.email);
    return { value: value as string, label: taken.length ? `${label}, which ${taken.join(' and ')} also ${taken.length === 1 ? 'has' : 'have'}` : label };
  });
  return (
    <>
      <Swatches
        label="Color"
        colors={colors}
        value={member.color}
        onChange={async (color) => {
          try {
            await setMemberColor(member.userId, color);
            await readPeople();
            setError(null);
          } catch (failure) {
            setError((failure as Error).message);
          }
        }}
      />
      {error && <p className="error">{error}</p>}
    </>
  );
}
