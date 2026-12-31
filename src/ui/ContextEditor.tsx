/**
 * One file of the career context: its text as Markdown, with what it looks like and its comments
 * beside it. It works like a game's page (GameEditor.tsx). What's typed is saved a moment later,
 * others who have it open show up in it, and nothing Claude reads changes until the Owner
 * publishes it on the Changes page. An edit stays in Editing there until someone says it's ready.
 *
 * On a phone the text, the preview and the comments are tabs.
 */
import { openSearchPanel } from '@codemirror/search';
import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { useAuth } from '../auth.tsx';
import { claudeFor } from '../content/claude.ts';
import { folderOf, titleOf } from '../content/contextFiles.ts';
import { contextCard, contextCards } from '../content/groups.ts';
import { headingsOf } from '../content/markdown.ts';
import { columnOf } from '../content/review.ts';
import { markReady, withdraw } from '../contextApi.ts';
import { addContextNote, contextNotes, loadContextNotes } from '../postNotes.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { goBack } from './back.ts';
import { blink } from './ChangeList.tsx';
import { ChangesButton } from './ChangesButton.tsx';
import { ClaudeAnswers } from './ClaudeAnswer.tsx';
import { ClaudeBar, useClaudeOn } from './ClaudeBar.tsx';
import { ClaudeBox, ClaudeButton, type ClaudeStep } from './ClaudeButton.tsx';
import { useWaiting } from './ClaudeCards.tsx';
import { CodeEditor, type CodeEditorHandle } from './CodeEditor.tsx';
import { formatIn, useCodeMarks } from './codeMarks.ts';
import { useConfirm } from './Confirm.tsx';
import { SplitDivider, splitOf } from './Divider.tsx';
import { HistoryButton, useHistory } from './History.tsx';
import { Markdown } from './Markdown.tsx';
import { navTabs } from './navTabs.ts';
import { Notes } from './Notes.tsx';
import { Peers, type Peer } from './Peers.tsx';
import { Popover } from './Popover.tsx';
import { Icon, SidebarButton, useSidebar } from './Sidebar.tsx';
import { GoTo, LOOK, LookFields } from './textLook.tsx';
import { AccountMenu } from './TopBar.tsx';
import { UpdateNotice } from './UpdateNotice.tsx';
import { useContextFile, useContextLive } from './useContextFile.ts';
import { useNarrow } from './useNarrow.ts';
import { useWordComments, type PostComments } from './usePostComments.ts';
import { useStored } from './useStored.ts';

type View = 'write' | 'preview' | 'comments';
const VIEW_LABELS: Record<View, string> = { write: 'Text', preview: 'Preview', comments: 'Comments' };
const NO_PROBLEMS: never[] = [];

export function ContextEditor({ path }: { path: string }) {
  const { doc, read, error } = useContextFile(path);
  const { role, session } = useAuth();
  const { me, nameOf } = useWho();
  const { proposals, lookAtContext } = useWorkspace();
  const waitingChanges = useWaiting();
  const [confirmDialog, confirm] = useConfirm();
  const [failure, setFailure] = useState<string | null>(null);
  const editor = useRef<CodeEditorHandle>(null);
  const preview = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const [view, setView] = useState<View>('write');
  const [split, setSplit] = useStored('context-split', 0.5);
  const [look, setLook] = useStored('writeup-look', LOOK);
  const [lookAnchor, setLookAnchor] = useState<DOMRect | null>(null);
  const [readyAnchor, setReadyAnchor] = useState<DOMRect | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [claudeStep, setClaudeStep] = useState<ClaudeStep | null>(null);
  const claude = useClaudeOn({ contextPath: path });

  const side = view === 'comments' ? 'comments' : 'preview';
  const comments = useWordComments({ thing: 'file', load: useCallback(() => loadContextNotes(path), [path]), add: (...note) => addContextNote(path, ...note), body: doc.text, showing: view === 'comments', narrow, show: () => setView('comments') });
  const live = useContextLive({
    doc,
    read,
    caret: () => {
      const cursor = editor.current?.view()?.state.selection.main;
      return cursor ? { anchor: cursor.anchor, head: cursor.head } : null;
    },
    onNotes: comments.reload,
    withClaude: claude.isWorking,
  });

  const history = useHistory();
  const sidebar = useSidebar('context');
  // Left open on another file, the history drawer goes on to this one.
  const elsewhereInHistory = history.open && history.file !== null && history.file !== path;
  const { showFile } = history;
  useEffect(() => {
    if (elsewhereInHistory) showFile(path);
  }, [elsewhereInHistory, showFile, path]);

  if (!doc.standing) return error ? <p className="error">{error}</p> : <p className="empty">Opening…</p>;
  const { file, waiting } = doc.standing;
  const title = titleOf(path);
  const isGoing = waiting !== null && waiting.content === null;
  /** Claude is writing in it, or it's being deleted. */
  const isLocked = claude.isWorking || isGoing;
  const card = proposals.find((one) => one.path === path);
  const column = card ? columnOf(contextCards([card])[0]!.changes) : null;
  const canBeReady = card !== undefined && column === 'editing' && !isGoing && doc.text.trim() !== '';

  /** Does something about the change that waits, once what's typed is in it. */
  const act = async (work: () => Promise<unknown>) => {
    setFailure(null);
    try {
      await doc.flush();
      await work();
    } catch (problem) {
      setFailure((problem as Error).message);
    }
    await Promise.all([read(), lookAtContext()]);
  };
  const revert = async () => {
    setIsMenuOpen(false);
    const yes = await confirm({
      title: isGoing ? `Keep ${title}?` : 'Revert all changes?',
      body: isGoing ? <p>It stops being deleted, and stays as it was published.</p> : <p>{file ? 'The file goes back to how it was published.' : 'This file was never published, so it goes away completely.'} This can't be undone.</p>,
      action: isGoing ? 'Keep it' : 'Revert all',
    });
    if (!yes) return;
    if (!file) {
      await act(() => (doc.standing!.waiting ? withdraw(doc.standing!.waiting) : Promise.resolve()));
      goBack('/context');
    } else if (isGoing) await act(() => withdraw(waiting));
    // Text that says what's published takes the change back.
    else await act(() => doc.replace(file.content));
  };

  const goTo = (at: number, end = at) => {
    if (narrow) setView('write');
    // After the text is on the screen: a hidden box can't scroll.
    requestAnimationFrame(() => requestAnimationFrame(() => (end > at ? editor.current?.select(at, end) : editor.current?.goTo(at))));
  };
  const showComment = (id: string) => {
    const place = comments.find(id);
    if (!place) return false;
    comments.setActive(id);
    goTo(place.from, place.to);
    return true;
  };
  const goToPeer = ({ tab }: Peer) => {
    const at = live.cursors.find((cursor) => cursor.tab === tab)?.head;
    if (at !== undefined) goTo(at);
  };
  /** Shows a line's part of the preview, without moving the page. */
  const reveal = (line: number) => {
    const box = preview.current;
    if (narrow || !box) return;
    const block = [...box.querySelectorAll<HTMLElement>('[data-line]')].filter((one) => Number(one.dataset.line) <= line).at(-1);
    if (!block) return;
    box.scrollTo({ top: box.scrollTop + block.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3, behavior: 'smooth' });
    blink(block);
  };
  const onPreview = (event: MouseEvent) => {
    const target = event.target as Element;
    const line = target.closest<HTMLElement>('[data-line]')?.dataset.line;
    // Selected words are to be copied, and a link goes where it goes.
    if (!line || target.closest('a') || !window.getSelection()?.isCollapsed || !editor.current) return;
    goTo(editor.current.lineStart(Number(line)));
  };

  const boardLabel = !waiting && doc.isSaved ? (file ? 'No changes' : 'A new file, saved once you write in it') : { editing: card?.returned_at ? `Sent back${card.return_note ? `: ${card.return_note}` : ''}` : 'Saved', review: 'In review', approved: 'Approved', live: 'Going live' }[column ?? 'editing'];
  const problem = doc.error ? `Not saved: ${doc.error}` : (failure ?? error);
  const saveLabel = problem ?? (doc.isSaving ? 'Saving…' : boardLabel);
  const saveState = (
    <span className={`save-state ${problem ? 'error' : doc.isSaving ? 'saving' : 'saved'}`} title={saveLabel}>
      {saveLabel}
      {doc.error && (
        <button type="button" className="small" onClick={() => void doc.flush().catch(() => {})}>
          Try again
        </button>
      )}
    </span>
  );
  const here = [...live.peers, ...claude.here];
  const peers = here.length > 0 && <Peers peers={here} onPick={goToPeer} />;
  const met = doc.met && (
    <p className="notice-bar" role="status">
      <span>
        {doc.met.by && doc.met.by.author !== me ? nameOf(doc.met.by.through_app ? claudeFor(doc.met.by.author) : doc.met.by.author) : 'Someone else'} changed this file while you were editing it, and both of your edits are in it now.
        {doc.met.both.length > 0 && ` You both changed ${doc.met.both.join(', ')}, so give ${doc.met.both.length === 1 ? 'it' : 'them'} a look.`}
      </span>
      <button type="button" className="small ghost" onClick={() => doc.dismiss()}>
        Got it
      </button>
    </p>
  );
  const readyButton = canBeReady && (
    <button type="button" className="primary" aria-haspopup="dialog" disabled={claude.isWorking} onClick={(event) => (setReadyAnchor(event.currentTarget.getBoundingClientRect()), setIsMenuOpen(false))}>
      Ready for review
    </button>
  );
  const revertButton = (
    <button type="button" className={isGoing ? '' : 'danger'} disabled={(!waiting && doc.isSaved) || claude.isWorking} title={isGoing ? 'It stops being deleted' : 'Throws away what changed since it was published'} onClick={revert}>
      {isGoing ? 'Keep the file' : 'Revert all changes'}
    </button>
  );
  const changesButton = <ChangesButton card={card ? contextCard(card.id) : null} ready={() => doc.flush()} />;
  const claudeButton = !isGoing && (file || waiting) && <ClaudeButton isWorking={claude.isWorking} onOpen={(step) => (setIsMenuOpen(false), setClaudeStep(step))} />;
  const labelOf = (one: View) => `${VIEW_LABELS[one]}${one === 'comments' && comments.openCount ? ` (${comments.openCount})` : ''}`;

  return (
    <>
      {!narrow && (
        <header className="topbar editor-topbar">
          <button type="button" className="back-button" aria-label="Back" title="Back" onClick={() => goBack('/context')}>
            ←
          </button>
          <SidebarButton list="context" />
          <div className="editing">
            <small>{folderOf(path) || 'Context'}</small>
            <strong>{title}</strong>
          </div>
          {saveState}
          <span className="bar-end">
            {peers}
            <button type="button" aria-haspopup="dialog" title="Text size, spelling and long lines" onClick={(event) => setLookAnchor(event.currentTarget.getBoundingClientRect())}>
              Editor settings
            </button>
            {changesButton}
            {claudeButton}
            {revertButton}
            {readyButton}
            <HistoryButton file={path} />
            <AccountMenu />
          </span>
        </header>
      )}
      {!narrow && <ClaudeAnswers subject={{ contextPath: path }} />}
      <ClaudeBox step={claudeStep} onStep={setClaudeStep} subject={{ contextPath: path }} name={title} comments={comments.openCount} ready={() => doc.flush()} />
      <div className={`editor context-editor${narrow ? ` narrow show-${view}` : ''}${claude.isWorking ? ' locked' : ''}`} style={splitOf(split)}>
        {confirmDialog}
        <div className="editor-notices">
          <UpdateNotice />
          {met}
          <ClaudeBar on={claude} isAsking={claudeStep === 'ask'} />
        </div>
        {narrow && (
          <div className="editor-bar">
            <button type="button" className="menu-button" aria-label="Back" onClick={() => goBack('/context')}>
              ←
            </button>
            <div className="editor-tabs" role="tablist">
              {(['write', 'preview', 'comments'] as const).map((option) => (
                <button key={option} type="button" role="tab" aria-selected={view === option} className={view === option ? 'on' : ''} onClick={() => setView(option)}>
                  {labelOf(option)}
                </button>
              ))}
            </div>
            <button type="button" className="menu-button" aria-label="Menu" aria-expanded={isMenuOpen} onClick={() => setIsMenuOpen(true)}>
              ⋯
            </button>
          </div>
        )}
        {narrow && <ClaudeAnswers subject={{ contextPath: path }} />}
        {narrow && peers}

        <div className="editor-main">
          {isGoing && <p className="warning">This file is being deleted. It goes away once that's published in Changes.</p>}
          <ContextText value={doc.text} onChange={(text) => doc.type(text)} editor={editor} look={look} notes={comments.editors} others={live.cursors} onCursor={live.onCursor} onLine={(line) => side === 'preview' && reveal(line)} isLocked={isLocked} />
        </div>
        {!narrow && <SplitDivider label="Between the text and what's beside it" value={split} onChange={setSplit} />}
        <aside className="editor-preview">
          {!narrow && (
            <div className="preview-modes side-tabs" role="tablist">
              {(['preview', 'comments'] as const).map((tab) => (
                <button key={tab} type="button" role="tab" aria-selected={side === tab} className={side === tab ? 'on' : ''} onClick={() => setView(tab)}>
                  {labelOf(tab)}
                </button>
              ))}
            </div>
          )}
          {side === 'comments' ? (
            <Notes {...comments.panel} changes={contextNotes} onShow={showComment} />
          ) : (
            <div className="preview">
              <div ref={preview} className="preview-box" onClick={onPreview}>
                {doc.text.trim() ? <Markdown text={doc.text} path={path} withLines /> : <p className="empty">Nothing written yet.</p>}
              </div>
            </div>
          )}
        </aside>

        {lookAnchor && (
          <Popover title="Editor settings" anchor={lookAnchor} onClose={() => setLookAnchor(null)}>
            <div className="text-look">
              <LookFields look={look} onChange={setLook} />
            </div>
          </Popover>
        )}
        {readyAnchor && card && <ReadyBox anchor={readyAnchor} narrow={narrow} isOwner={role === 'owner'} onClose={() => setReadyAnchor(null)} onReady={(why) => (setReadyAnchor(null), void act(() => markReady(doc.standing!.waiting ?? card, why)))} />}
        {narrow && isMenuOpen && (
          <Popover title={title} anchor={null} sheet onClose={() => setIsMenuOpen(false)}>
            {saveState}
            <div className="menu-list">
              {readyButton}
              {changesButton}
              {claudeButton}
              <button type="button" onClick={() => (setIsMenuOpen(false), history.showFile(path))}>
                History
              </button>
              <button type="button" onClick={() => (setIsMenuOpen(false), sidebar.setOpen(true))}>
                Switch to another file
              </button>
              {revertButton}
            </div>
            <div className="text-look">
              <LookFields look={look} onChange={setLook} />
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
              {session?.user.email} · {role}
            </p>
          </Popover>
        )}
      </div>
    </>
  );
}

/** Says an edit is ready, and why it was made. Only the Owner can leave that out. */
function ReadyBox({ anchor, narrow, isOwner, onReady, onClose }: { anchor: DOMRect; narrow: boolean; isOwner: boolean; onReady: (why: string) => void; onClose: () => void }) {
  const [why, setWhy] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onReady(why.trim());
  };
  return (
    <Popover title="Ready for review" anchor={narrow ? null : anchor} sheet={narrow} onClose={onClose}>
      <form className="context-ready" onSubmit={submit}>
        <label className="field">
          <span>What changes, and where the fact comes from{isOwner ? ' (optional)' : ''}</span>
          <textarea rows={3} autoFocus maxLength={1000} value={why} onChange={(event) => setWhy(event.target.value)} />
        </label>
        <button type="submit" className="primary" disabled={!isOwner && !why.trim()}>
          It's ready
        </button>
      </form>
    </Popover>
  );
}

interface TextProps extends Omit<Parameters<typeof useCodeMarks>[0], 'notes'> {
  notes: PostComments;
  onChange: (value: string) => void;
  onCursor: () => void;
  /** The cursor was put on this line by a click. */
  onLine: (line: number) => void;
  isLocked: boolean;
}

/** The text and its toolbar. */
function ContextText({ value, onChange, editor, look, notes, others, onCursor, onLine, isLocked }: TextProps) {
  const code = () => editor.current!;
  const { language, comment, onPick } = useCodeMarks({ editor, value, look, notes, others });
  const { wrap, prefixLines, link } = formatIn(code);
  return (
    <div className="body-editor">
      <div className="toolbar" role="toolbar" aria-label="Formatting">
        <fieldset className="unboxed" disabled={isLocked}>
          <button type="button" title="Bold (Ctrl+B)" onClick={() => wrap('**', 'bold text')}>
            <b>B</b>
          </button>
          <button type="button" title="Italic (Ctrl+I)" onClick={() => wrap('*', 'italic text')}>
            <i>I</i>
          </button>
          <button type="button" title="Heading" onClick={() => prefixLines('## ')}>
            H
          </button>
          <button type="button" title="Bullet list" onClick={() => prefixLines('- ')}>
            • List
          </button>
          <button type="button" title="Link" onClick={link}>
            Link
          </button>
          <span className="toolbar-gap" />
        </fieldset>
        <span className="toolbar-group">
          <GoTo parts={() => headingsOf(value)} onPick={(part) => code().goTo(code().lineStart(part.line))} />
          <button type="button" title="Find and replace (Ctrl+F)" onClick={() => code().run(openSearchPanel)}>
            Find
          </button>
          <button type="button" title="A comment about the selected words (Ctrl+Alt+M), or about the whole file" onClick={comment}>
            Comment
          </button>
        </span>
      </div>
      <CodeEditor
        ref={editor}
        value={value}
        onChange={onChange}
        problems={NO_PROBLEMS}
        language={language}
        label="Text"
        readOnly={isLocked}
        onCursor={onCursor}
        onPointer={(line, position) => (onPick(position), onLine(line))}
        keys={[
          { key: 'Mod-Alt-m', run: () => (comment(), true) },
          { key: 'Mod-b', run: () => wrap('**', 'bold text') },
          { key: 'Mod-i', run: () => wrap('*', 'italic text') },
        ]}
      />
    </div>
  );
}
