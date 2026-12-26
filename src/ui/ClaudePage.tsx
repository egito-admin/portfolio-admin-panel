/**
 * What Claude did for one request, and each text it changed, before and after, with only its own
 * changes marked, whatever people wrote around them meanwhile.
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { loadRequest, loadTexts } from '../claude.ts';
import { claudeFor, claudePath, countActions, standingOf, undoClaude, type Action, type ClaudeEdit, type ClaudeRequest } from '../content/claude.ts';
import { pageTitle } from '../content/mdx.ts';
import { pagePath } from '../content/paths.ts';
import { presentSource } from '../cv/api.ts';
import { hasPage, nounOf } from '../cv/library.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { useNews } from '../news.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace, type Source } from '../workspace.tsx';
import { ChangeList, ChangeListButton, CodeDrawer, Comparison } from './ChangeList.tsx';
import { ActionList } from './ClaudeActions.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { GameCompare } from './Compare.tsx';
import { CvSides, sideNow } from './CvCompare.tsx';
import { TextDiff } from './DiffView.tsx';
import { Divider } from './Divider.tsx';
import { CompareModes, DiffLegend } from './History.tsx';
import type { PreviewMode } from './Preview.tsx';
import { useNarrow } from './useNarrow.ts';
import { useStored } from './useStored.ts';

const LABELS: [string, string] = ['Without what Claude changed', 'Now'];
const WIDTHS: { value: PreviewMode; label: string }[] = [
  { value: 'desktop', label: 'Desktop' },
  { value: 'phone', label: 'Phone' },
];

export function ClaudePage({ id, item }: { id: string; item: string | null }) {
  const [request, setRequest] = useState<ClaudeRequest | null | undefined>(undefined);
  const [texts, setTexts] = useState<{ item: string; edits: ClaudeEdit[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read again as Claude goes on saving, or something is reverted.
  const read = useCallback(() => loadRequest(id).then((next) => (setRequest(next), setError(null)), (failure: Error) => setError(failure.message)), [id]);
  useEffect(() => void read(), [read]);
  useNews('claude', read);

  const written = useMemo(() => (request?.done ?? []).filter((action) => action.isText && !action.isGone), [request]);
  const items = [...new Map(written.map((action) => [action.item, action])).values()];
  const shown = items.find((action) => action.item === item) ?? items.find((action) => action.item === (request?.documentId ?? request?.game)) ?? items[0];
  const edits = written.filter((action) => action.item === shown?.item && action.revertedAt === null);
  const wanted = edits.map((action) => action.id).join();
  useEffect(() => {
    if (!shown) return;
    let current = true;
    loadTexts(edits).then((next) => current && setTexts({ item: shown.item, edits: next }), (failure: Error) => current && setError(failure.message));
    return () => {
      current = false;
    };
    // The ids say what there is to read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown?.item, wanted]);

  if (error) return <p className="error">{error}</p>;
  if (request === undefined) return <p className="hint compare-loading">Loading…</p>;
  if (!request) return <p className="empty">There's no such request anymore. One that changed nothing is deleted after a month.</p>;
  if (!request.done.length) return <p className="empty">Claude hasn't changed anything for this request.</p>;
  const about = <About request={request} items={items} shown={shown?.item} />;
  if (!shown) return <div className="page">{about}</div>;
  if (texts?.item !== shown.item) return <p className="hint compare-loading">Loading…</p>;
  return shown.kind === 'post' ? <OfGame key={shown.item} edits={texts.edits} slug={shown.item} about={about} /> : <OfCv key={shown.item} edits={texts.edits} id={shown.item} about={about} />;
}

interface Props {
  edits: ClaudeEdit[];
  about: ReactNode;
}

/** How much of the screen that takes at most, until someone drags the line under it. */
const ABOUT_SHARE = 1 / 3;

/** What was asked, what Claude said, everything it did, and which text is compared below. */
function About({ request, items, shown }: { request: ClaudeRequest; items: Action[]; shown: string | undefined }) {
  const { nameOf } = useWho();
  const standing = standingOf(request, Date.now());
  const [share, setShare] = useStored('claude-about-share', ABOUT_SHARE);
  return (
    <div className="claude-top" style={{ '--about': `${share * 100}%` } as CSSProperties}>
      <div className="claude-about">
        <details open={items.length !== 1 || request.done.length > 1}>
          <summary>
            <ClaudeIcon />
            <span className="claude-request-title">
              <strong>{request.instructions}</strong>
              <small>
                {nameOf(claudeFor(request.askedBy))}. {countActions(request.done.length)}
                {standing === 'quiet' && '. Interrupted, so part of it may be missing'}
              </small>
            </span>
          </summary>
          {request.summary && <p className="claude-words">{request.summary}</p>}
          <ActionList request={request} />
        </details>
        {items.length > 1 && (
          <nav className="row claude-items" aria-label="Which text to compare">
            {items.map((action) => (
              <a key={action.item} className={`button small${action.item === shown ? ' on' : ''}`} aria-current={action.item === shown || undefined} href={`#${claudePath(request.id)}?${action.item}`}>
                {action.name}
              </a>
            ))}
          </nav>
        )}
      </div>
      <Divider
        isFlat
        label="Between what Claude did and the comparison"
        within=".claude-top"
        variable="--about"
        value={share}
        initial={ABOUT_SHARE}
        limits={[0.12, 0.7]}
        step={0.04}
        sizeAt={(y, around) => {
          const [about, line] = [...around.children] as [HTMLElement, HTMLElement];
          return (y - line.offsetHeight / 2 - about.getBoundingClientRect().top) / around.parentElement!.clientHeight;
        }}
        css={(size) => `${size * 100}%`}
        onChange={setShare}
      />
    </div>
  );
}

function OfCv({ edits, id, about }: Props & { id: string }) {
  const { documents, error, follow } = useLibrary();
  useEffect(() => follow(id), [follow, id]);
  const cv = documents?.find((item) => item.id === id);
  const before = useMemo(() => cv && undoClaude(cv.content, edits).text, [cv, edits]);
  if (!documents) return error ? <p className="error">{error}</p> : <p className="hint compare-loading">Loading…</p>;
  if (!cv || before === undefined) return <div className="page">{about}<p className="empty">It doesn't exist anymore, so there's no text to compare.</p></div>;
  const layout = documents.find((item) => item.id === cv.layoutId);
  return (
    <CvSides
      isDrawn={hasPage(cv)}
      name={cv.name}
      title="only what Claude changed"
      left={{ key: `${cv.id} ${cv.version} before Claude`, label: LABELS[0], content: before, load: async () => ({ ...(await presentSource(cv, layout)), content: before }) }}
      right={sideNow(cv, LABELS[1], documents)}
      labels={LABELS}
      hint="What people changed is the same on both sides."
      controls={
        <a className="button small" href={`#/cvs/${id}`}>
          Open the {nounOf(cv)}
        </a>
      }
    >
      {about}
    </CvSides>
  );
}

function OfGame({ edits, slug, about }: Props & { slug: string }) {
  const ws = useWorkspace();
  const narrow = useNarrow();
  const [mode, setMode] = useState<PreviewMode>(narrow ? 'phone' : 'desktop');
  const [code, setCode] = useState(false);
  const path = pagePath(slug);
  const now = ws.textOf(path);
  const before = useMemo(() => (now === undefined ? undefined : undoClaude(now, edits).text), [now, edits]);
  const sides = useMemo<[Source, Source]>(
    () => [
      { textOf: (of) => (of === path ? before : ws.textOf(of)), urlOf: ws.urlOf },
      { textOf: ws.textOf, urlOf: ws.urlOf },
    ],
    [ws.textOf, ws.urlOf, path, before],
  );
  if (now === undefined || before === undefined) return <div className="page">{about}<p className="empty">This game doesn't exist anymore, so there's no text to compare.</p></div>;

  return (
    <Comparison>
      <header className="compare-bar">
        <strong className="compare-title">
          {pageTitle(now) ?? slug}
          <small> only what Claude changed</small>
        </strong>
        <span className="compare-spacer" />
        <CompareModes label="Page width" modes={WIDTHS} value={mode} onChange={setMode} />
        <ChangeListButton />
        <button type="button" className={`small ${code ? 'on' : ''}`} aria-pressed={code} onClick={() => setCode(!code)}>
          Code
        </button>
        <a className="button small" href={`#/games/${slug}`}>
          Open the game
        </a>
      </header>
      {about}
      <div className="compare-body">
        <ChangeList />
        {code && (
          <CodeDrawer>
            <DiffLegend labels={LABELS} />
            <TextDiff before={before} after={now} isNew={false} />
          </CodeDrawer>
        )}
        <div className="compare-main">
          <GameCompare slug={slug} mode={mode} before={sides[0]} after={sides[1]} replaced={[]} labels={LABELS} missing={['', '']} />
        </div>
      </div>
    </Comparison>
  );
}
