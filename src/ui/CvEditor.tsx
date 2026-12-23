/**
 * One CV or layout: its text on the left, and on the right the finished page, the checks,
 * the comments and the files. Everyone who has it open types in the same text, and it's
 * saved as it's typed. Its versions are in the panel's history drawer (CvHistory.tsx). A click on the page puts the cursor where those words were
 * written, and a click in the text shows its place on the page. On a phone they're all tabs.
 *
 * It opens any CV by its id and knows nothing about where the CV came from, so a CV made
 * for a job opens here like any other.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cvPath } from '../content/history.ts';
import { addNote, changeCv, keptPdf, pinVersions, sentSource, type CvDocument } from '../cv/api.ts';
import { blocks, checkCv, warns, type Check } from '../cv/checks.ts';
import { draftOf, markAt, markOf, setActiveMark, setDraft, setDraftColor, setMarks } from '../cv/comments.ts';
import { cursorOf } from '../cv/cursors.ts';
import { download, PDF_NAME } from '../cv/download.ts';
import { filesAt, together, type Source } from '../cv/files.ts';
import { definitionOf, definitions } from '../cv/functions.ts';
import { pageImages, toPng } from '../cv/images.ts';
import type { Explain, Snippet } from '../cv/language.ts';
import { countWords, findInSource, shownOf, stamp } from '../cv/source.ts';
import { placeOf, stylesAt } from '../cv/styles.ts';
import { buildPdf, inFile } from '../cv/typst.ts';
import { useDrawing } from '../cv/useDrawing.ts';
import { useFiles } from '../cv/useFiles.ts';
import { useFixes } from '../cv/useFixes.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { useLive, type Peer } from '../cv/useLive.ts';
import { useStored } from '../cv/useStored.ts';
import { fileNames, zip } from '../cv/zip.ts';
import type { CodeEditorHandle } from './CodeEditor.tsx';
import { activeLayouts, CvDetails } from './CvDetails.tsx';
import { CvFiles } from './CvFiles.tsx';
import { Person } from './Person.tsx';
import { CvNotes, UNWRITTEN, useNotes, type Written } from './CvNotes.tsx';
import { CvPage, type CvPageHandle } from './CvPage.tsx';
import { CvSidebarButton, useCvSidebar } from './CvSidebar.tsx';
import { MarkSent, PutOnSite } from './CvSend.tsx';
import { CvText, type TextLook } from './CvText.tsx';
import { Divider } from './Divider.tsx';
import { HistoryButton, useHistory } from './History.tsx';
import { Popover } from './Popover.tsx';
import { AccountMenu } from './TopBar.tsx';
import { useNarrow } from './useNarrow.ts';
import { WordsToAvoid } from './WordsToAvoid.tsx';

type View = 'text' | 'page' | 'checks' | 'comments' | 'files';
/** The whole CV in its box, or that many times the box's width. */
const ZOOMS = ['fit', 1, 1.5, 2] as const;
const SIZES = [12, 13, 14, 16, 18, 20];
/** What a computer's screen shows. A phone shows one tab at a time. */
const SHOWS = { both: 'Text and page', text: 'Only the text', page: 'Only the page' } as const;

/** What the help calls the pieces of a text. */
const ELEMENTS: Record<string, string> = { heading: 'Heading', list: 'Bullet points', enum: 'Numbered list', terms: 'List of terms', strong: 'Bold', emph: 'Italics', link: 'Link', text: 'Text', par: 'Paragraph' };

const percent = (share: number) => `${share * 100}%`;

type Library = ReturnType<typeof useLibrary>;

/** `at` is what's shown when it opens: a name it defines, or one of the rules inside of it (placeOf). */
export function CvEditor({ id, at }: { id: string; at: string | null }) {
  const library = useLibrary();
  const cv = library.documents?.find((item) => item.id === id);
  if (!library.documents) return library.error ? <p className="error">{library.error}</p> : <p className="empty">Opening…</p>;
  if (!cv) {
    return (
      <p className="empty">
        This CV doesn't exist anymore. <a href="#/cvs">Back to the CVs</a>
      </p>
    );
  }
  // Opened anew once it's sent or restored, since that changes what can be done with it.
  return <Editing key={`${cv.id}-${cv.frozenAt}-${cv.status === 'trashed'}`} cv={cv} at={at} documents={library.documents} library={library} />;
}

function Editing({ cv, at, documents, library }: { cv: CvDocument; at: string | null; documents: CvDocument[]; library: Library }) {
  const { folders, categories, rules, reload, follow, keep, nameOf, colorOf, me } = library;
  const isLayout = cv.kind === 'layout';
  const category = categories.find((item) => item.id === cv.categoryId);
  const categoryName = category ? `${category.name} CV` : 'CV';
  const canEdit = cv.frozenAt === null && cv.status !== 'trashed';
  const editor = useRef<CodeEditorHandle>(null);
  const page = useRef<CvPageHandle>(null);
  const code = useCallback(() => editor.current?.view() ?? null, []);
  const notes = useNotes(cv.id);
  const doc = useLive({ cv, me, nameOf, colorOf, view: code, onNotes: notes.reload });
  const { live } = doc;
  useEffect(() => () => keep(cv.id, live.saved), [keep, cv.id, live]);

  // A layout is drawn with a CV that uses it, and a CV with its layout. One that was sent is
  // drawn with everything as it was then.
  const users = useMemo(() => documents.filter((item) => item.layoutId === cv.id && item.status !== 'trashed' && item.frozenAt === null), [documents, cv.id]);
  const [sampleId, setSampleId] = useState<string | null>(null);
  const sample = users.find((item) => item.id === sampleId) ?? users[0];
  const layoutDoc = documents.find((item) => item.id === cv.layoutId);
  const layouts = activeLayouts(documents, cv.layoutId);
  const other = isLayout ? sample : layoutDoc;
  const otherId = other?.id;
  useEffect(() => (otherId ? follow(otherId) : undefined), [otherId, follow]);
  const own = useFiles(cv.id, doc.files);
  const others = useFiles(otherId, other?.version);
  const [sent, setSent] = useState<Source | null>(null);
  useEffect(() => {
    if (cv.frozenAt) sentSource(cv).then(setSent, (problem: Error) => setFailure(problem.message));
    // Nothing about a sent CV changes, so its id says it all.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cv.id]);
  const missing = own.files === null || others.files === null || (isLayout ? !sample : cv.layoutId !== null && !layoutDoc);
  const otherText = other?.content ?? null;
  const source = useMemo<Source | null>(() => {
    if (cv.frozenAt) return sent;
    if (missing) return null;
    const [mine, theirs] = [filesAt(own.files!), filesAt(others.files!)];
    return isLayout ? { content: otherText!, layout: doc.text, files: together(theirs, mine) } : { content: doc.text, layout: otherText, files: together(mine, theirs) };
  }, [cv.frozenAt, sent, missing, isLayout, doc.text, otherText, own.files, others.files]);
  const drawing = useDrawing(source);
  const history = useHistory();
  const sidebar = useCvSidebar();
  // Left open on another CV, the history drawer goes on to this one.
  const elsewhereInHistory = history.open && history.cv !== null && history.cv !== cv.id;
  const { showCv } = history;
  useEffect(() => {
    if (elsewhereInHistory) showCv(cv.id);
  }, [elsewhereInHistory, showCv, cv.id]);

  const narrow = useNarrow();
  const [view, setView] = useState<View>('page');
  const side = view === 'text' ? 'page' : view;
  const [zoom, setZoom] = useStored<(typeof ZOOMS)[number]>('zoom', 'fit');
  const [form, setForm] = useState<'details' | 'site' | 'sent' | 'words' | null>(null);
  const [menu, setMenu] = useState<{ kind: 'all' | 'look' | 'download'; anchor: DOMRect | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [show, setShow] = useStored<keyof typeof SHOWS>('show', 'both');
  /** How much of the width the text takes. */
  const [split, setSplit] = useStored('split', 0.5);
  const [look, setLook] = useStored<TextLook>('look', { size: 14, spelling: true, wrap: true });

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
  const checks = useMemo(() => (isLayout ? [] : checkCv({ content: drawing.content, problems: drawing.problems, page: drawing.page, rules })), [isLayout, drawing.content, drawing.problems, drawing.page, rules]);
  const issues = blocks(checks).length + warns(checks).length;
  // A CV only goes out on checks about exactly what's in it now.
  const settled = drawing.current ? checks : checkCv({ content: doc.text, problems: [], page: null, rules });

  const names = useMemo(() => [...definitions(doc.text), ...(isLayout ? [] : definitions(otherText ?? ''))], [doc.text, otherText, isLayout]);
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
        const thread = [note, ...allNotes.filter((answer) => answer.replyTo === note.id)];
        const people = [...new Set(thread.map((item) => item.author))].map((user) => ({ user, name: nameOf(user), color: colorOf(user) }));
        return place ? [{ id: note.id, color: note.color, people, ...place }] : [];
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
    if (!range || range.from === range.to) throw new Error("The words you selected aren't in the text anymore. Select others, or comment on the whole CV.");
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
    if (here) return { code: here.code, where: isLayout ? 'Defined in this layout' : 'Defined in this CV', ...inText(here.from, here.to) };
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
          where: [within, where === 'layout' ? `in the layout ${layoutDoc?.name ?? ''}` : isLayout ? 'in this layout' : 'in this CV'].filter(Boolean).join(', '),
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
    else setNotice(isLayout ? 'Those words come from the CV this layout is shown with.' : `"${words}" isn't in this text. It comes from the layout.`);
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
    if (narrow || isLayout) return;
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
  const savePdf = () => save(async () => download(PDF_NAME, (cv.frozenAt && (await keptPdf(cv.id, 'sent'))) || (await buildPdf(source!)).pdf, 'application/pdf'));
  const saveImages = (kind: 'png' | 'svg') =>
    save(async () => {
      const images = pageImages(drawing.svg!);
      const files = await Promise.all(images.map(async (image) => (kind === 'svg' ? image.svg : new Uint8Array(await (await toPng(image)).arrayBuffer()))));
      const name = PDF_NAME.replace('.pdf', '');
      if (files.length === 1) download(`${name}.${kind}`, files[0]!, kind === 'svg' ? 'image/svg+xml' : 'image/png');
      else download(`${name}.zip`, zip(files.map((data, index) => ({ name: `${name}_${index + 1}.${kind}`, data }))), 'application/zip');
    });
  const saveText = () =>
    save(async () => {
      const version = canEdit ? await live.flush() : cv.version;
      if (canEdit) await pinVersions([{ id: cv.id, version }]);
      download(fileNames([cv.name], '.typ')[0]!, stamp({ id: cv.id, version, content: live.text }));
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
  const peers = doc.peers.length > 0 && (
    <span className="cv-peers">
      {doc.peers.map((peer) => (
        <button key={peer.tab} type="button" aria-label={`${peer.name} is here. Go to where they are.`} onClick={() => goToPeer(peer)}>
          <Person user={peer.user} note="Click to go to where they are" />
        </button>
      ))}
    </span>
  );
  const open = (next: typeof form) => {
    setMenu(null);
    setForm(next);
  };
  const lookChoices: ReactNode = (
    <div className="cv-look">
      <div className="row">
        Text size
        <button type="button" aria-label="Smaller text" disabled={look.size <= SIZES[0]!} onClick={() => setLook({ ...look, size: SIZES.findLast((size) => size < look.size)! })}>
          −
        </button>
        {look.size}
        <button type="button" aria-label="Bigger text" disabled={look.size >= SIZES.at(-1)!} onClick={() => setLook({ ...look, size: SIZES.find((size) => size > look.size)! })}>
          +
        </button>
      </div>
      <label className="check-field">
        <input type="checkbox" checked={look.spelling} onChange={(event) => setLook({ ...look, spelling: event.target.checked })} />
        Check the spelling
      </label>
      <label className="check-field">
        <input type="checkbox" checked={look.wrap} onChange={(event) => setLook({ ...look, wrap: event.target.checked })} />
        Wrap long lines
      </label>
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
      {!isLayout && (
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
      {!isLayout && canEdit && (
        <>
          <button type="button" title="For a CV you already sent to a company: it writes down who got it, and keeps it exactly as they have it" onClick={() => open('sent')}>
            Lock as sent
          </button>
          <button type="button" className="primary" title="Makes this the CV people download from the portfolio, once it's published" onClick={() => open('site')}>
            Put on the site
          </button>
        </>
      )}
    </>
  );

  const tabs: { id: View; label: string }[] = [
    ...(narrow ? [{ id: 'text' as const, label: 'Text' }] : []),
    { id: 'page', label: 'Page' },
    { id: 'comments', label: `Comments${notes.open ? ` (${notes.open})` : ''}` },
    ...(isLayout ? [] : [{ id: 'checks' as const, label: `Checks${issues ? ` (${issues})` : ''}` }]),
    { id: 'files', label: 'Files' },
  ];

  const pageBox = (
    <div className="preview-box cv-box">
      {drawing.svg ? (
        <div style={zoom === 'fit' ? undefined : { width: `${zoom * 100}%` }}>
          <CvPage whole={zoom === 'fit'} ref={page} svg={drawing.svg} title={`${cv.name}, the page`} onPick={onPick} />
        </div>
      ) : (
        <p className="empty">{isLayout && !sample ? 'No CV uses this layout yet, so there is nothing to show.' : drawing.loading ? 'Loading Typst. The first time downloads about 11 MB…' : problems.length || elsewhere.length ? 'Fix the errors to see the page.' : 'Drawing…'}</p>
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
              <select value={cv.layoutId ?? ''} disabled={!canEdit} title={canEdit ? undefined : saveLabel} onChange={(event) => save(() => changeCv(cv.id, { layoutId: event.target.value }).then(reload))}>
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
          {isLayout && elsewhere[0]!.file === 'main' ? ' of the CV' : inFile(elsewhere[0]!.file)}: {elsewhere[0]!.message}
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
          <a className="back-button cv-back" aria-label="Back to the CVs" title="Back to the CVs" href="#/cvs">
            ←
          </a>
          <CvSidebarButton />
          <div className="editing">
            <small>
              {isLayout ? (
                <span title="Changing it changes every one of them. CVs already sent stay as they were.">
                  Layout of {users.length} {users.length === 1 ? 'CV' : 'CVs'}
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
      <div className={narrow ? `editor cv-editor narrow show-${view === 'text' ? 'write' : 'preview'}` : `editor cv-editor show-${show}-only`} style={{ '--split': percent(split) } as CSSProperties}>
        {narrow && (
          <div className="editor-bar">
            <button type="button" className="menu-button" aria-label="Menu" aria-expanded={menu !== null} onClick={() => setMenu({ kind: 'all', anchor: null })}>
              ⋯
            </button>
            <div className="editor-tabs" role="tablist">
              {tabs.map((tab) => (
                <button key={tab.id} type="button" role="tab" aria-selected={view === tab.id} className={view === tab.id ? 'on' : ''} onClick={() => openTab(tab.id)}>
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {(notice || failure || (narrow && (peers || doc.error))) && (
          <div className="cv-notices">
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
          <CvText editor={editor} value={doc.text} live={live.extension} onChange={doc.setText} problems={problems} fixes={fixes} names={names} explain={{ define, styles }} look={look} onPointer={onPointer} onComment={startComment} onSelect={onSelect} onOpenComment={(id) => (setActive(id), setView('comments'))} readOnly={!canEdit} isLayout={isLayout} />
        </div>
        {!narrow && (
          <Divider
            label="Between the text and the page"
            within=".cv-editor"
            variable="--split"
            value={split}
            initial={0.5}
            limits={[0.2, 0.8]}
            step={0.02}
            sizeAt={(x, around) => {
              const { left, width } = around.getBoundingClientRect();
              const edge = parseFloat(getComputedStyle(around).paddingLeft);
              return (x - left - edge) / (width - 2 * edge);
            }}
            css={percent}
            onChange={setSplit}
          />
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
          {side === 'checks' && <Checks checks={checks} onGo={(line) => goTo((code) => code.goTo(code.lineStart(line)))} onWords={() => setForm('words')} />}
          {side === 'comments' && <CvNotes id={cv.id} me={me} nameOf={nameOf} colorOf={colorOf} state={notes} draft={draft} onDropDraft={dropDraft} written={written} onWrite={setWritten} box={noteBox} onAdd={addComment} active={active} onShow={showComment} />}
          {side === 'files' && (
            <CvFiles
              id={cv.id}
              files={filesAt(own.files ?? [])}
              layout={!isLayout && layoutDoc && !cv.frozenAt ? { document: layoutDoc, files: filesAt(others.files ?? []) } : null}
              canEdit={canEdit}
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

      {away && createPortal(pageBox, away.document.body)}
      {menu && (
        <Popover title={{ all: cv.name, look: 'Editor settings', download: 'Download' }[menu.kind]} anchor={menu.anchor} sheet={narrow} onClose={() => setMenu(null)}>
          {menu.kind === 'all' && <p>{saveState}</p>}
          {menu.kind !== 'download' && lookChoices}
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
                  Switch or compare CVs
                </button>
              )}
              {menu.kind === 'all' && <a href="#/cvs">Back to the CVs</a>}
            </div>
          )}
        </Popover>
      )}
      {form === 'details' && <CvDetails cv={cv} documents={documents} folders={folders} categories={categories} nameOf={nameOf} onSaved={reload} onClose={() => setForm(null)} />}
      {form === 'words' && <WordsToAvoid rules={rules} onSaved={reload} onClose={() => setForm(null)} />}
      {form === 'site' && source && <PutOnSite cv={cv} rules={rules} documents={documents} text={doc.text} source={source} layout={layoutDoc} checks={settled} flush={() => live.flush()} onDone={done} onClose={() => setForm(null)} />}
      {form === 'sent' && source && <MarkSent cv={cv} documents={documents} text={doc.text} source={source} layout={layoutDoc} checks={settled} flush={() => live.flush()} onDone={done} onClose={() => setForm(null)} />}
    </>
  );
}

const MARKS = { ok: '✓', warn: '!', block: '✕' };

function Checks({ checks, onGo, onWords }: { checks: Check[]; onGo: (line: number) => void; onWords: () => void }) {
  return (
    <div className="cv-side-panel">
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
      <p className="hint">The ones marked ✕ stop the CV from going to the site or being locked as sent. They never stop you from saving. Nothing here can tell whether a claim is true, so read it once before it goes out.</p>
      <button type="button" onClick={onWords}>
        Words to avoid
      </button>
    </div>
  );
}
