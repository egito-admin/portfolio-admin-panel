/**
 * An email as it will look in Outlook, or a direct message as the plain text it is. An email has who it's to, its
 * subject and what's attached in fields of their own, and under them what it says, on the white page it will be read
 * on. All of it is one text that everyone types in at once (cv/email.ts).
 */
import { useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { faDownload } from '@fortawesome/free-solid-svg-icons/faDownload';
import { faPaperclip } from '@fortawesome/free-solid-svg-icons/faPaperclip';
import { openSearchPanel } from '@codemirror/search';
import type { Command } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { comments as commentMarks } from '../content/comments.ts';
import { cursors } from '../content/cursors.ts';
import type { CvDocument } from '../cv/api.ts';
import { download } from '../cv/download.ts';
import { attachedIn, attachedLine, emailOf, fieldEdit, type Attached, type Field } from '../cv/email.ts';
import { bold, bullets, emailLook, italic, link } from '../cv/emailLook.ts';
import { hasPage, listOf, nounOf } from '../cv/library.ts';
import { readyPdf } from '../cv/ready.ts';
import { CodeEditor, type CodeEditorHandle } from './CodeEditor.tsx';
import { CopyButton } from './CopyButton.tsx';
import { Popover } from './Popover.tsx';
import { Icon } from './Sidebar.tsx';
import { SEARCH } from './textLook.tsx';
import type { useTextComments } from './useTextComments.ts';
import { useNarrow } from './useNarrow.ts';

const TOOLS: { label: ReactNode; name: string; title: string; run: Command }[] = [
  { label: <b>B</b>, name: 'Bold', title: 'Bold (Ctrl+B)', run: bold },
  { label: <i>I</i>, name: 'Italic', title: 'Italic (Ctrl+I)', run: italic },
  { label: 'Link', name: 'Link', title: 'A link around the selected words (Ctrl+K)', run: link },
  { label: '• Bullets', name: 'Bullets', title: 'Turns these lines into bullets, or back', run: bullets },
];

interface Props {
  cv: CvDocument;
  editor: RefObject<CodeEditorHandle | null>;
  value: string;
  onChange: (text: string) => void;
  live: Extension;
  documents: CvDocument[];
  comments: ReturnType<typeof useTextComments>;
  /** Starts a comment about what's selected. */
  onComment: () => void;
  onPointer: (position: number) => void;
  onOpenComment: (id: string) => void;
  readOnly: boolean;
  /** Only words, with no fields on top and no look. */
  isPlain?: boolean;
}

export function EmailText({ cv, editor, value, onChange, live, documents, comments, onComment, onPointer, onOpenComment, readOnly, isPlain = false }: Props) {
  const latest = useRef({ onComment, onOpenComment, onSelect: comments.onSelect });
  latest.current = { onComment, onOpenComment, onSelect: comments.onSelect };
  // Made once, like the editor itself.
  const [extensions] = useState(() => [live, cursors, commentMarks((id) => latest.current.onOpenComment(id), () => latest.current.onComment(), () => latest.current.onSelect()), SEARCH, ...(isPlain ? [] : [emailLook])]);
  const email = useMemo(() => emailOf(value), [value]);
  const set = (field: Field, words: string) => {
    const view = editor.current!.view()!;
    // These lines are closed to whoever types in the body (cv/emailLook.ts).
    view.dispatch({ changes: fieldEdit(view.state.doc.toString(), field, words), filter: false, userEvent: 'input' });
  };
  const line = (field: 'To' | 'Cc' | 'Subject', hint: string) => (
    <div className="mail-field">
      <label>
        <span>{field}</span>
        <input type={field === 'Subject' ? 'text' : 'email'} multiple={field !== 'Subject' || undefined} spellCheck={field === 'Subject'} autoComplete="off" placeholder={hint} readOnly={readOnly} value={email!.fields[field] ?? ''} onChange={(event) => set(field, event.target.value)} />
      </label>
      {email!.fields[field]?.trim() && <CopyButton text={email!.fields[field]!.trim()} about={field === 'Subject' ? 'the subject' : `who is in ${field}`} />}
    </div>
  );
  return (
    <div className="mail">
      <div className="toolbar" role="toolbar" aria-label="Formatting">
        {!readOnly &&
          !isPlain &&
          TOOLS.map(({ label, name, title, run }) => (
            <button key={name} type="button" aria-label={name} title={title} onClick={() => editor.current!.run(run)}>
              {label}
            </button>
          ))}
        {!isPlain && <span className="toolbar-gap" />}
        <button type="button" title="Find and replace (Ctrl+F)" onClick={() => editor.current!.run(openSearchPanel)}>
          Find
        </button>
        <button type="button" title="A comment about the selected words (Ctrl+Alt+M), or about all of it" onClick={onComment}>
          Comment
        </button>
      </div>
      <div className="mail-sheet">
        {email ? (
          <div className="mail-head">
            {line('To', 'Who it goes to, with commas between them')}
            {line('Cc', 'Nobody')}
            {line('Subject', 'What it is about')}
            <Attachments job={cv.job} files={attachedIn(email.fields.Attachments)} documents={documents} onChange={readOnly ? undefined : (files) => set('Attachments', attachedLine(files))} />
          </div>
        ) : isPlain ? null : (
          <p className="notice-bar">This text doesn't start with who it's to and its subject, so there are no fields for them.</p>
        )}
        <CodeEditor ref={editor} value={value} onChange={onChange} problems={[]} onPointer={(_line, position) => onPointer(position)} language={extensions} live isProse label={isPlain ? 'What the message says' : 'What the email says'} readOnly={readOnly} keys={[{ key: 'Mod-Alt-m', run: () => (latest.current.onComment(), true) }]} />
      </div>
    </div>
  );
}

/** The documents that go with it, each to open or to download as the PDF to attach. */
function Attachments({ job, files, documents, onChange }: { job: string | null; files: Attached[]; documents: CvDocument[]; onChange?: (files: Attached[]) => void }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const narrow = useNarrow();
  const save = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      const { name, pdf } = await readyPdf(id);
      download(name, pdf, 'application/pdf');
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(null);
  };
  const free = documents.filter((cv) => hasPage(cv) && cv.status === 'active' && !files.some(({ id }) => id === cv.id));
  const its = job === null ? [] : free.filter((cv) => cv.job === job);
  const add = (all: CvDocument[]) => (setAnchor(null), onChange!([...files, ...all.map(({ id, name }) => ({ id, name }))]));
  return (
    <div className="mail-field mail-files">
      <span>Attached</span>
      <div>
        {files.map(({ id, name }) => {
          const cv = documents.find((one) => one.id === id);
          return (
            <span key={id} className="mail-file">
              {cv ? (
                <a href={`#/cvs/${id}`} title={`Open this ${nounOf(cv)}`}>
                  <Icon of={faPaperclip} /> {cv.name}
                </a>
              ) : (
                <span className="warning">{name} was deleted</span>
              )}
              {cv && (
                <button type="button" className="ghost small with-icon" aria-label={`Download ${cv.name} as a PDF`} disabled={busy !== null} onClick={() => void save(id)}>
                  <Icon of={faDownload} /> {busy === id ? 'Making it…' : 'PDF'}
                </button>
              )}
              {onChange && (
                <button type="button" className="ghost small" aria-label={`Take ${cv?.name ?? name} off`} title="Take it off" onClick={() => onChange(files.filter((file) => file.id !== id))}>
                  ×
                </button>
              )}
            </span>
          );
        })}
        {onChange && (
          <button type="button" className="ghost small" aria-haspopup="dialog" onClick={(event) => setAnchor(event.currentTarget.getBoundingClientRect())}>
            + Attach
          </button>
        )}
        {!onChange && !files.length && <small className="hint">Nothing</small>}
        {onChange && !files.length && its.length > 0 && (
          <button type="button" className="ghost small" onClick={() => add(its)}>
            + This job's {its.map(nounOf).join(' and ')}
          </button>
        )}
        {error && <p className="error">{error}</p>}
      </div>
      {anchor && (
        <Popover title="Attach" anchor={anchor} sheet={narrow} onClose={() => setAnchor(null)}>
          <Choose documents={free} job={job} onPick={(cv) => add([cv])} />
        </Popover>
      )}
    </div>
  );
}

function Choose({ documents, job, onPick }: { documents: CvDocument[]; job: string | null; onPick: (cv: CvDocument) => void }) {
  const [search, setSearch] = useState('');
  const found = documents.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()));
  const groups = [
    { label: "This job's", all: found.filter((cv) => job !== null && cv.job === job) },
    { label: 'CVs', all: found.filter((cv) => listOf(cv) === 'cv' && (job === null || cv.job !== job)) },
    { label: 'Cover letters', all: found.filter((cv) => listOf(cv) === 'letter' && (job === null || cv.job !== job)) },
  ];
  return (
    <div className="mail-choose">
      <input type="search" autoFocus aria-label="Search the CVs and letters" placeholder="Search by name" value={search} onChange={(event) => setSearch(event.target.value)} />
      {groups.map(
        ({ label, all }) =>
          all.length > 0 && (
            <div key={label} className="menu-list" role="group" aria-label={label}>
              <small>{label}</small>
              {all.map((cv) => (
                <button key={cv.id} type="button" onClick={() => onPick(cv)}>
                  {cv.name}
                </button>
              ))}
            </div>
          ),
      )}
      {!found.length && <p className="hint">Nothing with a page has that name.</p>}
    </div>
  );
}
