/** The stage of an application as a colored button, and what it opens to move it. */
import type { MouseEvent } from 'react';
import { STAGES, type Look } from '../jobs/stages.ts';

export const lookOf = (look: Look) => `stage-${look}`;

/** A color with a name. It's a button when a press does something. */
export function Pill({ look, label, name, onOpen, disabled }: { look: Look; label: string; /** What it's for, for who only hears it. */ name?: string; onOpen?: (event: MouseEvent) => void; disabled?: boolean }) {
  const inside = (
    <>
      <i className="stage-dot" />
      {label}
    </>
  );
  if (!onOpen) return <span className={`stage ${lookOf(look)}`}>{inside}</span>;
  return (
    <button type="button" className={`stage ${lookOf(look)}`} aria-haspopup="menu" aria-label={name && `${name}: ${label}`} title={name} disabled={disabled} onClick={onOpen}>
      {inside}
    </button>
  );
}

export function StagePill({ status, isShort, onOpen }: { status: string; isShort?: boolean; /** Left out when it can't be moved now. */ onOpen?: (event: MouseEvent) => void }) {
  const { label, short, look } = STAGES[status]!;
  return <Pill look={look} label={(isShort && short) || label} name="Change the stage" onOpen={onOpen} />;
}
