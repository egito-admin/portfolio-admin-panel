/**
 * One email: what it says as it will look, with its comments and checks beside it. It's sent from Outlook, so
 * this copies it with its look, ready to paste there. Everything else works like a CV's editor (CvEditor.tsx).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { editCard } from '../content/groups.ts';
import { cvPath } from '../content/history.ts';
import { addNote, cvNotes, loadNotes, type CvDocument } from '../cv/api.ts';
import { blocks, checkEmail, warns } from '../cv/checks.ts';
import { cursorOf } from '../content/cursors.ts';
import { emailHtml, emailOf, mailLink, plainBody } from '../cv/email.ts';
import { countWords } from '../cv/source.ts';
import type { useLibrary } from '../cv/useLibrary.ts';
import { useLive } from '../cv/useLive.ts';
import { useWorkspace } from '../workspace.tsx';
import { AttachToJob } from './AttachDocument.tsx';
import { backTo } from './back.ts';
import { ChangesButton } from './ChangesButton.tsx';
import { Checks } from './Checks.tsx';
import { ClaudeAnswers } from './ClaudeAnswer.tsx';
import { ClaudeBar, useClaudeOn } from './ClaudeBar.tsx';
import { ClaudeBox, ClaudeButton, type ClaudeStep } from './ClaudeButton.tsx';
import type { CodeEditorHandle } from './CodeEditor.tsx';
import { CopyButton } from './CopyButton.tsx';
import { CvDetails } from './CvDetails.tsx';
import { MarkSent } from './CvSend.tsx';
import { SplitDivider, splitOf } from './Divider.tsx';
import { EmailText } from './EmailText.tsx';
import { HistoryButton, useHistory } from './History.tsx';
import { DocumentJob } from './JobButton.tsx';
import { Notes, useNotes } from './Notes.tsx';
import { Peers, type Peer } from './Peers.tsx';
import { Popover } from './Popover.tsx';
import { SaveState } from './SaveState.tsx';
import { SidebarButton, useSidebar } from './Sidebar.tsx';
import { AccountMenu } from './TopBar.tsx';
import { UpdateNotice } from './UpdateNotice.tsx';
import { useNarrow } from './useNarrow.ts';
import { useStored } from './useStored.ts';
import { useTextComments } from './useTextComments.ts';
import { WordsToAvoid } from './WordsToAvoid.tsx';

type View = 'text' | 'comments' | 'checks';

export function EmailEditor({ cv, documents, library }: { cv: CvDocument; documents: CvDocument[]; library: ReturnType<typeof useLibrary> }) {
  const { folders, categories, rules, reload, keep, nameOf, colorOf, me } = library;
  const { cvEdits } = useWorkspace();
  const canEdit = cv.frozenAt === null && cv.status !== 'trashed';
  const editor = useRef<CodeEditorHandle>(null);
  const code = useCallback(() => editor.current?.view() ?? null, []);
  const notes = useNotes(useCallback(() => loadNotes(cv.id), [cv.id]));
  const claude = useClaudeOn({ documentId: cv.id });
  const [claudeStep, setClaudeStep] = useState<ClaudeStep | null>(null);
  const doc = useLive({ cv, me, nameOf, colorOf, view: code, onNotes: notes.reload, withClaude: claude.isWorking });
  const { live } = doc;
  const isLocked = canEdit && claude.isWorking;
  useEffect(() => () => keep(cv.id, live.saved), [keep, cv.id, live]);

  const history = useHistory();
  const sidebar = useSidebar('cvs');
  // Left open on another one, the history drawer goes on to this one.
  const elsewhereInHistory = history.open && history.cv !== null && history.cv !== cv.id;
  const { showCv } = history;
  useEffect(() => {
    if (elsewhereInHistory) showCv(cv.id);
  }, [elsewhereInHistory, showCv, cv.id]);

  const narrow = useNarrow();
  const [view, setView] = useState<View>('text');
  const side = view === 'text' ? 'comments' : view;
  const [form, setForm] = useState<'details' | 'attach' | 'sent' | 'words' | null>(null);
  /** How much of the width the email takes. */
  const [split, setSplit] = useStored('mail-split', 0.62);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const email = useMemo(() => emailOf(doc.text), [doc.text]);
  const body = email?.body ?? doc.text;
  const checks = useMemo(() => checkEmail({ content: doc.text, rules, hasFile: (id) => documents.some((one) => one.id === id && one.status !== 'trashed') }), [doc.text, rules, documents]);
  const issues = blocks(checks).length + warns(checks).length;

  const comments = useTextComments({ live, version: doc.version, notes, code, nameOf, colorOf, add: (...comment) => addNote(cv.id, ...comment), isShown: side === 'comments' && (!narrow || view === 'comments') });
  /** After the text's tab is on the screen, since a hidden box can't scroll. */
  const goTo = (work: (text: CodeEditorHandle) => void) => {
    if (narrow) setView('text');
    requestAnimationFrame(() => requestAnimationFrame(() => editor.current && work(editor.current)));
  };
  const startComment = () => {
    comments.aboutSelection();
    setView('comments');
    requestAnimationFrame(() => requestAnimationFrame(() => comments.list.box.current?.focus()));
  };
  const showComment = (id: string) => {
    const mark = comments.find(id);
    if (!mark) return false;
    goTo((text) => text.select(mark.from, mark.to));
    return true;
  };
  const goToPeer = (peer: Peer) => {
    const at = cursorOf(code()!, peer.tab);
    if (at !== undefined) goTo((text) => text.goTo(at));
  };

  const saveState = <SaveState doc={doc} fixed={cv.frozenAt ? `Sent${cv.sentTo ? ` to ${cv.sentTo}` : ''}, so it can't change` : cv.status === 'trashed' ? "In the trash, so it can't change" : null} />;
  const here = [...doc.peers, ...claude.here];
  const peers = here.length > 0 && <Peers peers={here} onPick={goToPeer} />;
  const open = (next: typeof form) => (setIsMenuOpen(false), setForm(next));
  const copy = <CopyButton isMain text={async () => plainBody(body)} html={async () => emailHtml(body)} about="the email with its look" label="Copy for Outlook" done="Copied, paste it in Outlook" />;
  const inMailApp = email && (
    <a className="button" href={mailLink(email)} title="Opens your computer's mail app with who it's to and the subject filled in. Then paste the text in it.">
      New email in Outlook
    </a>
  );
  const actions = (
    <>
      <DocumentJob cv={cv} onAttach={() => open('attach')} />
      <button type="button" onClick={() => open('details')} disabled={cv.status === 'trashed'}>
        Details
      </button>
      <ChangesButton card={cvEdits.some((edit) => edit.id === cv.id) ? editCard(cv.id) : null} ready={() => live.flush()} />
      {cv.status !== 'trashed' && <ClaudeButton isWorking={claude.isWorking} onOpen={(step) => (setIsMenuOpen(false), setClaudeStep(step))} />}
      {canEdit && (
        <button type="button" disabled={isLocked} title="For an email you already sent: it writes down who got it, and keeps it exactly as they have it" onClick={() => open('sent')}>
          Lock as sent
        </button>
      )}
    </>
  );
  const tabs: { id: View; label: string }[] = [
    ...(narrow ? [{ id: 'text' as const, label: 'Email' }] : []),
    { id: 'comments', label: `Comments${notes.open ? ` (${notes.open})` : ''}` },
    { id: 'checks', label: `Checks${issues ? ` (${issues})` : ''}` },
  ];
  const isOn = (id: View) => id === (narrow ? view : side);
  const tabList = tabs.map((tab) => (
    <button key={tab.id} type="button" role="tab" aria-selected={isOn(tab.id)} className={isOn(tab.id) ? 'on' : ''} onClick={() => setView(tab.id)}>
      {tab.label}
    </button>
  ));

  return (
    <>
      {!narrow && (
        <header className="topbar editor-topbar">
          <a className="back-button cv-back" aria-label="Back to the library" title="Back to the library" {...backTo('/cvs')}>
            ←
          </a>
          <SidebarButton list="cvs" />
          <div className="editing">
            <small>Email</small>
            <strong>{cv.name}</strong>
          </div>
          {saveState}
          <span className="bar-end">
            {peers}
            {actions}
            <HistoryButton cv={cv.id} />
            <AccountMenu />
          </span>
        </header>
      )}
      <div className={`editor cv-editor mail-editor${narrow ? ` narrow show-${view === 'text' ? 'write' : 'preview'}` : ''}${isLocked ? ' locked' : ''}`} style={splitOf(split)}>
        {narrow && (
          <div className="editor-bar">
            <a className="button menu-button" aria-label="Back to the library" {...backTo('/cvs')}>
              ←
            </a>
            <div className="editor-tabs" role="tablist">
              {tabList}
            </div>
            <button type="button" className="menu-button" aria-label="Menu" aria-expanded={isMenuOpen} onClick={() => setIsMenuOpen(true)}>
              ⋯
            </button>
          </div>
        )}
        {(notice || claude.shown.length > 0 || (narrow && (peers || doc.error))) && (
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
            {narrow && doc.error && saveState}
          </div>
        )}
        <div className="editor-main">
          <div className="mail-actions">
            {copy}
            {inMailApp}
            <small className="hint">{countWords([plainBody(body)])} words</small>
          </div>
          <EmailText cv={cv} editor={editor} value={doc.text} onChange={doc.setText} live={live.extension} documents={documents} comments={comments} onComment={startComment} onPointer={(position) => comments.onPointer(position) && !narrow && setView('comments')} onOpenComment={(id) => (comments.setActive(id), setView('comments'))} readOnly={!canEdit || isLocked} />
        </div>
        {!narrow && <SplitDivider label="Between the email and its comments" value={split} onChange={setSplit} />}
        <aside className="editor-preview">
          {!narrow && (
            <div className="preview-modes" role="tablist">
              {tabList}
            </div>
          )}
          {side === 'checks' && <Checks noun="email" checks={checks} onGo={(line) => goTo((text) => text.goTo(text.lineStart(line + doc.text.slice(0, email?.at ?? 0).split('\n').length - 1)))} onWords={() => setForm('words')} />}
          {side === 'comments' && <Notes thing="email" me={me} nameOf={nameOf} colorOf={colorOf} state={notes} changes={cvNotes} {...comments.list} onShow={showComment} />}
        </aside>
      </div>

      <div className="editor-notices">
        <UpdateNotice />
        <ClaudeBar on={claude} isAsking={claudeStep === 'ask'} />
      </div>
      {isMenuOpen && (
        <Popover title={cv.name} anchor={null} sheet onClose={() => setIsMenuOpen(false)}>
          <p>{saveState}</p>
          <div className="menu-list">
            {actions}
            <button type="button" onClick={() => (setIsMenuOpen(false), history.showCv(cv.id))}>
              History
            </button>
            <button type="button" onClick={() => (setIsMenuOpen(false), sidebar.setOpen(true))}>
              Switch or compare
            </button>
          </div>
        </Popover>
      )}
      <ClaudeBox step={claudeStep} onStep={setClaudeStep} subject={{ documentId: cv.id }} name={cv.name} comments={notes.open} ready={() => live.flush()} note={cv.frozenAt ? 'This email was sent, so Claude never changes it. Ask for a copy, and it changes that one.' : undefined} />
      {form === 'attach' && <AttachToJob cv={cv} documents={documents} before={() => live.flush()} onAttached={(id) => (id === cv.id ? void reload() : (window.location.hash = cvPath(id)))} onClose={() => setForm(null)} />}
      {form === 'details' && <CvDetails cv={cv} documents={documents} folders={folders} categories={categories} nameOf={nameOf} onSaved={reload} onClose={() => setForm(null)} />}
      {form === 'words' && <WordsToAvoid rules={rules} onSaved={reload} onClose={() => setForm(null)} />}
      {form === 'sent' && <MarkSent cv={cv} text={doc.text} source={null} layout={undefined} checks={checks} flush={() => live.flush()} onDone={async (message) => (setForm(null), await reload(), setNotice(message))} onClose={() => setForm(null)} />}
    </>
  );
}
