/**
 * What changed on a comparison screen, as a list that leads to each change. Whatever draws a
 * part of the comparison (a page, a diff, the settings) says what changed in it and how to get
 * there, with useListed(). The button in the bar opens the list beside the pages, so it covers
 * nothing, and on a phone it's a sheet that closes once a change is picked.
 */
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Segment } from '../content/diff.ts';
import { useCloseRequest } from './useCloseRequest.ts';
import { useNarrow } from './useNarrow.ts';

export interface ListedChange {
  /** The heading it goes under, like the part of the page it's in. */
  group?: string;
  /** What it's about, when the words that changed don't say it, like a color or a file. */
  label?: string;
  /** What happened to it. Left out, it's told from which side has words. */
  what?: string;
  before?: Segment[];
  after?: Segment[];
  /** Shows it on the screen. */
  go: () => void;
}

interface Report {
  put: (id: string, changes: ListedChange[]) => void;
  drop: (id: string) => void;
}

const ReportContext = createContext<Report | null>(null);
const ListContext = createContext<{ changes: ListedChange[]; isOpen: boolean; setOpen: (open: boolean) => void } | null>(null);

/** A comparison screen, whose parts can list what changed in them. */
export function Comparison({ children }: { children: ReactNode }) {
  // In the order they were drawn, which is the order on the screen.
  const [lists, setLists] = useState<ReadonlyMap<string, ListedChange[]>>(new Map());
  const [isOpen, setOpen] = useState(false);
  const put = useCallback((id: string, changes: ListedChange[]) => setLists((before) => new Map(before).set(id, changes)), []);
  const drop = useCallback(
    (id: string) =>
      setLists((before) => {
        const rest = new Map(before);
        rest.delete(id);
        return rest;
      }),
    [],
  );
  const report = useMemo(() => ({ put, drop }), [put, drop]);
  const list = useMemo(() => ({ changes: [...lists.values()].flat(), isOpen, setOpen }), [lists, isOpen]);
  return (
    <ReportContext value={report}>
      <ListContext value={list}>
        <div className="compare">{children}</div>
      </ListContext>
    </ReportContext>
  );
}

/** Puts changes in the screen's list, as long as whatever calls this is on it. Elsewhere it does nothing. */
export function useListed(changes: ListedChange[]) {
  const report = useContext(ReportContext);
  const id = useId();
  const latest = useRef(changes);
  latest.current = changes;
  // Told again only when what the list shows changes, and each still goes where it is by then.
  const said = JSON.stringify(changes);
  useEffect(() => {
    report?.put(id, latest.current.map((change, index) => ({ ...change, go: () => latest.current[index]?.go() })));
  }, [report, id, said]);
  useEffect(() => () => report?.drop(id), [report, id]);
}

/** A part of the screen whose changes are listed already, or aren't what's being compared. */
export const Unlisted = ({ children }: { children: ReactNode }) => <ReportContext value={null}>{children}</ReportContext>;

/** The code beside a drawn page, or over it on a phone. The page already lists the same changes, so this doesn't. */
export function CodeDrawer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useCloseRequest(onClose, useNarrow());
  return (
    <Unlisted>
      <aside className="compare-code" aria-label="Code">
        {children}
      </aside>
    </Unlisted>
  );
}

/** Opens the list, from the screen's bar. */
export function ChangeListButton() {
  const { changes, isOpen, setOpen } = useContext(ListContext)!;
  return (
    <button type="button" className={`small ${isOpen ? 'on' : ''}`} aria-pressed={isOpen} disabled={!changes.length && !isOpen} title={changes.length ? 'A list of the changes. Press one to go to it.' : 'Nothing to list here'} onClick={() => setOpen(!isOpen)}>
      What changed{changes.length > 0 && ` (${changes.length})`}
    </button>
  );
}

const Words = ({ segments, side }: { segments: Segment[]; side: 'gone' | 'new' }) => (
  <span className={`compare-value ${side}`}>{segments.map(({ text, changed }, index) => (changed ? <mark key={index}>{text}</mark> : <span key={index}>{text}</span>))}</span>
);

const whatOf = ({ what, before, after }: ListedChange) => what ?? (before?.length && after?.length ? 'Edited' : before?.length ? 'Removed' : after?.length ? 'Added' : 'Spacing');

/** The list, at the start of the screen's body. */
export function ChangeList() {
  const { changes, isOpen, setOpen } = useContext(ListContext)!;
  const narrow = useNarrow();
  useCloseRequest(() => setOpen(false), narrow && isOpen);
  const [picked, setPicked] = useState<number | null>(null);
  if (!isOpen) return null;

  const groups: { title?: string; items: { change: ListedChange; index: number }[] }[] = [];
  changes.forEach((change, index) => {
    const last = groups.at(-1);
    if (last && last.title === change.group) last.items.push({ change, index });
    else groups.push({ title: change.group, items: [{ change, index }] });
  });
  const go = (change: ListedChange, index: number) => {
    setPicked(index);
    if (narrow) setOpen(false);
    change.go();
  };

  return (
    <aside className="compare-list" aria-label="What changed">
      <header>
        <strong>What changed</strong>
        <button type="button" className="close" aria-label="Close the list" onClick={() => setOpen(false)}>
          ✕
        </button>
      </header>
      {!changes.length && <p className="hint">Nothing to list here.</p>}
      {groups.map(({ title, items }) => (
        <section key={items[0].index}>
          {title && <h3>{title}</h3>}
          <ul>
            {items.map(({ change, index }) => (
              <li key={index}>
                <button type="button" className={picked === index ? 'on' : ''} aria-current={picked === index || undefined} onClick={() => go(change, index)}>
                  <small>{whatOf(change)}</small>
                  {change.label && <strong>{change.label}</strong>}
                  {Boolean(change.before?.length) && <Words segments={change.before!} side="gone" />}
                  {Boolean(change.after?.length) && <Words segments={change.after!} side="new" />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  );
}

/** Scrolls to something on the screen and blinks it. */
export function showElement(element: Element | null | undefined) {
  if (!element) return;
  element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  blink(element);
}

export const blink = (element: Element) => element.animate([{ backgroundColor: 'rgb(120 169 255 / 0.6)', opacity: 0.5 }, { opacity: 1 }], { duration: 1400, easing: 'ease-out' });
