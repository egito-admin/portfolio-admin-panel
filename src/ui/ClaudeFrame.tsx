/** The box where something is asked of Claude, over the page until it's closed: its header, its place, and which app its button opens. */
import { useState, type HTMLAttributes, type ReactNode } from 'react';
import { useClaudeApp } from '../claude.ts';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { onComputer } from './ClaudeSend.tsx';
import { Menu, pointOf, type Point } from './Menu.tsx';
import { useCloseRequest } from './useCloseRequest.ts';
import { useFloating } from './useFloating.tsx';
import { useNarrow } from './useNarrow.ts';

interface Props {
  /** What its place is kept under in this browser. */
  id: string;
  title: string;
  /** Its whole name, for who can't see what it's over. */
  label: string;
  /** What the close button says, when what's written in it stays. */
  closeTitle?: string;
  /** It's as tall as what's in it. */
  isShort: boolean;
  onClose: () => void;
  children: ReactNode;
  /** What opens over it. */
  popups?: ReactNode;
  /** Something is being dragged over it. */
  isOver?: boolean;
  drop?: HTMLAttributes<HTMLElement>;
}

/** In a corner until it's dragged elsewhere, and at the bottom of a phone. */
export function ClaudeFrame({ id, title, label, closeTitle = 'Close', isShort, onClose, children, popups, isOver, drop }: Props) {
  const narrow = useNarrow();
  const [folded, setFolded] = useState(false);
  useCloseRequest(onClose, narrow && !folded);
  const floating = useFloating({ key: id, initial: { side: 'right', x: 16, end: 'bottom', y: 16, width: 368, height: null }, least: { width: 352, height: 220 }, isShort: folded || isShort });
  const other = floating.place.side === 'right' ? 'left' : 'right';
  return (
    <section
      data-floating=""
      style={narrow ? undefined : floating.style}
      className={`claude-box${narrow ? ' sheet' : floating.isInCorner ? ` at-${floating.place.side}` : ''}${folded ? ' folded' : ''}${isOver ? ' over' : ''}`}
      aria-label={label}
      // On a computer it stays open beside the text, so only an Escape pressed in it is for it. Keys pressed in what opens from it come through here too, and are for that.
      onKeyDown={(event) => !narrow && event.key === 'Escape' && event.currentTarget.contains(event.target as Node) && onClose()}
      {...drop}
    >
      <header {...(narrow ? {} : floating.header)}>
        <ClaudeIcon />
        <strong title={title}>{title}</strong>
        {!narrow && (
          <button type="button" className="ghost small" aria-label={`Move it to the ${other} corner`} title={`Move it to the ${other} corner. You can also drag it from here, and resize it from its edges.`} onClick={() => floating.toCorner(other)}>
            {other === 'left' ? '←' : '→'}
          </button>
        )}
        <button type="button" className="ghost small" aria-expanded={!folded} aria-label={folded ? 'Open it again' : 'Make it small'} title={folded ? 'Open it again' : 'Make it small'} onClick={() => setFolded(!folded)}>
          {folded ? '▴' : '▾'}
        </button>
        <button type="button" className="ghost small" aria-label="Close" title={closeTitle} onClick={onClose}>
          ✕
        </button>
      </header>
      {/* Hidden and not gone, so the cursor and the scrolling stay where they were. */}
      <div hidden={folded}>{children}</div>
      {!narrow && floating.grips}
      {popups}
    </section>
  );
}

/** Changes which app the button opens. On phones there's only claude.ai. */
export function AppSwitch({ onError }: { onError: (message: string) => void }) {
  const [app, pick] = useClaudeApp();
  /** Where its menu is open. */
  const [at, setAt] = useState<Point | null>(null);
  if (!onComputer()) return null;
  return (
    <>
      <button type="button" className="ghost small claude-switch" aria-haspopup="menu" onClick={(event) => setAt(pointOf(event))}>
        {app === 'desktop' ? 'Prefer working on claude.ai?' : 'Prefer working in the app?'}
      </button>
      {at && (
        <Menu
          label="Where you work with Claude"
          at={at}
          items={[{ label: app === 'desktop' ? 'Switch the app button to claude.ai' : 'Switch the claude.ai button to the app', run: () => void pick(app === 'desktop' ? 'web' : 'desktop').catch((failure: Error) => onError(failure.message)) }]}
          onClose={() => setAt(null)}
        />
      )}
    </>
  );
}
