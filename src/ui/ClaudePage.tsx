/**
 * Only what Claude changed for one request, before and after, whatever people wrote around it
 * meanwhile. Undoing it is one more edit, so it reaches everyone who has the text open, and it
 * leaves the others' words alone.
 */
import { useEffect, useMemo, useState } from 'react';
import { loadRequest, stop, useRequests } from '../claude.ts';
import { claudeFor, standingOf, withoutClaude, type ClaudeEdit, type ClaudeRequest } from '../content/claude.ts';
import { pageTitle } from '../content/mdx.ts';
import { pagePath } from '../content/paths.ts';
import { openText, presentSource } from '../cv/api.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace, type Source } from '../workspace.tsx';
import { ChangeList, ChangeListButton, CodeDrawer, Comparison } from './ChangeList.tsx';
import { useClaudeWorksOn, useGotIt } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { GameCompare } from './Compare.tsx';
import { useConfirm } from './Confirm.tsx';
import { CvSides, sideNow } from './CvCompare.tsx';
import { TextDiff } from './DiffView.tsx';
import { CompareModes, DiffLegend } from './History.tsx';
import type { PreviewMode } from './Preview.tsx';
import { useNarrow } from './useNarrow.ts';

const LABELS: [string, string] = ['Without what Claude changed', 'Now'];
const WIDTHS: { value: PreviewMode; label: string }[] = [
  { value: 'desktop', label: 'Desktop' },
  { value: 'phone', label: 'Phone' },
];

export function ClaudePage({ id }: { id: string }) {
  const [read, setRead] = useState<{ request: ClaudeRequest; edits: ClaudeEdit[] } | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // Read again as Claude goes on saving.
  const saves = useRequests().find((request) => request.id === id)?.saves;
  useEffect(() => {
    let current = true;
    loadRequest(id).then((next) => current && (setRead(next), setError(null)), (failure: Error) => current && setError(failure.message));
    return () => {
      current = false;
    };
  }, [id, saves]);

  if (error) return <p className="error">{error}</p>;
  if (read === undefined) return <p className="hint compare-loading">Loading…</p>;
  if (!read) return <p className="empty">This request isn't kept anymore. They're deleted after a month.</p>;
  if (!read.edits.length) return <p className="empty">Claude hasn't changed anything for this request.</p>;
  return read.request.game ? <OfGame {...read} slug={read.request.game} /> : <OfCv {...read} id={read.request.documentId!} />;
}

interface Props {
  request: ClaudeRequest;
  edits: ClaudeEdit[];
}

/** What was asked, what Claude said, and the button that undoes it. */
function About({ request, nothing, undo }: { request: ClaudeRequest; /** Nothing Claude changed is left in the text. */ nothing: boolean; undo: (() => Promise<unknown>) | null }) {
  const { nameOf } = useWho();
  const [dialog, confirm] = useConfirm();
  const isWorking = useClaudeWorksOn([request.game ? { game: request.game } : { documentId: request.documentId! }]);
  const isUnfinished = !isWorking && standingOf(request, Date.now()) === 'quiet';
  const { gotIt } = useGotIt();
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });
  const run = async () => {
    const yes = await confirm({ title: 'Undo what Claude changed?', body: <p>Its edits come out of the text. What people wrote stays, also where they changed Claude's words since.</p>, action: 'Undo it' });
    if (!yes) return;
    setState({ busy: true });
    // One that never finished is over with that, so its chat can't bring back what was undone.
    await undo!()
      .then(() => {
        gotIt(isUnfinished ? { ...request, stoppedAt: 'now' } : request);
        return isUnfinished ? stop(request.id) : undefined;
      })
      .then(() => setState({ busy: false }), (failure: Error) => setState({ busy: false, error: failure.message }));
  };
  return (
    <div className="notice-bar claude-bar">
      {dialog}
      <ClaudeIcon />
      <span className="claude-said">
        <strong>{nameOf(claudeFor(request.askedBy))}</strong>
        <small>Asked for: {request.instructions}</small>
        {request.summary && <small>Claude said: {request.summary}</small>}
        {isUnfinished && !nothing && <small>It stopped before it finished, so part of that may be missing.</small>}
        {state.error && <small className="error">{state.error}</small>}
      </span>
      {nothing ? (
        <small>Nothing Claude changed is in the text anymore.</small>
      ) : (
        undo && (
          <button type="button" className="small" disabled={state.busy || isWorking} title={isWorking ? "Claude is still writing. Wait until it's done, or press Stop in the editor." : undefined} onClick={run}>
            {state.busy ? 'Undoing…' : 'Undo what Claude changed'}
          </button>
        )
      )}
    </div>
  );
}

function OfCv({ request, edits, id }: Props & { id: string }) {
  const { documents, error, follow } = useLibrary();
  useEffect(() => follow(id), [follow, id]);
  const cv = documents?.find((item) => item.id === id);
  const before = useMemo(() => cv && withoutClaude(cv.content, edits), [cv, edits]);
  if (!documents) return error ? <p className="error">{error}</p> : <p className="hint compare-loading">Loading…</p>;
  if (!cv || before === undefined) return <p className="empty">This CV doesn't exist anymore.</p>;
  const layout = documents.find((item) => item.id === cv.layoutId);
  const canEdit = cv.frozenAt === null && cv.status !== 'trashed';
  return (
    <CvSides
      kind={cv.kind}
      name={cv.name}
      title="only what Claude changed"
      left={{ key: `${cv.id} ${cv.version} before Claude`, label: LABELS[0], content: before, load: async () => ({ ...(await presentSource(cv, layout)), content: before }) }}
      right={sideNow(cv, LABELS[1], documents)}
      labels={LABELS}
      hint="What people changed is the same on both sides."
      controls={
        <a className="button small" href={`#/cvs/${id}`}>
          Open the {cv.kind === 'cv' ? 'CV' : 'layout'}
        </a>
      }
    >
      <About request={request} nothing={before === cv.content} undo={canEdit ? async () => (await openText(cv)).replace(before) : null} />
    </CvSides>
  );
}

function OfGame({ request, edits, slug }: Props & { slug: string }) {
  const ws = useWorkspace();
  const narrow = useNarrow();
  const [mode, setMode] = useState<PreviewMode>(narrow ? 'phone' : 'desktop');
  const [code, setCode] = useState(false);
  const path = pagePath(slug);
  const now = ws.textOf(path);
  const before = useMemo(() => (now === undefined ? undefined : withoutClaude(now, edits)), [now, edits]);
  const sides = useMemo<[Source, Source]>(
    () => [
      { textOf: (of) => (of === path ? before : ws.textOf(of)), urlOf: ws.urlOf },
      { textOf: ws.textOf, urlOf: ws.urlOf },
    ],
    [ws.textOf, ws.urlOf, path, before],
  );
  if (now === undefined || before === undefined) return <p className="empty">This game doesn't exist anymore.</p>;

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
      <About request={request} nothing={before === now} undo={() => ws.saveText(path, before, now)} />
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
