/**
 * One CV, cover letter or layout: its text on the left, and on the right the finished page, the checks,
 * the comments and the files. Everyone who has it open types in the same text, and it's
 * saved as it's typed. Its versions are in the panel's history drawer (CvHistory.tsx). A click on the page puts the cursor where those words were
 * written, and a click in the text shows its place on the page. On a phone they're all tabs.
 *
 * A letter also shows as only its words, for an email or a form, and one that's only text has
 * just that in the page's place.
 *
 * It opens any CV by its id and knows nothing about where the CV came from, so a CV made
 * for a job opens here like any other.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { namesInRow } from '../content/claude.ts';
import { cvCard, editCard } from '../content/groups.ts';
import { cvPath } from '../content/history.ts';
import { addNote, changeCv, cvNotes, keptPdf, loadNotes, pinVersions, sentSource, type CvDocument } from '../cv/api.ts';
import { blocks, checkCv, checkText, warns, type Check } from '../cv/checks.ts';
import { draftOf, markAt, markOf, setActiveMark, setDraft, setDraftColor, setMarks } from '../content/comments.ts';
import { cursorOf } from '../content/cursors.ts';
import { download, LETTER_PDF_NAME, PDF_NAME } from '../cv/download.ts';
import { filesAt, together, type Source } from '../cv/files.ts';
import { jobLinkOf } from '../cv/jobLinks.ts';
import { definitionOf, definitions } from '../cv/functions.ts';
import { pageImages, toPng } from '../cv/images.ts';
import type { Explain, Snippet } from '../cv/language.ts';
import { hasPage, nounOf } from '../cv/library.ts';
import { countWords, findInSource, shownOf, stamp } from '../cv/source.ts';
import { placeOf, stylesAt } from '../cv/styles.ts';
import { buildPdf, inFile } from '../cv/typst.ts';
import { useDrawing } from '../cv/useDrawing.ts';
import { useFiles } from '../cv/useFiles.ts';
import { useFixes } from '../cv/useFixes.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { useLive } from '../cv/useLive.ts';
import { useStored } from './useStored.ts';
import { fileNames, zip } from '../cv/zip.ts';
import { backTo } from './back.ts';
import type { CodeEditorHandle } from './CodeEditor.tsx';
import { ChangesButton } from './ChangesButton.tsx';
import { ClaudeAnswers } from './ClaudeAnswer.tsx';
import { ClaudeBar, useClaudeOn } from './ClaudeBar.tsx';
import { ClaudeBox, ClaudeButton, type ClaudeStep } from './ClaudeButton.tsx';
import { activeLayouts, CvDetails, makeTextVersion } from './CvDetails.tsx';
import { CvFiles } from './CvFiles.tsx';
import { Peers, type Peer } from './Peers.tsx';
import { writersOf, type Written } from '../notes.ts';
import { Notes, UNWRITTEN, useNotes } from './Notes.tsx';
import { howMany } from './CvList.tsx';
import { CvPage, type CvPageHandle } from './CvPage.tsx';
import { MarkSent, PutOnSite } from './CvSend.tsx';
import { LetterWords } from './LetterWords.tsx';
import { CvText } from './CvText.tsx';
import { SplitDivider, splitOf } from './Divider.tsx';
import { HistoryButton, useHistory } from './History.tsx';
import { Popover } from './Popover.tsx';
import { SidebarButton, useSidebar } from './Sidebar.tsx';
import { LOOK, LookFields } from './textLook.tsx';
import { useWorkspace } from '../workspace.tsx';
import { AccountMenu } from './TopBar.tsx';
import { UpdateNotice } from './UpdateNotice.tsx';
import { useNarrow } from './useNarrow.ts';
import { WordsToAvoid } from './WordsToAvoid.tsx';

type View = 'text' | 'page' | 'words' | 'checks' | 'comments' | 'files';
/** The whole CV in its box, or that many times the box's width. */
const ZOOMS = ['fit', 1, 1.5, 2] as const;
/** What a computer's screen shows. A phone shows one tab at a time. */
const SHOWS = { both: 'Text and page', text: 'Only the text', page: 'Only the page' } as const;

/** What the help calls the pieces of a text. */
const ELEMENTS: Record<string, string> = { heading: 'Heading', list: 'Bullet points', enum: 'Numbered list', terms: 'List of terms', strong: 'Bold', emph: 'Italics', link: 'Link', text: 'Text', par: 'Paragraph' };

type Library = ReturnType<typeof useLibrary>;

/** `at` is what's shown when it opens: a name it defines, or one of the rules inside of it (placeOf). */
export function CvEditor({ id, at }: { id: string; at: string | null }) {
  const library = useLibrary();
  const cv = library.documents?.find((item) => item.id === id);
  if (!library.documents) return library.error ? <p className="error">{library.error}</p> : <p className="empty">Opening…</p>;
  if (!cv) {
    return (
      <p className="empty">
        This doesn't exist anymore. <a href="#/cvs">Back to the library</a>
      </p>
    );
  }
  // Opened anew once it's sent or restored, since that changes what can be done with it.
  return <Editing key={`${cv.id}-${cv.frozenAt}-${cv.status === 'trashed'}`} cv={cv} at={at} documents={library.documents} library={library} />;
}

function Editing({ cv, at, documents, library }: { cv: CvDocument; at: string | null; documents: CvDocument[]; library: Library }) {
  const { folders, categories, rules, reload, follow, keep, nameOf, colorOf, me } = library;
  const isLayout = cv.kind === 'layout';
  const isLetter = !isLayout && cv.purpose === 'letter';
  const { isText } = cv;
  const noun = nounOf(cv);
  /** Its code isn't what was approved last, so it has a card on the board. */
  const { cvEdits, changes } = useWorkspace();
  /** Its code's edits on the Changes page, or else a PDF made from it. */
  const pdf = changes.find((change) => change.cv?.id === cv.id);
  const card = cvEdits.some((edit) => edit.id === cv.id) ? editCard(cv.id) : pdf ? cvCard(pdf.path) : null;
  const category = categories.find((item) => item.id === cv.categoryId);
  const kindName = isText ? 'cover letter, only text' : noun;
  const categoryName = category ? `${category.name} ${kindName}` : kindName.replace(/^c/, 'C');
  const canEdit = cv.frozenAt === null && cv.status !== 'trashed';
  const editor = useRef<CodeEditorHandle>(null);
  const page = useRef<CvPageHandle>(null);
  const code = useCallback(() => editor.current?.view() ?? null, []);
  const notes = useNotes(useCallback(() => loadNotes(cv.id), [cv.id]));
  const claude = useClaudeOn({ documentId: cv.id });
  const [claudeStep, setClaudeStep] = useState<ClaudeStep | null>(null);
  const doc = useLive({ cv, me, nameOf, colorOf, view: code, onNotes: notes.reload, withClaude: claude.isWorking });
  const { live } = doc;
  /** Claude is writing in it, so for now nobody else does. */
  const isLocked = canEdit && claude.isWorking;
  const lockedLabel = isLocked ? `Claude is writing in this ${noun}. You can change it again once it's done.` : undefined;
  useEffect(() => () => keep(cv.id, live.saved), [keep, cv.id, live]);

  // A layout is drawn with a CV that uses it, and a CV with its layout. One that was sent is
  // drawn with everything as it was then.
  const users = useMemo(() => documents.filter((item) => item.layoutId === cv.id && item.status !== 'trashed' && item.frozenAt === null), [documents, cv.id]);
  const claudeNote = cv.frozenAt
    ? `This ${noun} was sent, so Claude never changes it. Ask for a copy, and it changes that one.`
    : isLayout && users.length
      ? `${howMany(users.length, cv.purpose)} ${users.length === 1 ? 'uses' : 'use'} this layout, and a change to it changes ${users.length === 1 ? 'it' : 'all of them'}: ${namesInRow(users.map((item) => item.name))}.`
      : undefined;
  const [sampleId, setSampleId] = useState<string | null>(null);
  const sample = users.find((item) => item.id === sampleId) ?? users[0];
  const layoutDoc = documents.find((item) => item.id === cv.layoutId);
  const layouts = activeLayouts(documents, cv.purpose, cv.layoutId);
  const other = isLayout ? sample : layoutDoc;
  const otherId = other?.id;
  useEffect(() => (otherId ? follow(otherId) : undefined), [otherId, follow]);
  const own = useFiles(cv.id, doc.files);
  const others = useFiles(otherId, other?.version);
  const [sent, setSent] = useState<Source | null>(null);
  useEffect(() => {
    if (cv.frozenAt && !isText) sentSource(cv).then(setSent, (problem: Error) => setFailure(problem.message));
    // Nothing about a sent CV changes, so its id says it all.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cv.id]);
  const missing = isText || own.files === null || others.files === null || (isLayout ? !sample : cv.layoutId !== null && !layoutDoc);
  const otherText = other?.content ?? null;
  const sampleRole = sample?.role ?? null;
  const madeFor = (isLayout ? sample : cv)?.job ?? null;
  const source = useMemo<Source | null>(() => {
    if (cv.frozenAt) return sent;
    if (missing) return null;
    const [mine, theirs] = [filesAt(own.files!), filesAt(others.files!)];
    const job = jobLinkOf({ job: madeFor, purpose: cv.purpose });
    return isLayout ? { content: otherText!, layout: doc.text, role: sampleRole, job, files: together(theirs, mine) } : { content: doc.text, layout: otherText, role: cv.role, job, files: together(mine, theirs) };
  }, [cv.frozenAt, cv.role, cv.purpose, madeFor, sampleRole, sent, missing, isLayout, doc.text, otherText, own.files, others.files]);
  const drawing = useDrawing(source);
  const history = useHistory();
  const sidebar = useSidebar('cvs');
  // Left open on another CV, the history drawer goes on to this one.
  const elsewhereInHistory = history.open && history.cv !== null && history.cv !== cv.id;
  const { showCv } = history;
  useEffect(() => {
    if (elsewhereInHistory) showCv(cv.id);
  }, [elsewhereInHistory, showCv, cv.id]);

  const narrow = useNarrow();
  const [view, setView] = useState<View>('page');
  // What stands in the page's place when it has none.
  const side = view === 'text' || view === 'page' ? (isText ? 'words' : 'page') : view;
  const [zoom, setZoom] = useStored<(typeof ZOOMS)[number]>('cv-zoom', 'fit');
  const [form, setForm] = useState<'details' | 'site' | 'sent' | 'words' | null>(null);
  const [menu, setMenu] = useState<{ kind: 'all' | 'look' | 'download'; anchor: DOMRect | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [show, setShow] = useStored<keyof typeof SHOWS>('cv-show', 'both');
  /** How much of the width the text takes. */
  const [split, setSplit] = useStored('cv-split', 0.5);
  const [look, setLook] = useStored('cv-look', LOOK);

  // The page in its own window, for a second screen.
  const [away, setAway] = useState<Window | null>(null);
  const awayNow = useRef<Window | null>(null);
  awayNow.current = away;
  useEffect(() => {
    const close = () => awayNow.current?.close();
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      close();
    };
  }, []);
  const sendAway = () => {
    const opened = window.open('', '', 'popup,width=900,height=1100');
    if (!opened) return setNotice('The browser blocked the new window. Allow pop-ups for this page and try again.');
    setNotice(null);
    opened.document.title = cv.name;
    for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) opened.document.head.append(opened.document.importNode(style, true));
    opened.document.body.className = 'cv-window';
    opened.addEventListener('pagehide', () => setAway(null));
    setAway(opened);
  };

  const problems = useMemo(() => drawing.problems.filter((problem) => problem.file === (isLayout ? 'layout' : 'main')), [drawing.problems, isLayout]);
  const elsewhere = drawing.problems.filter((problem) => problem.file !== (isLayout ? 'layout' : 'main') && problem.severity === 'error');
  const checks = useMemo(() => (isLayout ? [] : isText ? checkText({ content: doc.text, rules }) : checkCv({ content: drawing.content, problems: drawing.problems, page: drawing.page, rules, purpose: cv.purpose })), [isLayout, isText, isText && doc.text, cv.purpose, drawing.content, drawing.problems, drawing.page, rules]);
  const issues = blocks(checks).length + warns(checks).length;
  // A CV only goes out on checks about exactly what's in it now.
  const settled = isText || drawing.current ? checks : checkCv({ content: doc.text, problems: [], page: null, rules });

  const names = useMemo(() => isText ? [] : [...definitions(doc.text), ...(isLayout ? [] : definitions(otherText ?? ''))], [doc.text, otherText, isLayout, isText]);
  const fixes = useFixes({ source: canEdit ? source : null, text: doc.text, problems, names, isLayout });

  // ── comments ──
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraftWords] = useState<string | null>(null);
  const [written, setWritten] = useState<Written>(UNWRITTEN);
  const noteBox = useRef<HTMLTextAreaElement>(null);
  const { notes: allNotes, version: notesVersion } = notes;
  // The comments' places are for one version of the text, which may still be on its way here.
  const arrived = notesVersion <= doc.version;
  useEffect(() => {
    if (!arrived) return;
    const marks = allNotes
      .filter((note) => !note.replyTo && !note.done && note.quote !== null)
      .flatMap((note) => {
        const place = live.place(notesVersion, note.from, note.to);
        return place ? [{ id: note.id, color: note.color, people: writersOf(note, allNotes, nameOf, colorOf), ...place }] : [];
      });
    code()?.dispatch({ effects: setMarks.of(marks) });
  }, [allNotes, notesVersion, arrived, live, code, nameOf, colorOf]);
  useEffect(() => code()?.dispatch({ effects: setActiveMark.of(active) }), [active, code]);
  useEffect(() => code()?.dispatch({ effects: setDraftColor.of(written.color) }), [written.color, code]);

  const dropDraft = () => {
    code()?.dispatch({ effects: setDraft.of(null) });
    setDraftWords(null);
  };
  /** Makes the comment being written one about what's selected, if anything is. */
  const aboutSelection = () => {
    const { state } = code()!;
    const { from, to } = state.selection.main;
    if (from === to) return dropDraft();
    code()!.dispatch({ effects: setDraft.of({ from, to }) });
    setDraftWords(state.sliceDoc(from, to));
  };
  const startComment = () => {
    aboutSelection();
    if (show === 'text') setShow('both');
    setView('comments');
    // Once its tab is on the screen.
    requestAnimationFrame(() => requestAnimationFrame(() => noteBox.current?.focus()));
  };
  const openTab = (next: View) => {
    if (next === 'comments' && view !== 'comments' && !code()!.state.selection.main.empty) aboutSelection();
    setView(next);
  };
  const commentsShown = side === 'comments' && (narrow || show === 'both');
  /** With the comments open, what's selected is what a new one is about. */
  const onSelect = () => {
    if (!commentsShown) return false;
    // A click in the text, on the way to something else, doesn't change what's already written about some words.
    if (!code()!.state.selection.main.empty || !written.body.trim()) aboutSelection();
    return true;
  };
  const addComment = async ({ body, color }: Written) => {
    if (draft === null) {
      await addNote(cv.id, body, { color });
      return setWritten(UNWRITTEN);
    }
    // Its place is told in a version everyone has, so what's typed here goes out first.
    do await live.flush();
    while (live.status().pending);
    const range = draftOf(code()!);
    if (!range || range.from === range.to) throw new Error("The words you selected aren't in the text anymore. Select others, or comment on all of it.");
    // Never half of an emoji.
    const quote = code()!.state.sliceDoc(range.from, range.to).slice(0, 500).replace(/[\ud800-\udbff]$/, '');
    await addNote(cv.id, body, { place: { version: live.version, ...range, quote }, color });
    setWritten(UNWRITTEN);
    dropDraft();
  };

  const goTo = useCallback(
    (work: (code: CodeEditorHandle) => void) => {
      if (narrow) setView('text');
      else if (show === 'page') setShow('both');
      // After the text's tab is on the screen: a hidden box can't scroll.
      requestAnimationFrame(() => requestAnimationFrame(() => editor.current && work(editor.current)));
    },
    [narrow, show, setShow],
  );

  // ── what the CV and its layout define ──
  const layoutText = cv.frozenAt ? (sent?.layout ?? null) : otherText;
  const inLayout = (at: string) => ({ goLabel: 'Open it in the layout', go: () => void (window.location.hash = cvPath(layoutDoc!.id, at)) });
  const inText = (from: number, to: number) => ({ goLabel: 'Go to it', go: () => goTo((text) => text.select(from, to)) });
  const define: Explain['define'] = (name) => {
    const here = definitionOf(doc.text, name);
    if (here) return { code: here.code, where: isLayout ? 'Defined in this layout' : `Defined in this ${noun}`, ...inText(here.from, here.to) };
    const there = !isLayout && layoutDoc && layoutText !== null && definitionOf(layoutText, name);
    return there ? { code: there.code, where: `From the layout ${layoutDoc.name}`, ...inLayout(name) } : null;
  };
  const styles: Explain['styles'] = (position, name) => {
    const text = code()!.state.doc.toString();
    const found = stylesAt(text, position, isLayout ? null : (layoutText ?? ''), name);
    if (!found) return null;
    const groups = [...new Set(found.styles.map((style) => style.element))].map((element) => ({
      label: ELEMENTS[element] ?? element,
      snippets: found.styles
        .filter((style) => style.element === element)
        .map(({ code, doc: where, from, to, within, rule, values }): Snippet => ({
          code,
          values,
          where: [within, where === 'layout' ? `in the layout ${layoutDoc?.name ?? ''}` : isLayout ? 'in this layout' : `in this ${noun}`].filter(Boolean).join(', '),
          ...(where === 'layout' ? inLayout(rule ? `${within}/${rule}` : within!) : inText(from, to)),
        })),
    }));
    return { from: found.from, to: found.to, groups };
  };
  useEffect(() => {
    if (at === null) return;
    const place = placeOf(live.text, at);
    if (place) goTo((text) => (text.select(place.from, place.to), text.focus()));
    else setNotice(`${at.split('/')[0]} isn't defined here anymore.`);
    // Only when it's asked for, not when the window's size changes how to get there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, live]);

  const onPick = (words: string, nth: number) => {
    setNotice(null);
    const place = isLayout ? null : findInSource(doc.text, words, nth);
    if (place) goTo((code) => code.select(place.from, place.to));
    else setNotice(isLayout ? 'Those words come from the one this layout is shown with.' : `"${words}" isn't in this text. It comes from the layout.`);
  };

  const showComment = (id: string) => {
    const mark = markOf(code()!, id);
    if (!mark || mark.from === mark.to) return false;
    setActive(id);
    goTo((text) => text.select(mark.from, mark.to));
    return true;
  };

  const goToPeer = (peer: Peer) => {
    const at = cursorOf(code()!, peer.tab);
    if (at !== undefined) goTo((text) => text.goTo(at));
  };

  const onPointer = (line: number, position: number) => {
    const mark = markAt(code()!, position);
    setActive(mark?.id ?? null);
    // On a phone the comments would take the text's place.
    if (mark && !narrow && show !== 'text') return setView('comments');
    if (narrow || isLayout || isText) return;
    page.current?.reveal(shownOf(doc.text.split('\n')[line - 1] ?? ''));
  };

  const save = async (work: () => Promise<void>) => {
    setFailure(null);
    setMenu(null);
    try {
      await work();
    } catch (problem) {
      setFailure((problem as Error).message);
    }
  };
  const pdfName = isLetter ? LETTER_PDF_NAME : PDF_NAME;
  const savePdf = () => save(async () => download(pdfName, (cv.frozenAt && (await keptPdf(cv.id, 'sent'))) || (await buildPdf(source!)).pdf, 'application/pdf'));
  const saveImages = (kind: 'png' | 'svg') =>
    save(async () => {
      const images = pageImages(drawing.svg!);
      const files = await Promise.all(images.map(async (image) => (kind === 'svg' ? image.svg : new Uint8Array(await (await toPng(image)).arrayBuffer()))));
      const name = pdfName.replace('.pdf', '');
      if (files.length === 1) download(`${name}.${kind}`, files[0]!, kind === 'svg' ? 'image/svg+xml' : 'image/png');
      else download(`${name}.zip`, zip(files.map((data, index) => ({ name: `${name}_${index + 1}.${kind}`, data }))), 'application/zip');
    });
  const saveText = () =>
    save(async () => {
      const version = canEdit ? await live.flush() : cv.version;
      if (canEdit) await pinVersions([{ id: cv.id, version }]);
      if (isText) return download(fileNames([cv.name], '.txt')[0]!, live.text);
      download(fileNames([cv.name], '.typ')[0]!, stamp({ id: cv.id, version, role: cv.role, content: live.text }));
    });

  const makeVersion = (words: string) =>
    save(async () => {
      const made = await makeTextVersion(cv, words);
      await reload();
      window.location.hash = cvPath(made.id);
    });

  const done = async (message: string) => {
    setForm(null);
    await reload();
    setNotice(message);
  };

  const saveLabel = cv.frozenAt
    ? `Sent${cv.sentTo ? ` to ${cv.sentTo}` : ''}, so it can't change`
    : cv.status === 'trashed'
      ? "In the trash, so it can't change"
      : doc.error
        ? `Not saved: ${doc.error}`
        : doc.pending
          ? 'Saving…'
          : doc.up
            ? 'Saved'
            : "Saved. Others' edits take a few seconds to show up.";
  const saveState = (
    <span className={`save-state ${doc.error ? 'error' : doc.pending ? 'saving' : 'saved'}`} title={doc.error ?? undefined}>
      {saveLabel}
      {doc.error && (
        <button type="button" className="small" onClick={() => live.flush().catch(() => {})}>
          Try again
        </button>
      )}
    </span>
  );
  const here = [...doc.peers, ...claude.here];
  const peers = here.length > 0 && <Peers peers={here} onPick={goToPeer} />;
  const open = (next: typeof form) => {
    setMenu(null);
    setForm(next);
  };
  const lookChoices: ReactNode = (
    <div className="text-look">
      <LookFields look={look} onChange={setLook} />
      {!narrow &&
        (Object.keys(SHOWS) as (keyof typeof SHOWS)[]).map((id) => (
          <label key={id} className="check-field">
            <input type="radio" name="cv-show" checked={show === id} onChange={() => setShow(id)} />
            {SHOWS[id]}
          </label>
        ))}
    </div>
  );
  const downloads: ReactNode = (
    <>
      {hasPage(cv) && (
        <>
          <button type="button" disabled={!source} onClick={savePdf}>
            Download PDF
          </button>
          <button type="button" disabled={!drawing.page} onClick={() => saveImages('png')}>
            Download as PNG
          </button>
          <button type="button" disabled={!drawing.page} onClick={() => saveImages('svg')}>
            Download as SVG
          </button>
        </>
      )}
      <button type="button" onClick={saveText}>
        Download the text
      </button>
    </>
  );
  const actions = (
    <>
      <button type="button" onClick={() => open('details')} disabled={cv.status === 'trashed'}>
        Details
      </button>
      <ChangesButton card={card} ready={() => live.flush()} />
      {cv.status !== 'trashed' && <ClaudeButton isWorking={claude.isWorking} onOpen={(step) => (setMenu(null), setClaudeStep(step))} />}
      {!isLayout && canEdit && (
        <>
          <button type="button" disabled={isLocked} title={lockedLabel ?? `For a ${noun} you already sent to a company: it writes down who got it, and keeps it exactly as they have it`} onClick={() => open('sent')}>
            Lock as sent
          </button>
          {!isLetter && (
            <button type="button" className="primary" disabled={isLocked} title={lockedLabel ?? 'Makes its PDF and asks for it to replace one of the CVs people download from the portfolio'} onClick={() => open('site')}>
              Put on the site
            </button>
          )}
        </>
      )}
    </>
  );

  const tabs: { id: View; label: string }[] = [
    ...(narrow ? [{ id: 'text' as const, label: 'Text' }] : []),
    ...(isText ? [] : [{ id: 'page' as const, label: 'Page' }]),
    ...(isLetter ? [{ id: 'words' as const, label: 'As text' }] : []),
    { id: 'comments', label: `Comments${notes.open ? ` (${notes.open})` : ''}` },
    ...(isLayout ? [] : [{ id: 'checks' as const, label: `Checks${issues ? ` (${issues})` : ''}` }]),
    ...(isText ? [] : [{ id: 'files' as const, label: 'Files' }]),
  ];

  const pageBox = (
    <div className="preview-box cv-box">
      {drawing.svg ? (
        <div style={zoom === 'fit' ? undefined : { width: `${zoom * 100}%` }}>
          <CvPage whole={zoom === 'fit'} ref={page} svg={drawing.svg} title={`${cv.name}, the page`} onPick={onPick} />
        </div>
      ) : (
        <p className="empty">{isLayout && !sample ? `No ${isLayout && cv.purpose === 'letter' ? 'letter' : 'CV'} uses this layout yet, so there is nothing to show.` : drawing.loading ? 'Loading Typst. The first time downloads about 11 MB…' : problems.length || elsewhere.length ? 'Fix the errors to see the page.' : 'Drawing…'}</p>
      )}
    </div>
  );
  const pageView = (
    <>
      <div className="cv-page-bar">
        {isLayout && users.length > 0 && (
          <label>
            Shown with{' '}
            <select value={sample?.id} onChange={(event) => setSampleId(event.target.value)}>
              {users.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!isLayout && layouts.length > 0 && (
          <span className="cv-layout-choice">
            <label>
              Layout{' '}
              <select value={cv.layoutId ?? ''} disabled={!canEdit || isLocked} title={canEdit ? lockedLabel : saveLabel} onChange={(event) => save(() => changeCv(cv.id, { layoutId: event.target.value }).then(reload))}>
                {cv.layoutId === null && <option value="">None</option>}
                {layouts.map((layout) => (
                  <option key={layout.id} value={layout.id}>
                    {layout.name}
                  </option>
                ))}
              </select>
            </label>
            {layoutDoc && <a href={`#/cvs/${layoutDoc.id}`}>Open it</a>}
          </span>
        )}
        {drawing.page && (
          <small className="hint">
            {drawing.page.pages} {drawing.page.pages === 1 ? 'page' : 'pages'}, {countWords(drawing.page.lines)} words
          </small>
        )}
        <span className="cv-zoom" role="group" aria-label="Zoom">
          {ZOOMS.map((size) => (
            <button key={size} type="button" className={zoom === size ? 'on' : ''} aria-pressed={zoom === size} onClick={() => setZoom(size)}>
              {size === 'fit' ? 'Full page' : `${size * 100}%`}
            </button>
          ))}
          {!narrow && !away && (
            <button type="button" title="For a second screen" onClick={sendAway}>
              Own window
            </button>
          )}
        </span>
      </div>
      {drawing.error && <p className="error">{drawing.error}</p>}
      {elsewhere.length > 0 && (
        <p className="error">
          Line {elsewhere[0]!.line}
          {isLayout && elsewhere[0]!.file === 'main' ? ` of ${sample?.name ?? 'the one it is shown with'}` : inFile(elsewhere[0]!.file)}: {elsewhere[0]!.message}
        </p>
      )}
      {drawing.svg && drawing.problems.some((problem) => problem.severity === 'error') && <p className="preview-warning">The text has an error, so this is the last page that worked.</p>}
      {away ? (
        <p className="empty">
          The page is in its own window.{' '}
          <button type="button" onClick={() => away.close()}>
            Bring it back
          </button>
        </p>
      ) : (
        pageBox
      )}
    </>
  );

  return (
    <>
      {!narrow && (
        <header className="topbar editor-topbar">
          <a className="back-button cv-back" aria-label="Back to the library" title="Back to the library" {...backTo('/cvs')}>
            ←
          </a>
          <SidebarButton list="cvs" />
          <div className="editing">
            <small>
              {isLayout ? (
                <span title="Changing it changes every one of them. The ones already sent stay as they were.">
                  Layout of {howMany(users.length, cv.purpose)}
                </span>
              ) : (
                categoryName
              )}
            </small>
            <strong>{cv.name}</strong>
          </div>
          {saveState}
          <span className="bar-end">
            {peers}
            <button type="button" aria-haspopup="dialog" title="Text size, spelling, long lines, and whether you see the text, the page or both" onClick={(event) => setMenu({ kind: 'look', anchor: event.currentTarget.getBoundingClientRect() })}>
              Editor settings
            </button>
            <button type="button" aria-haspopup="dialog" onClick={(event) => setMenu({ kind: 'download', anchor: event.currentTarget.getBoundingClientRect() })}>
              Download
            </button>
            {actions}
            <HistoryButton cv={cv.id} />
            <AccountMenu />
          </span>
        </header>
      )}
      <div className={narrow ? `editor cv-editor narrow show-${view === 'text' ? 'write' : 'preview'}${isLocked ? ' locked' : ''}` : `editor cv-editor show-${show}-only${isLocked ? ' locked' : ''}`} style={splitOf(split)}>
        {narrow && (
          <div className="editor-bar">
            <a className="button menu-button" aria-label="Back to the library" {...backTo('/cvs')}>
              ←
            </a>
            <div className="editor-tabs" role="tablist">
              {tabs.map((tab) => (
                <button key={tab.id} type="button" role="tab" aria-selected={(tab.id === view || (view !== 'text' && tab.id === side))} className={(tab.id === view || (view !== 'text' && tab.id === side)) ? 'on' : ''} onClick={() => openTab(tab.id)}>
                  {tab.label}
                </button>
              ))}
            </div>
            <button type="button" className="menu-button" aria-label="Menu" aria-expanded={menu !== null} onClick={() => setMenu({ kind: 'all', anchor: null })}>
              ⋯
            </button>
          </div>
        )}
        {(notice || failure || claude.shown.length > 0 || (narrow && (peers || doc.error))) && (
          <div className="cv-notices">
            <ClaudeAnswers subject={{ documentId: cv.id }} />
            {narrow && peers}
            {notice && (
              <p className="notice-bar">
                {notice}{' '}
                <button type="button" className="ghost small" onClick={() => setNotice(null)}>
                  OK
                </button>
              </p>
            )}
            {failure && <p className="error">{failure}</p>}
            {/* A phone has no bar to say it in. */}
            {narrow && doc.error && saveState}
          </div>
        )}
        <div className="editor-main">
          <CvText editor={editor} value={doc.text} live={live.extension} onChange={doc.setText} problems={problems} fixes={fixes} names={names} explain={{ define, styles }} look={look} onPointer={onPointer} onComment={startComment} onSelect={onSelect} onOpenComment={(id) => (setActive(id), setView('comments'))} readOnly={!canEdit} isLocked={isLocked} isLayout={isLayout} isText={isText} noun={noun} />
        </div>
        {!narrow && (
          <SplitDivider label="Between the text and the page" value={split} onChange={setSplit} />
        )}
        <aside className="editor-preview">
          {!narrow && (
            <div className="preview-modes" role="tablist">
              {tabs.map((tab) => (
                <button key={tab.id} type="button" role="tab" aria-selected={side === tab.id} className={side === tab.id ? 'on' : ''} onClick={() => openTab(tab.id)}>
                  {tab.label}
                </button>
              ))}
            </div>
          )}
          {side === 'page' && pageView}
          {side === 'words' && <LetterWords text={isText ? doc.text : null} source={source} versions={documents.filter((item) => item.isText && item.copiedFrom === cv.id && item.status !== 'trashed' && !isText)} onMake={isText ? undefined : makeVersion} />}
          {side === 'checks' && <Checks noun={noun} checks={checks} onGo={(line) => goTo((code) => code.goTo(code.lineStart(line)))} onWords={() => setForm('words')} />}
          {side === 'comments' && <Notes thing={noun} me={me} nameOf={nameOf} colorOf={colorOf} state={notes} changes={cvNotes} onAnswer={(to, { body, color }) => addNote(cv.id, body, { replyTo: to, color })} draft={draft} onDropDraft={dropDraft} written={written} onWrite={setWritten} box={noteBox} onAdd={addComment} active={active} onShow={showComment} />}
          {side === 'files' && (
            <CvFiles
              id={cv.id}
              files={filesAt(own.files ?? [])}
              layout={!isLayout && layoutDoc && !cv.frozenAt ? { document: layoutDoc, files: filesAt(others.files ?? []) } : null}
              canEdit={canEdit && !isLocked}
              error={own.error ?? others.error}
              // The new version comes back like anyone's edit. Without the channel it has to be asked for.
              onChanged={() => Promise.all([own.reload(), live.pull().catch(() => {})])}
              onInsert={(words) =>
                goTo((text) => {
                  const { start, end } = text.selection();
                  text.replace(start, end, words);
                })
              }
            />
          )}
        </aside>
      </div>

      <div className="editor-notices">
        <UpdateNotice />
        <ClaudeBar on={claude} isAsking={claudeStep === 'ask'} />
      </div>
      {away && createPortal(pageBox, away.document.body)}
      {menu && (
        <Popover title={{ all: cv.name, look: 'Editor settings', download: 'Download' }[menu.kind]} anchor={menu.anchor} sheet={narrow} onClose={() => setMenu(null)}>
          {menu.kind === 'all' && <p>{saveState}</p>}
          {menu.kind !== 'look' && (
            <div className="menu-list">
              {menu.kind === 'all' && actions}
              {menu.kind === 'all' && (
                <button type="button" onClick={() => (setMenu(null), history.showCv(cv.id))}>
                  History
                </button>
              )}
              {downloads}
              {menu.kind === 'all' && (
                <button type="button" onClick={() => (setMenu(null), sidebar.setOpen(true))}>
                  Switch or compare
                </button>
              )}
            </div>
          )}
          {menu.kind !== 'download' && lookChoices}
        </Popover>
      )}
      <ClaudeBox step={claudeStep} onStep={setClaudeStep} subject={{ documentId: cv.id }} name={cv.name} comments={notes.open} ready={() => live.flush()} note={claudeNote} />
      {form === 'details' && <CvDetails cv={cv} documents={documents} folders={folders} categories={categories} nameOf={nameOf} onSaved={reload} onClose={() => setForm(null)} />}
      {form === 'words' && <WordsToAvoid rules={rules} onSaved={reload} onClose={() => setForm(null)} />}
      {form === 'site' && source && <PutOnSite cv={cv} rules={rules} documents={documents} text={doc.text} source={source} layout={layoutDoc} checks={settled} flush={() => live.flush()} onDone={done} onClose={() => setForm(null)} />}
      {form === 'sent' && (source || isText) && <MarkSent cv={cv} text={doc.text} source={source} layout={layoutDoc} checks={settled} flush={() => live.flush()} onDone={done} onClose={() => setForm(null)} />}
    </>
  );
}

const MARKS = { ok: '✓', warn: '!', block: '✕' };

function Checks({ noun, checks, onGo, onWords }: { noun: string; checks: Check[]; onGo: (line: number) => void; onWords: () => void }) {
  return (
    <div className="side-panel">
      <ul className="cv-checks">
        {checks.map((check) => (
          <li key={check.id} className={check.level}>
            <span className="cv-check-mark" aria-label={{ ok: 'Passed', warn: 'Have a look', block: 'Has to be fixed' }[check.level]}>
              {MARKS[check.level]}
            </span>
            <div>
              {check.label}
              {check.found.map((item, index) => (
                <p key={index}>
                  {item.message}{' '}
                  {item.line && (
                    <button type="button" className="ghost small" onClick={() => onGo(item.line!)}>
                      Line {item.line}
                    </button>
                  )}
                </p>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <p className="hint">The ones marked ✕ stop the {noun} from {noun === 'CV' ? 'going to the site or ' : ''}being locked as sent. They never stop you from saving. Nothing here can tell whether a claim is true, so read it once before it goes out.</p>
      <button type="button" onClick={onWords}>
        Words to avoid
      </button>
    </div>
  );
}
