/**
 * One game: its details, its write-up as one text box, and a live preview. Every edit is
 * saved to the shared list of changes a moment after typing stops, so nothing is lost by
 * closing the tab, and nothing reaches the site until someone commits. With someone else in
 * the same game, it's saved while typing goes on, and each one's edits and cursor show up in
 * the other's text (usePostLive.ts).
 *
 * The text and the preview follow each other. A click in the text scrolls the preview to
 * that part and blinks it. A click in the preview puts the cursor where it landed. A click
 * on a picture's tag or on the picture opens its settings in a popover next to the
 * picture, floating over everything, so nothing moves while it's open.
 *
 * On a phone the text and the preview are tabs. The text never opens anything by itself
 * there, and pictures and sections are changed by tapping them in the preview.
 */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { SITE_ORIGIN } from '../config.ts';
import { aboutSource } from '../content/anchors.ts';
import { attachParagraph, contextAt, paragraphAfter, rewriteTag, sourceOffset, type Problem } from '../content/body.ts';
import { placesOf } from '../content/avoid.ts';
import { saverOf } from '../content/claude.ts';
import { headerModel } from '../content/gameHeader.ts';
import { mergeFile } from '../content/merge.ts';
import { joinBody, joinMdx, parseBody, readFields, setField, splitBody, splitMdx, titleLines } from '../content/mdx.ts';
import { atLeast, gameOf, pagePath, THEME_PATH } from '../content/paths.ts';
import { themeVariableMap, themeVariables } from '../content/preview.ts';
import { columnOf, sendBackOf } from '../content/review.ts';
import { useAuth } from '../auth.tsx';
import { postNotes } from '../postNotes.ts';
import { Peers, type Peer } from './Peers.tsx';
import type { Met } from '../saving.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { goBack } from './back.ts';
import { BodyEditor } from './BodyEditor.tsx';
import { CatchUpNotice } from './CatchUpNotice.tsx';
import { UpdateNotice } from './UpdateNotice.tsx';
import { ChangesButton } from './ChangesButton.tsx';
import { ClaudeAnswers } from './ClaudeAnswer.tsx';
import { useWaiting } from './ClaudeCards.tsx';
import { ClaudeBar, useClaudeOn } from './ClaudeBar.tsx';
import { ClaudeBox, ClaudeButton, type ClaudeStep } from './ClaudeButton.tsx';
import { Details, HeaderSettings, useLines } from './GameFields.tsx';
import { GameFooter, GameHeader, useShadowCss, type HeaderPart } from './GameHeader.tsx';
import { validHighlight } from './HighlightField.tsx';
import { useConfirm } from './Confirm.tsx';
import { SplitDivider, splitOf } from './Divider.tsx';
import type { CodeEditorHandle } from './CodeEditor.tsx';
import { attrOf, MediaFields, setAttr } from './MediaFields.tsx';
import { navTabs } from './navTabs.ts';
import { Popover } from './Popover.tsx';
import { Preview, type PreviewHandle } from './Preview.tsx';
import { HistoryButton, useHistory } from './History.tsx';
import { Notes } from './Notes.tsx';
import { Icon, SidebarButton, useSidebar } from './Sidebar.tsx';
import { LOOK, LookFields } from './textLook.tsx';
import { AccountMenu } from './TopBar.tsx';
import { useNarrow } from './useNarrow.ts';
import { usePostComments } from './usePostComments.ts';
import { usePostLive } from './usePostLive.ts';
import { useSignOut } from './useSignOut.tsx';
import { useStored } from './useStored.ts';
import { useWords } from './useWords.ts';
import type { VisualHandle } from './VisualEditor.tsx';
import { WordNotice } from './WordNotice.tsx';
import { WordsButton } from './WordsToAvoid.tsx';

// TipTap is most of the panel's size, so it loads only when someone opens Visual.
const VisualEditor = lazy(() => import('./VisualEditor.tsx').then((module) => ({ default: module.VisualEditor })));

/**
 * How the write-up is being edited. Visual is the page itself, like a Google Doc. Code is
 * the file, with the preview beside it, or on a phone, on a tab of its own. The comments go
 * beside either, and on a phone they're a tab too.
 */
type View = 'visual' | 'write' | 'preview' | 'comments';
const VIEW_KEY = 'portfolio-writeup-mode';
const PAGE_SHARE = 0.68;
/** How long after the last letter it's saved, and with someone else here, how long after the first one that isn't. */
const STILL = 700;
const TOGETHER = 300;
const VIEW_LABELS: Record<View, string> = { visual: 'Visual', write: 'Code', preview: 'Preview', comments: 'Comments' };

const str = (value: unknown) => (value === undefined || value === null ? '' : String(value));
/** The title as plain text (titleLines), its lines joined by spaces, for dialogs and menus. */
const plainTitleOf = (frontmatter: string, slug: string) => titleLines(str(readFields(frontmatter).title) || slug).join(' ');
const KIND_LABEL = { text: 'Edited', file: 'Uploaded', delete: 'Deleted' } as const;

/** A 1-based line's place in a text. */
function lineRange(text: string, line: number) {
  const lines = text.split('\n');
  const from = lines.slice(0, line - 1).reduce((sum, row) => sum + row.length + 1, 0);
  return { from, to: from + lines[line - 1]!.length };
}

export function GameEditor({ slug }: { slug: string }) {
  const { textOf, branchText, branchFile, saveText, schema, changes, changeOf, checkWriteUp, revertGame, content } = useWorkspace();
  const waitingChanges = useWaiting();
  const { role, session } = useAuth();
  const [signOutDialog, signOut] = useSignOut();
  const path = pagePath(slug);
  const original = textOf(path);

  const [frontmatter, setFrontmatter] = useState('');
  const [lead, setLead] = useState('');
  const [body, setBody] = useState('');
  const [loadedSlug, setLoadedSlug] = useState<string | null>(null);
  const [saving, setSaving] = useState<'saved' | 'saving' | 'error'>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const dirty = useRef(false);
  /** The file as this text last took it in, or sent it out: what's typed since is the difference. */
  const shared = useRef('');
  /** Someone else's edits that came in next to the ones made here. */
  const [met, setMet] = useState<Met | null>(null);
  const { nameOf } = useWho();

  const editor = useRef<CodeEditorHandle>(null);
  const visualEditor = useRef<VisualHandle>(null);
  const preview = useRef<PreviewHandle>(null);
  const narrow = useNarrow();
  // The last choice on this device, Visual until there is one.
  const [view, setViewState] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'code' ? 'write' : 'visual'));
  /** How the text was last edited, which the comments stay beside. */
  const [mode, setMode] = useState(view);
  const setView = (next: View) => {
    if (next === 'visual' || next === 'write') {
      localStorage.setItem(VIEW_KEY, next === 'visual' ? 'visual' : 'code');
      setMode(next);
    }
    setViewState(next);
  };
  const visual = view === 'visual' || (view === 'comments' && mode === 'visual');
  /** On a computer, whether the comments are open: beside the page in Visual, or in the preview's place in Code. */
  const [commentsOpen, setCommentsOpen] = useState(false);
  const commentsShown = narrow ? view === 'comments' : commentsOpen;
  const comments = usePostComments({ slug, body, showing: commentsShown, narrow, show: () => (narrow ? setView('comments') : setCommentsOpen(true)) });
  /** How much of the width the page takes in Visual, beside the comments. */
  const [pageShare, setPageShare] = useStored('writeup-comments-split', PAGE_SHARE);
  /** How much of the width the text takes in Code, beside the preview. */
  const [split, setSplit] = useStored('writeup-split', 0.5);
  const [look, setLook] = useStored('writeup-look', LOOK);
  const [lookAnchor, setLookAnchor] = useState<DOMRect | null>(null);
  /** The tag being edited in the popover, by its 1-based line. */
  const [popover, setPopover] = useState<{ kind: 'media' | 'work'; line: number } | null>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  // The site's stylesheet for the page around the write-up, with the colors as saved now.
  const shadowCss = useShadowCss(themeVariables(textOf(THEME_PATH)));

  const text = useMemo(() => joinMdx({ frontmatter, body: joinBody(lead, body) }), [frontmatter, lead, body]);
  const typed = useRef(text);
  typed.current = text;
  const claude = useClaudeOn({ game: slug });
  const [claudeStep, setClaudeStep] = useState<ClaudeStep | null>(null);
  /** Claude is writing in it, so for now nobody else does. */
  const isLocked = claude.isWorking;
  const live = usePostLive({
    slug,
    body,
    text,
    isVisual: visual,
    caret: () => {
      if (visual) return visualEditor.current?.caret() ?? null;
      const cursor = editor.current?.view()?.state.selection.main;
      return cursor ? { anchor: cursor.anchor, head: cursor.head } : null;
    },
    withClaude: claude.isWorking,
  });
  /** With someone else here, their edits come in all the time, and that's no news. */
  const together = useRef(false);
  together.current = live.peers.length > 0 || claude.isWorking;

  // Opens the page, and takes in every newer version of it: what someone else saved, or one
  // restored from the history. What's typed here and not sent yet is redone on top. It runs
  // before anything else can be typed, so no letter falls between the two versions.
  const saved = changeOf(path);
  const savedBy = saved ? saverOf(saved) : null;
  const me = session?.user.id ?? null;
  useLayoutEffect(() => {
    if (original === undefined) return;
    const isOpen = loadedSlug === slug;
    if (isOpen && original === shared.current) return;
    let next = original;
    if (!isOpen) {
      dirty.current = false;
      setMet(null);
      setSaving('saved');
    } else if (dirty.current && typed.current !== shared.current) {
      const merged = mergeFile(path, shared.current, typed.current, original);
      next = merged.text;
      // This person's own save coming back put together with someone else's: `send` says whose.
      if (merged.both.length || (savedBy !== me && !together.current)) setMet((before) => ({ by: savedBy === me ? (before?.by ?? null) : savedBy, both: [...new Set([...(before?.both ?? []), ...merged.both])] }));
    }
    shared.current = original;
    const file = splitMdx(next);
    const split = splitBody(file.body);
    setFrontmatter(file.frontmatter);
    setLead(split.lead);
    setBody(split.text);
    setLoadedSlug(slug);
  }, [original, slug, path, loadedSlug, savedBy, me]);

  const blocks = useMemo(() => parseBody(body), [body]);
  const sections = useMemo(() => schema?.workSections ?? [], [schema]);
  const problems = useMemo(() => checkWriteUp(body), [body, checkWriteUp]);
  const gameChanges = changes.filter((item) => gameOf(item.path) === slug);
  // The page as it's being typed, and the names of what else was uploaded for it.
  const wordCheck = useWords(loadedSlug === slug ? [{ path, content: text }, ...gameChanges.filter((item) => item.path !== path && item.kind !== 'delete').map((item) => ({ path: item.path, content: null }))] : []);
  const words = useMemo(() => wordCheck.found.filter((word) => !word.inName), [wordCheck.found]);
  const wordProblems = useMemo(
    () =>
      words.flatMap(({ text: word, company }): Problem[] =>
        placesOf(body, word).map((span) => ({
          line: body.slice(0, span.from).split('\n').length,
          span,
          severity: company === null ? 'error' : 'warning',
          message: company === null ? 'This has to stay private' : `The rules for ${company} leave this word out`,
        })),
      ),
    [words, body],
  );

  /** Saves a text, and says so when it had to be put together with someone else's. */
  const send = useCallback(
    async (next: string) => {
      const seen = shared.current;
      shared.current = next;
      const ran = await saveText(path, next, seen);
      if (ran && (ran.both.length || !together.current)) setMet((before) => ({ by: ran.by, both: [...new Set([...(before?.both ?? []), ...ran.both])] }));
    },
    [saveText, path],
  );
  /** The edit the timer below hasn't saved yet. */
  const waiting = useRef<string | null>(null);
  /** When the first edit that isn't saved yet was made. */
  const since = useRef(0);
  useEffect(() => {
    if (!dirty.current || loadedSlug !== slug) return;
    if (text === shared.current) {
      waiting.current = null;
      return;
    }
    setSaving('saving');
    if (waiting.current === null) since.current = Date.now();
    waiting.current = text;
    let latest = true;
    const timer = setTimeout(() => {
      waiting.current = null;
      if (!dirty.current) return; // reverted while it waited
      send(text).then(
        () => {
          if (!latest) return;
          setSaving('saved');
          setSaveError(null);
        },
        (failure: Error) => {
          if (!latest) return;
          setSaving('error');
          setSaveError(`Not saved: ${failure.message}`);
        },
      );
    }, together.current ? Math.max(0, since.current + TOGETHER - Date.now()) : STILL);
    // A newer edit takes over, and says "saving" again in the same render. A revert or
    // another game leaves nothing waiting, so nothing is being saved.
    return () => {
      latest = false;
      clearTimeout(timer);
      setSaving((now) => (now === 'saving' ? 'saved' : now));
    };
  }, [text, send, loadedSlug, slug]);

  // Opening another page right after an edit saves it now, since its timer goes with this one.
  useEffect(
    () => () => {
      if (waiting.current !== null && dirty.current) send(waiting.current).catch(() => {});
    },
    [send],
  );

  // Saving is quiet: the label only says so when a save takes long enough to notice.
  // Leaving the page before a waiting edit is saved asks first, so quiet never means lost.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (saving !== 'saving') return;
    const timer = setTimeout(() => setSlow(true), 2000);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      clearTimeout(timer);
      setSlow(false);
      window.removeEventListener('beforeunload', warn);
    };
  }, [saving]);

  /** Puts the popover next to its picture or section heading, wherever the preview has it now. */
  const placePopover = useCallback(() => {
    setAnchor(popover ? (preview.current?.rectOf(popover.line) ?? null) : null);
  }, [popover]);
  useEffect(placePopover, [placePopover]);
  const closePopover = useCallback(() => setPopover(null), []);

  /** The part of the page around the write-up being changed in Visual, and what was clicked for it. */
  const [headerPart, setHeaderPart] = useState<{ part: HeaderPart; element: HTMLElement; fact?: string } | null>(null);
  const closeHeaderPart = useCallback(() => setHeaderPart(null), []);
  // Settings left open would change the text under Claude, and closed ones don't come back after it.
  useEffect(() => {
    if (!isLocked) return;
    setPopover(null);
    setHeaderPart(null);
  }, [isLocked]);

  /** A click in the text: a tag's line opens its popover, any other line shows its part of the preview. */
  const onPointer = useCallback(
    (line: number) => {
      // Its popover goes beside the preview, which the comments are in the place of.
      if (narrow || commentsOpen || !editor.current) return;
      const context = contextAt(editor.current.text(), line - 1);
      if (isLocked) setPopover(null);
      else if (context.media?.index === line - 1) setPopover({ kind: 'media', line });
      else if (context.work?.index === line - 1) setPopover({ kind: 'work', line });
      else setPopover(null);
      preview.current?.reveal(line, !(context.media?.index === line - 1 || context.work?.index === line - 1));
    },
    [narrow, commentsOpen, isLocked],
  );

  /** A click on a picture or a section heading in the preview: its popover, and its tag in the text. */
  const pickTag = (kind: 'media' | 'work', line: number) => {
    if (!isLocked) setPopover({ kind, line });
    if (!narrow && editor.current) editor.current.goTo(editor.current.lineStart(line));
  };

  const onPickText = (line: number, before: string) => {
    setPopover(null);
    if (narrow || !editor.current) return;
    editor.current.goTo(sourceOffset(editor.current.text(), line, before));
  };

  const [menuOpen, setMenuOpen] = useState(false);
  const history = useHistory();
  const sidebar = useSidebar('games');
  // Left open on another game, the history drawer goes on to this one.
  const elsewhereInHistory = history.open && history.slug !== null && history.slug !== slug;
  const { show: showHistory } = history;
  useEffect(() => {
    if (elsewhereInHistory) showHistory(slug);
  }, [elsewhereInHistory, showHistory, slug]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [confirmDialog, confirm] = useConfirm();

  /** Goes to a word to avoid in the write-up: its first place, then the next one each time. */
  const goToWord = (word: string, nth: number) => {
    if (visual) return visualEditor.current?.goToWord(word, nth);
    const places = placesOf(body, word);
    const place = places[nth % places.length];
    editor.current?.goTo(place.from);
    editor.current?.select(place.from, place.to);
  };
  /** Shows a comment's words in the text. False when they aren't there anymore. */
  const showComment = (id: string) => {
    const place = comments.find(id);
    if (!place) return false;
    comments.setActive(id);
    if (narrow) setView(mode);
    // After the text is on the screen: a hidden box can't scroll.
    requestAnimationFrame(() => requestAnimationFrame(() => (visual ? visualEditor.current?.goToComment(place.anchor) : editor.current?.select(place.from, place.to))));
    return true;
  };
  /** The field of the Details form to go to, once the form is open. */
  const [wantedField, setWantedField] = useState<string | null>(null);
  const detailsPanel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!wantedField) return;
    setWantedField(null);
    if (detailsPanel.current) detailsPanel.current.open = true;
    const field = document.querySelector<HTMLElement>(`.details [data-field="${CSS.escape(wantedField)}"]`);
    field?.scrollIntoView({ block: 'center' });
    field?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
  }, [wantedField]);

  /** Saves what's typed now, instead of a moment after typing stops. */
  const saveNow = async () => {
    if (waiting.current === null) return;
    const next = waiting.current;
    waiting.current = null;
    await send(next);
  };

  /** Throws away every saved change to this game, once confirmed, and opens the page again as the branch has it. */
  const revertAll = async () => {
    setMenuOpen(false);
    const plainTitle = plainTitleOf(frontmatter, slug);
    const isNew = branchText(path) === undefined;
    const yes = await confirm({
      title: 'Revert all changes?',
      action: 'Revert all',
      body: (
        <>
          <p>
            This throws away {gameChanges.length === 1 ? 'the saved change' : `all ${gameChanges.length} saved changes`} to {plainTitle}:
          </p>
          <ul>
            {gameChanges.map((item) => (
              <li key={item.path}>
                {KIND_LABEL[item.kind]} <code>{item.path.replace(/^src\/content\/games\//, '')}</code>
              </li>
            ))}
          </ul>
          <p>{isNew ? "This game was never committed, so it goes away completely and leaves the game list." : 'The game goes back to how the draft branch has it.'} This can't be undone.</p>
        </>
      ),
    });
    if (!yes) return;
    // Nothing typed before this point is saved any more, so the revert can't be undone by
    // an edit still waiting to save.
    dirty.current = false;
    try {
      await revertGame(slug);
    } catch (failure) {
      dirty.current = true;
      setSaving('error');
      setSaveError((failure as Error).message);
      return;
    }
    setMet(null);
    setSaving('saved');
    if (isNew) goBack('/games');
    else {
      dirty.current = false;
      setLoadedSlug(null);
    }
  };

  const fields = readFields(frontmatter);
  const setFieldValue = (key: string, value: unknown) => {
    dirty.current = true;
    setFrontmatter((current) => setField(current, key, value));
  };
  const title = useLines(fields.title, (value) => setFieldValue('title', value));
  const description = useLines(fields.description, (value) => setFieldValue('description', value));

  // A game deleted by someone else stays on the screen, so what was typed can still be copied.
  if (original === undefined && loadedSlug !== slug) return <p className="empty">There's no game called {slug}.</p>;
  if (loadedSlug !== slug) return <p className="empty">Opening…</p>;

  const setBodyValue = (next: string) => {
    dirty.current = true;
    setBody(next);
  };
  const change = changeOf(path);
  const plainTitle = plainTitleOf(frontmatter, slug);

  // The popover's tag as the text has it now. When typing has moved it off its line, the
  // popover has nothing to edit and closes.
  const found = popover ? contextAt(body, popover.line - 1)[popover.kind] : undefined;
  const tag = found && popover && found.index === popover.line - 1 ? found : undefined;
  /** Changes go through the editor, so Ctrl+Z takes them back like typing. */
  const edit = (next: string) => editor.current?.setText(next);

  // Where this game stands on the review board (ChangesPage.tsx), once its save is done.
  const sentBack = sendBackOf(gameChanges);
  const boardLabel = !gameChanges.length
    ? change ? 'Saved' : 'No changes'
    : { editing: sentBack ? `Sent back${sentBack.note ? `: ${sentBack.note}` : ''}` : 'Saved', review: 'In review', approved: 'Approved', live: 'Going live' }[columnOf(gameChanges)];
  const saveLabel = saving === 'error' ? saveError : slow ? 'Still saving…' : boardLabel;
  const revertButton = (
    <button type="button" className="danger" disabled={!gameChanges.length || saving === 'saving' || isLocked} onClick={revertAll} title={isLocked ? "Claude is writing in this game. You can revert it once it's done." : 'Throws away every saved change to this game'}>
      Revert all changes
    </button>
  );
  // The rest of the game's page around the write-up, from the fields as they are now.
  const pageModel = headerModel(fields, schema, themeVariableMap(textOf(THEME_PATH))['--color-bg']);
  const pickHeaderPart = (part: HeaderPart, element: HTMLElement, fact?: string) => setHeaderPart({ part, element, fact });
  const goToPeer = ({ tab }: Peer) => {
    const at = live.cursors.find((cursor) => cursor.tab === tab)?.head;
    if (at === undefined) return;
    if (narrow) setView(mode);
    // After the text is on the screen: a hidden box can't scroll.
    requestAnimationFrame(() => requestAnimationFrame(() => (visual ? visualEditor.current?.goTo(at) : editor.current?.goTo(at))));
  };
  const here = [...live.peers, ...claude.here];
  const peers = here.length > 0 && <Peers peers={here} onPick={goToPeer} />;
  const metName = met?.by ? nameOf(met.by) : 'Someone else';
  const metNotice = met && (
    <p className="notice-bar" role="status">
      <span>
        {metName} changed this game while you were editing it, and both of your edits are in it now.
        {met.both.length > 0 && ` You both changed ${met.both.join(', ')}. Where only one version fits, yours was kept, so give ${met.both.length === 1 ? 'it' : 'them'} a look.`}
      </span>
      <button type="button" className="small ghost" onClick={() => setMet(null)}>
        Got it
      </button>
    </p>
  );
  const claudeButton = atLeast(role, 'admin') && original !== undefined && <ClaudeButton isWorking={claude.isWorking} onOpen={(step) => (setMenuOpen(false), setClaudeStep(step))} />;
  const changesButton = <ChangesButton card={gameChanges.length ? `game:${slug}` : null} ready={saveNow} />;
  const commentsLabel = `Comments${comments.openCount ? ` (${comments.openCount})` : ''}`;
  const commentsPanel = <Notes {...comments.panel} changes={postNotes} onShow={showComment} />;
  const details = (
    <fieldset className="unboxed" disabled={isLocked}>
      <Details slug={slug} fields={fields} set={setFieldValue} schema={schema} body={body} />
    </fieldset>
  );

  return (
    <>
    {!narrow && (
      // The editor's own bar, in place of the panel's (App.tsx), the way Decap CMS swaps its
      // site-wide bar for an editing one: back, what's being edited and its save state, then
      // this game's actions, the live page and the account.
      <header className="topbar editor-topbar">
        <button type="button" className="back-button" aria-label="Back" title="Back" onClick={() => goBack('/games')}>
          ←
        </button>
        <SidebarButton list="games" />
        <div className="editing">
          <small>Editing</small>
          <strong>{plainTitle}</strong>
        </div>
        <span className={`save-state ${saving}`} title={saveError ?? undefined}>
          {saveLabel}
        </span>
        <span className="bar-end">
          {peers}
          <button type="button" aria-haspopup="dialog" title={visual ? 'Spelling. Code has the text size and long lines too.' : 'Text size, spelling and long lines'} onClick={(event) => setLookAnchor(event.currentTarget.getBoundingClientRect())}>
            Editor settings
          </button>
          {changesButton}
          {claudeButton}
          {revertButton}
          {branchText(path) !== undefined && (
            <a className="bar-link" href={`${SITE_ORIGIN}/games/${slug}/`} target="_blank" rel="noreferrer">
              View live ↗
            </a>
          )}
          <HistoryButton slug={slug} />
          <AccountMenu />
        </span>
      </header>
    )}
    {!narrow && <CatchUpNotice />}
    {!narrow && <ClaudeAnswers subject={{ game: slug }} />}
    <ClaudeBox step={claudeStep} onStep={setClaudeStep} subject={{ game: slug }} name={plainTitle} comments={comments.openCount} ready={saveNow} />
    <div className={`editor${narrow ? ` narrow show-${view}` : visual ? ` visual${commentsOpen ? ' commenting' : ''}` : ''}${isLocked ? ' locked' : ''}`} style={splitOf(visual ? pageShare : split)}>
      {confirmDialog}
      <div className="editor-notices">
        <UpdateNotice />
        {metNotice}
        <ClaudeBar on={claude} isAsking={claudeStep === 'ask'} />
      </div>
      {narrow ? (
        // On a phone the panel's own bar is hidden while editing (App.tsx), and this bar
        // takes its place: back, the tabs, then the menu, always in reach.
        <div className="editor-bar">
          <button type="button" className="menu-button" aria-label="Back" onClick={() => goBack('/games')}>
            ←
          </button>
          <div className="editor-tabs" role="tablist">
            {(['visual', 'write', 'preview', 'comments'] as const).map((option) => (
              <button key={option} type="button" role="tab" aria-selected={view === option} className={view === option ? 'on' : ''} onClick={() => setView(option)}>
                {VIEW_LABELS[option]}
                {option === 'comments' && comments.openCount > 0 && ` (${comments.openCount})`}
              </button>
            ))}
          </div>
          <button type="button" className="menu-button" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            ⋯
          </button>
        </div>
      ) : null}
      {narrow && <CatchUpNotice />}
      {narrow && <ClaudeAnswers subject={{ game: slug }} />}
      {narrow && peers}

      <div className="editor-main">
        {!narrow && (
          <>
            <details ref={detailsPanel} className="panel" open={!fields.title}>
              <summary>Details</summary>
              {details}
            </details>
            <div className="writeup-heading">
              <h2>Write-up</h2>
              <div className="mode-switch" role="tablist" aria-label="How to edit the write-up">
                {(['visual', 'write'] as const).map((option) => (
                  <button key={option} type="button" role="tab" aria-selected={visual === (option === 'visual')} className={visual === (option === 'visual') ? 'on' : ''} onClick={() => setView(option)}>
                    {VIEW_LABELS[option]}
                  </button>
                ))}
              </div>
              <span className="heading-end">
                <WordsButton onSaved={wordCheck.again} />
                {visual && (
                  <button type="button" className={commentsOpen ? 'on' : ''} aria-pressed={commentsOpen} onClick={() => setCommentsOpen(!commentsOpen)}>
                    {commentsLabel}
                  </button>
                )}
              </span>
            </div>
          </>
        )}
        <WordNotice
          check={wordCheck}
          fields={fields}
          body={body}
          onText={goToWord}
          onField={(field) => {
            if (narrow) setDetailsOpen(true);
            setWantedField(field);
          }}
        />
        {visual ? (
          <>
            {problems.length > 0 && (
              <p className="hint">
                The write-up has {problems.length === 1 ? 'a problem' : `${problems.length} problems`} to fix.{' '}
                <button type="button" onClick={() => setView('write')}>
                  See {problems.length === 1 ? 'it' : 'them'} in Code
                </button>
              </p>
            )}
            <Suspense fallback={<p className="hint">Loading the visual editor…</p>}>
              <VisualEditor
                ref={visualEditor}
                words={words}
                notes={comments.editors}
                others={live.cursors}
                onCursor={live.onCursor}
                value={body}
                onChange={setBodyValue}
                slug={slug}
                narrow={narrow}
                spelling={look.spelling}
                sections={sections}
                css={`${shadowCss}${validHighlight(fields.highlight) ? `\n.long-form { --color-highlight: ${validHighlight(fields.highlight)}; }` : ''}`}
                above={<GameHeader model={pageModel} phone={narrow} css={shadowCss} edit={isLocked ? undefined : { title, description, spelling: look.spelling, onPick: pickHeaderPart }} />}
                below={<GameFooter model={pageModel} css={shadowCss} onPick={isLocked ? undefined : pickHeaderPart} />}
                onOpenCode={() => setView('write')}
                isLocked={isLocked}
              />
            </Suspense>
          </>
        ) : (
          <BodyEditor slug={slug} value={body} onChange={setBodyValue} sections={sections} problems={problems} words={wordProblems} editor={editor} onPointer={onPointer} narrow={narrow} look={look} notes={comments.editors} others={live.cursors} onCursor={live.onCursor} isLocked={isLocked} />
        )}
      </div>
      {!narrow && !visual && <SplitDivider label="Between the text and the preview" value={split} onChange={setSplit} />}
      {visual && commentsShown && (
        <>
          {!narrow && <SplitDivider label="Between the page and the comments" value={pageShare} initial={PAGE_SHARE} onChange={setPageShare} />}
          <aside className="editor-preview" aria-label="Comments">
            {!narrow && (
              <header className="side-heading">
                <strong>{commentsLabel}</strong>
                <button type="button" className="close" aria-label="Close the comments" onClick={() => setCommentsOpen(false)}>
                  ✕
                </button>
              </header>
            )}
            {commentsPanel}
          </aside>
        </>
      )}
      {!visual && (
      <aside className="editor-preview">
        {!narrow && (
          <div className="preview-modes side-tabs" role="tablist">
            {(['preview', 'comments'] as const).map((tab) => (
              <button key={tab} type="button" role="tab" aria-selected={commentsOpen === (tab === 'comments')} className={commentsOpen === (tab === 'comments') ? 'on' : ''} onClick={() => setCommentsOpen(tab === 'comments')}>
                {tab === 'comments' ? commentsLabel : 'Preview'}
              </button>
            ))}
          </div>
        )}
        {commentsShown ? commentsPanel : (
        <>
        {problems.some((problem) => problem.severity === 'error') && <p className="preview-warning">The write-up has tag problems (listed under it), so parts of this preview may be off.</p>}
        <Preview
          ref={preview}
          blocks={blocks}
          sections={sections}
          highlight={validHighlight(fields.highlight)}
          initialMode={narrow ? 'phone' : 'desktop'}
          onPickText={onPickText}
          onPickMedia={(line) => pickTag('media', line)}
          onPickSection={(line) => pickTag('work', line)}
          onViewChange={placePopover}
          around={(mode) => ({ above: <GameHeader model={pageModel} phone={mode === 'phone'} css={shadowCss} />, below: <GameFooter model={pageModel} css={shadowCss} /> })}
        />
        </>
        )}
      </aside>
      )}

      {popover && tag && (
        <Popover title={popover.kind === 'media' ? `Picture on line ${popover.line}` : `Section on line ${popover.line}`} anchor={anchor} sheet={narrow} onClose={closePopover}>
          {popover.kind === 'media' ? (
            <>
              <MediaFields slug={slug} attrs={tag.attrs} onChange={(attrs) => edit(rewriteTag(body, tag, 'Media', attrs))} />
              <button type="button" onClick={() => (closePopover(), comments.editors.start(aboutSource(body, lineRange(body, popover.line))))}>
                Comment on it
              </button>
              {tag.selfClosing && attrOf(tag.attrs, 'side') !== 'center' && (
                <p className="hint">
                  Nothing sits beside this picture yet.{' '}
                  <button type="button" disabled={!paragraphAfter(body, tag)} onClick={() => edit(attachParagraph(body, tag))}>
                    Put the next paragraph beside it
                  </button>
                </p>
              )}
            </>
          ) : (
            <label className="field">
              <span>Which section</span>
              <select value={attrOf(tag.attrs, 'section') ?? ''} onChange={(event) => edit(rewriteTag(body, tag, 'Work', setAttr(tag.attrs, 'section', event.target.value)))}>
                {sections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Popover>
      )}

      {visual && headerPart && <HeaderSettings {...headerPart} narrow={narrow} onClose={closeHeaderPart} slug={slug} fields={fields} set={setFieldValue} schema={schema} body={body} />}

      {lookAnchor && (
        <Popover title="Editor settings" anchor={lookAnchor} onClose={() => setLookAnchor(null)}>
          <div className="text-look">
            <LookFields look={look} onChange={setLook} code={!visual} />
          </div>
        </Popover>
      )}
      {signOutDialog}
      {narrow && menuOpen && (
        <Popover title={plainTitle} anchor={null} sheet onClose={() => setMenuOpen(false)}>
          <p className={`save-state ${saving}`}>{saveLabel}</p>
          <div className="menu-list">
            {changesButton}
            {claudeButton}
            <button type="button" onClick={() => (setMenuOpen(false), setDetailsOpen(true))}>
              Game details
            </button>
            <button type="button" onClick={() => (setMenuOpen(false), history.show(slug))}>
              History
            </button>
            <button type="button" onClick={() => (setMenuOpen(false), sidebar.setOpen(true))}>
              Switch to another game
            </button>
            {revertButton}
          </div>
          <div className="text-look">
            <LookFields look={look} onChange={setLook} code={!visual} />
          </div>
          <nav className="menu-list">
            {navTabs(role, waitingChanges).map((item) => (
              <a key={item.path} href={`#${item.path}`}>
                <Icon of={item.icon} />
                {item.label}
              </a>
            ))}
          </nav>
          <p className="hint">
            {session?.user.email} · {role} · on {content?.branch}
          </p>
          <button type="button" className="danger" onClick={() => (setMenuOpen(false), void signOut())}>
            Sign out
          </button>
        </Popover>
      )}
      {narrow && detailsOpen && (
        <Popover title="Game details" anchor={null} sheet onClose={() => setDetailsOpen(false)}>
          {details}
        </Popover>
      )}
    </div>
    </>
  );
}
