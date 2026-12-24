/**
 * The line between two parts of a page, dragged left or right to resize them, or up and down when
 * one is over the other. The arrow keys move it too, and a double click puts it back. The size is a CSS variable on an element
 * around both parts. A drag sets it there directly, so the page doesn't draw itself again on
 * each move, and only where it ends is reported.
 */
import { useRef, type CSSProperties, type PointerEvent } from 'react';

interface Props {
  label: string;
  className?: string;
  /** The element that holds the variable, by its selector. */
  within: string;
  variable: string;
  value: number;
  /** What a double click puts back. */
  initial: number;
  limits: [least: number, most: number];
  /** How far an arrow key moves it. */
  step: number;
  /** It lies between a part and the one below it. */
  isFlat?: boolean;
  /** The size that puts the middle of the line at `at`, from the window's left, or its top for a flat one. */
  sizeAt: (at: number, around: HTMLElement) => number;
  css: (value: number) => string;
  onChange: (value: number) => void;
}

export function Divider({ label, className = '', within, variable, value, initial, limits: [least, most], step, isFlat = false, sizeAt, css, onChange }: Props) {
  /** How far from the middle of the line it was grabbed, so it doesn't jump, and where it is now. */
  const drag = useRef<{ off: number; value: number } | null>(null);
  const pointer = (event: PointerEvent) => (isFlat ? event.clientY : event.clientX);
  const keep = (next: number) => Math.min(most, Math.max(least, next));

  const move = (event: PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    const around = event.currentTarget.closest<HTMLElement>(within)!;
    drag.current.value = keep(sizeAt(pointer(event) - drag.current.off, around));
    around.style.setProperty(variable, css(drag.current.value));
  };
  const drop = () => {
    if (drag.current && drag.current.value !== value) onChange(drag.current.value);
    drag.current = null;
  };

  return (
    <div
      className={`divider ${isFlat ? 'flat ' : ''}${className}`}
      role="separator"
      aria-orientation={isFlat ? 'horizontal' : 'vertical'}
      aria-label={label}
      aria-valuenow={Math.round((100 * (value - least)) / (most - least))}
      title="Drag to resize. Double-click to put it back."
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        // Or the drag would select text.
        event.preventDefault();
        const { left, width, top, height } = event.currentTarget.getBoundingClientRect();
        drag.current = { off: pointer(event) - (isFlat ? top + height / 2 : left + width / 2), value };
        // The moves keep coming here over the page's frame too.
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={move}
      onLostPointerCapture={drop}
      onDoubleClick={() => onChange(initial)}
      onKeyDown={(event) => {
        const [back, on] = isFlat ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
        if (event.key !== back && event.key !== on) return;
        event.preventDefault();
        onChange(keep(value + (event.key === on ? step : -step)));
      }}
    />
  );
}

/** How much of an editor's width the text takes, as its --split variable. */
export const splitOf = (share: number) => ({ '--split': `${share * 100}%` }) as CSSProperties;

/** The line between an editor's text and the page it makes. */
export function SplitDivider({ label, value, initial = 0.5, onChange }: { label: string; value: number; initial?: number; onChange: (value: number) => void }) {
  return (
    <Divider
      label={label}
      within=".editor"
      variable="--split"
      value={value}
      initial={initial}
      limits={[0.2, 0.8]}
      step={0.02}
      sizeAt={(x, around) => {
        const { left, width } = around.getBoundingClientRect();
        const edge = parseFloat(getComputedStyle(around).paddingLeft);
        return (x - left - edge) / (width - 2 * edge);
      }}
      css={(share) => `${share * 100}%`}
      onChange={onChange}
    />
  );
}
