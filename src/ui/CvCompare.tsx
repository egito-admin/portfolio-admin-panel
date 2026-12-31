/**
 * Two CVs beside each other, or two versions of one (CvHistory.tsx): their pages with the
 * words only one of them has marked, and their text. A layout or a letter that's only text
 * has no page of its own, so for those it's the text alone. The board's card of a CV (CvCard.tsx) is made of the
 * same pieces.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { phraseChanges } from '../content/compare.ts';
import { cvComparePath } from '../content/history.ts';
import { presentSource, type CvDocument } from '../cv/api.ts';
import { readable } from '../cv/email.ts';
import type { Source } from '../cv/files.ts';
import { hasPage } from '../cv/library.ts';
import { useDrawing } from '../cv/useDrawing.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { ChangeList, ChangeListButton, CodeDrawer, Comparison, useListed, type ListedChange } from './ChangeList.tsx';
import { Column } from './Compare.tsx';
import { markPages, unitOfLines, unitPerLine } from './compareMarks.ts';
import { CvPage } from './CvPage.tsx';
import { SidebarButton } from './Sidebar.tsx';
import { TextDiff } from './DiffView.tsx';
import { DiffLegend, useHistory } from './History.tsx';

export interface Side {
  /** Changes when what it's drawn from does. */
  key: string;
  label: string;
  /** Where its heading leads, if anywhere. */
  href?: string;
  content: string;
  load: () => Promise<Source>;
}

/** A CV as it is now. */
export function sideNow(document: CvDocument, label: string, documents: CvDocument[]): Side {
  const layout = documents.find((item) => item.id === document.layoutId);
  return { key: `${document.id} ${document.version} ${layout?.id} ${layout?.version} ${document.role} ${document.job}`, label, content: document.content, load: () => presentSource(document, layout) };
}

interface Props {
  /** Compared by their pages too, and not only by their text. */
  isDrawn: boolean;
  name: string;
  /** After the name, what it's compared with. */
  title: string;
  /** Null when there was nothing before. */
  left: Side | null;
  right: Side;
  labels: [string, string];
  hint: ReactNode;
  /** Two CVs rather than two versions of one: what only moved isn't marked. */
  apart?: boolean;
  controls: ReactNode;
  children?: ReactNode;
}

export function CvSides({ isDrawn, name, title, left, right, labels, hint, apart, controls, children }: Props) {
  const [code, setCode] = useState(false);
  const diff = <CvTextDiff left={left} right={right} labels={labels} />;

  return (
    <Comparison>
      <header className="compare-bar">
        <SidebarButton list="cvs" />
        <strong className="compare-title">
          {name}
          <small> {title}</small>
        </strong>
        <span className="compare-spacer" />
        <ChangeListButton />
        {isDrawn && (
          <button type="button" className={`small ${code ? 'on' : ''}`} aria-pressed={code} onClick={() => setCode(!code)}>
            Code
          </button>
        )}
        {controls}
      </header>
      {children}
      <div className="compare-body">
        <ChangeList />
        {code && isDrawn && (
          <CodeDrawer onClose={() => setCode(false)}>
            {diff}
          </CodeDrawer>
        )}
        <div className="compare-main">
          {isDrawn ? (
            <CvPages left={left} right={right} labels={labels} hint={left && hint} apart={apart} empty="This is its first version." />
          ) : (
            <div className="compare-files">{diff}</div>
          )}
        </div>
      </div>
    </Comparison>
  );
}

/** The text of both sides, as a diff. */
export function CvTextDiff({ left, right, labels }: Pick<Props, 'left' | 'right' | 'labels'>) {
  return (
    <>
      <DiffLegend labels={labels} />
      {left?.content === right.content ? <p className="hint">The text is the same on both sides.</p> : <TextDiff before={readable(left?.content ?? '')} after={readable(right.content)} isNew={!left} />}
    </>
  );
}

/** Both pages, with the words only one of them has marked. Without a first one it's only the page, under what `empty` says. */
export function CvPages({ left, right, labels, hint, apart, empty }: Pick<Props, 'left' | 'right' | 'labels' | 'hint' | 'apart'> & { empty: ReactNode }) {
  const { highlight } = useHistory();
  const [pages, setPages] = useState<{ gone?: HTMLElement; new?: HTMLElement }>({});
  const [edits, setEdits] = useState<ListedChange[]>([]);
  useEffect(() => {
    if (!pages.gone || !pages.new) return;
    const { changes, clear } = markPages([pages.gone], [pages.new], { ...(apart ? { read: unitPerLine, changesOf: phraseChanges } : { read: unitOfLines }), isColored: highlight });
    setEdits(changes);
    return clear;
  }, [highlight, apart, pages]);
  // Between two CVs nothing says which wording became which, so each side has its own.
  useListed(apart ? edits.map((edit) => ({ ...edit, what: '', group: `Only in ${labels[edit.before?.length ? 0 : 1]}` })) : edits);
  const drawn = (side: 'gone' | 'new') => (page: HTMLElement) => setPages((now) => ({ ...now, [side]: page }));
  const heading = (side: Side | null, label: string) => (side?.href ? <a href={side.href}>{label}</a> : label);
  return (
    <>
      <p className="compare-hint">
        {hint} {!left && empty}
      </p>
      <div className={`compare-columns${left ? '' : ' single'}`}>
        {left && (
          <Column which="gone" label={heading(left, labels[0])}>
            <Drawn key={left.key} side={left} onDrawn={drawn('gone')} />
          </Column>
        )}
        <Column which="new" label={heading(right, labels[1])}>
          <Drawn key={right.key} side={right} onDrawn={drawn('new')} />
        </Column>
      </div>
    </>
  );
}

function Drawn({ side, onDrawn }: { side: Side; onDrawn: (page: HTMLElement) => void }) {
  const [source, setSource] = useState<Source | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // It's made again for another key, so what it's drawn from is read once.
  const load = useRef(side.load);
  useEffect(() => {
    let here = true;
    load.current().then(
      (next) => here && setSource(next),
      (problem: Error) => here && setFailure(problem.message),
    );
    return () => {
      here = false;
    };
  }, []);
  const { svg, error, problems } = useDrawing(source);
  return (
    <div className="preview">
      <div className="preview-box">{svg ? <CvPage svg={svg} title={side.label} onDrawn={onDrawn} /> : <p className="empty">{failure ?? error ?? problems[0]?.message ?? 'Drawing…'}</p>}</div>
    </div>
  );
}

/** What the marks mean between two CVs. */
export const PAIR_HINT = "Red is wording that only the first one has, and green only the second one. What's in both isn't marked, even in another place.";

/** Two CVs, or two layouts, as they are now. It follows the edits of anyone who has one open. */
export function CvPairPage({ id, other }: { id: string; other: string }) {
  const { documents, error, follow } = useLibrary();
  const find = (which: string | null | undefined) => documents?.find((item) => item.id === which);
  const [one, two] = [find(id), find(other)];
  const watched = [...new Set([id, other, one?.layoutId, two?.layoutId].filter(Boolean))].join(' ');
  useEffect(() => {
    const stops = watched.split(' ').map(follow);
    return () => stops.forEach((stop) => stop());
  }, [watched, follow]);

  if (!documents) return error ? <p className="error">{error}</p> : <p className="hint compare-loading">Loading…</p>;
  if (!one || !two) return <p className="empty">One of these CVs doesn't exist anymore.</p>;
  const side = (cv: CvDocument): Side => ({ ...sideNow(cv, cv.name, documents), href: `#/cvs/${cv.id}` });
  return (
    <CvSides
      // A layout and a letter that's only text have no page, so with one of those it's by the text.
      isDrawn={hasPage(one) && hasPage(two)}
      name={one.name}
      title={`compared with ${two.name}`}
      left={side(one)}
      right={side(two)}
      labels={[one.name, two.name]}
      apart
      hint={PAIR_HINT}
      controls={
        <a className="button small" href={`#${cvComparePath(other, id)}`}>
          Swap sides
        </a>
      }
    />
  );
}
