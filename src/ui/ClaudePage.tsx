/**
 * What Claude did for one request, and each text it changed, before and after, with only its own
 * changes marked, whatever people wrote around them meanwhile.
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { dropClips, MAX_CHAT_FILES } from '../attachments.ts';
import { attach, loadAskedPdfs, loadFiles, loadRequest, loadTexts } from '../claude.ts';
import { claudeFor, claudePath, countDone, fileOf, isCompared, itemPath, standingOf, textKey, undoClaude, type Action, type AskedPdf, type ClaudeEdit, type ClaudeRequest, type SentFile } from '../content/claude.ts';
import { cvTitle } from '../content/cvs.ts';
import { undoFile } from '../content/undoFile.ts';
import { pageTitle } from '../content/mdx.ts';
import { pagePath } from '../content/paths.ts';
import { presentSource } from '../cv/api.ts';
import { hasPage, nounOf } from '../cv/library.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { loadAnswer } from '../jobs/answers.ts';
import { useNews } from '../news.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace, type Source } from '../workspace.tsx';
import { useAttachments } from './Attachments.tsx';
import { ChangeList, ChangeListButton, CodeDrawer, Comparison } from './ChangeList.tsx';
import { ActionList } from './ClaudeActions.tsx';
import { Holds } from './ClaudeHolds.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { GameCompare, SettingsCompare } from './Compare.tsx';
import { CvSides, sideNow } from './CvCompare.tsx';
import { TextDiff } from './DiffView.tsx';
import { Divider } from './Divider.tsx';
import { CompareModes, DiffLegend } from './History.tsx';
import { PlainCompare } from './Markdown.tsx';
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

  const written = useMemo(() => (request?.done ?? []).filter(isCompared), [request]);
  const items = [...new Map(written.map((action) => [textKey(action), action])).values()];
  const shown = items.find((action) => textKey(action) === item) ?? items.find((action) => action.item === (request?.documentId ?? request?.game)) ?? items[0];
  const edits = written.filter((action) => shown && textKey(action) === textKey(shown) && action.revertedAt === null);
  const wanted = edits.map((action) => action.id).join();
  useEffect(() => {
    if (!shown) return;
    let current = true;
    loadTexts(edits).then((next) => current && setTexts({ item: textKey(shown), edits: next }), (failure: Error) => current && setError(failure.message));
    return () => {
      current = false;
    };
    // The ids say what there is to read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown && textKey(shown), wanted]);

  if (error) return <p className="error">{error}</p>;
  if (request === undefined) return <p className="hint compare-loading">Loading…</p>;
  if (!request) return <p className="empty">There's no such request anymore. One that changed nothing is deleted after a month.</p>;
  const about = <About request={request} items={items} shown={shown && textKey(shown)} />;
  if (!shown) return <div className="page">{about}</div>;
  if (texts?.item !== textKey(shown)) return <p className="hint compare-loading">Loading…</p>;
  if (shown.kind === 'answer') return <OfAnswer key={shown.item} edits={texts.edits} action={shown} about={about} />;
  if (shown.kind === 'site') return <OfSetting key={textKey(shown)} edits={texts.edits} action={shown} about={about} />;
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
        <details open={items.length !== 1 || request.done.length + request.proposed.length > 1}>
          <summary>
            <ClaudeIcon />
            <span className="claude-request-title">
              <strong>{request.instructions}</strong>
              <small>
                {nameOf(claudeFor(request.askedBy))}{request.fromChat && ', asked in a chat'}. {countDone(request)}
                {standing === 'quiet' && '. Interrupted, so part of it may be missing'}
              </small>
            </span>
          </summary>
          <Holds request={request} />
          <Sent request={request} />
          {request.summary && <p className="claude-words">{request.summary}</p>}
          <ActionList request={request} />
          <Pdfs request={request} />
        </details>
        {items.length > 1 && (
          <nav className="row claude-items" aria-label="Which text to compare">
            {items.map((action) => (
              <a key={textKey(action)} className={`button small${textKey(action) === shown ? ' on' : ''}`} aria-current={textKey(action) === shown || undefined} href={`#${claudePath(request.id)}?${textKey(action)}`}>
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

/** The files that came along, with a way to add more to a request from a chat: what's sent only there never gets to the panel. */
function Sent({ request }: { request: ClaudeRequest }) {
  const { me } = useWho();
  const { id } = request;
  const [files, setFiles] = useState<Pick<SentFile, 'name' | 'type'>[]>([]);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(() => loadFiles(id).then((next) => (setFiles(next), setError(null)), (failure: Error) => setError(failure.message)), [id]);
  useEffect(() => void read(), [read]);
  useNews('claude', read);
  const canAdd = request.fromChat && request.askedBy === me && request.stoppedAt === null;
  const attached = useAttachments({
    files,
    most: MAX_CHAT_FILES,
    isOff: !canAdd,
    add: async (file) => {
      try {
        await attach(id, file);
      } catch (failure) {
        if (file.object) await dropClips([file.object]);
        throw failure;
      }
      await read();
    },
  });
  if (!canAdd && !files.length) return error ? <p className="error">{error}</p> : null;
  return (
    <section className={`claude-sent${attached.isOver ? ' over' : ''}`} aria-label="Files for Claude" tabIndex={-1} {...(canAdd ? { ...attached.drop, onPaste: attached.onPaste } : {})}>
      {canAdd && <p className="hint">Claude can only put a picture or a clip on the site if you add it here, not in the chat. Then tell it in the chat that it's here.</p>}
      {attached.list}
      {canAdd && <div className="row claude-along">{attached.button}</div>}
      {attached.popups}
      {(attached.error ?? error) && <p className="error">{attached.error ?? error}</p>}
    </section>
  );
}

/** The PDFs for the site it asked for that wait to be made, couldn't be, or have something to look at. */
function Pdfs({ request }: { request: ClaudeRequest }) {
  const { me, nameOf } = useWho();
  const { id } = request;
  const [pdfs, setPdfs] = useState<AskedPdf[]>([]);
  // Without them the page only doesn't say how one went.
  const read = useCallback(() => loadAskedPdfs(id).then(setPdfs, () => {}), [id]);
  useEffect(() => void read(), [read]);
  useNews('claude', read);
  /** What the checks found only matters until the PDF is published or taken back. */
  const isWaiting = (path: string) => request.done.some(({ kind, item, settledAt, revertedAt }) => kind === 'pdf' && item === path && !settledAt && !revertedAt);
  const shown = pdfs.filter(({ path, doneAt, problem, notes }) => !doneAt || problem || (notes && isWaiting(path)));
  if (!shown.length) return null;
  return (
    <ul className="claude-pdfs" aria-label="PDFs for the site">
      {shown.map(({ id: pdf, documentId, path, doneAt, problem, notes }) => (
        <li key={pdf}>
          <strong>
            PDF for the site's {cvTitle(path)}, from <a href={`#/cvs/${documentId}`}>this CV</a>
          </strong>
          {!doneAt && <small>{request.stoppedAt ? "It won't be made, since the request was stopped." : request.askedBy === me ? 'The panel is making it.' : `It's made once ${nameOf(request.askedBy)} has the panel open.`}</small>}
          {problem && <small className="error">It wasn't made. {problem}</small>}
          {notes && <small className="warning">Look at this before you approve it: {notes}</small>}
        </li>
      ))}
    </ul>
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

/** An answer to a job's form, as it reads. */
function OfAnswer({ edits, action, about }: Props & { action: Action }) {
  const { item, name } = action;
  /** Undefined until it's read, and null once it's deleted. */
  const [now, setNow] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(() => loadAnswer(item).then((answer) => (setNow(answer?.answer ?? null), setError(null)), (failure: Error) => setError(failure.message)), [item]);
  useEffect(() => void read(), [read]);
  useNews('claude', read);
  useNews('jobs', read);
  const before = useMemo(() => (typeof now === 'string' ? undoClaude(now, edits).text : undefined), [now, edits]);
  if (error) return <p className="error">{error}</p>;
  if (now === null) return <div className="page">{about}<p className="empty">This answer doesn't exist anymore, so there's no text to compare.</p></div>;
  if (now === undefined || before === undefined) return <p className="hint compare-loading">Loading…</p>;
  return (
    <Comparison>
      <header className="compare-bar">
        <strong className="compare-title">
          {name}
          <small> only what Claude changed</small>
        </strong>
        <span className="compare-spacer" />
        <ChangeListButton />
        <a className="button small" href={`#${itemPath(action)}`}>
          Open the jobs
        </a>
      </header>
      {about}
      <div className="compare-body">
        <ChangeList />
        <div className="compare-main">
          <PlainCompare before={before} after={now} labels={LABELS} />
        </div>
      </div>
    </Comparison>
  );
}

/** One of the site's settings, drawn the way its card compares it. */
function OfSetting({ edits, action, about }: Props & { action: Action }) {
  const ws = useWorkspace();
  const [code, setCode] = useState(false);
  const path = fileOf(action)!;
  const now = ws.textOf(path);
  const before = useMemo(() => (now === undefined ? undefined : undoFile(path, now, edits).text), [path, now, edits]);
  const side = useMemo<Source>(() => ({ textOf: (of) => (of === path ? before : ws.textOf(of)), urlOf: ws.urlOf }), [ws.textOf, ws.urlOf, path, before]);
  if (now === undefined || before === undefined) return <p className="hint compare-loading">Loading…</p>;
  return (
    <Comparison>
      <header className="compare-bar">
        <strong className="compare-title">
          {action.name}
          <small> only what Claude changed</small>
        </strong>
        <span className="compare-spacer" />
        <ChangeListButton />
        <button type="button" className={`small ${code ? 'on' : ''}`} aria-pressed={code} onClick={() => setCode(!code)}>
          Code
        </button>
        <a className="button small" href={`#${itemPath(action)}`}>
          Open it
        </a>
      </header>
      {about}
      <div className="compare-body">
        <ChangeList />
        {code && (
          <CodeDrawer onClose={() => setCode(false)}>
            <DiffLegend labels={LABELS} />
            <TextDiff before={before} after={now} isNew={false} />
          </CodeDrawer>
        )}
        <div className="compare-main">
          <SettingsCompare paths={[path]} before={side} after={ws} labels={LABELS} />
        </div>
      </div>
    </Comparison>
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
          <CodeDrawer onClose={() => setCode(false)}>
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
