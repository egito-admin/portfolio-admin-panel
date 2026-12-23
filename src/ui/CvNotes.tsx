/**
 * The comments on a CV: about the words someone selected, or about the whole CV, each with
 * its answers, and settled once it's dealt with.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ago } from '../content/time.ts';
import { addNote, deleteNote, editNote, finishNote, loadNotes, type CvNote } from '../cv/api.ts';

export function useNotes(id: string) {
  const [read, setRead] = useState<{ version: number; notes: CvNote[] }>({ version: 0, notes: [] });
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(
    () =>
      loadNotes(id).then(
        (loaded) => (setRead((before) => (JSON.stringify(before) === JSON.stringify(loaded) ? before : loaded)), setError(null)),
        (failure: Error) => setError(failure.message),
      ),
    [id],
  );
  useEffect(() => {
    reload();
  }, [reload]);
  /** Makes a change and reads the comments again. False when it failed. */
  const run = async (work: Promise<void>) => {
    try {
      await work;
      await reload();
      return true;
    } catch (failure) {
      setError((failure as Error).message);
      return false;
    }
  };
  return { ...read, error, run, reload, open: read.notes.filter((note) => !note.replyTo && !note.done).length };
}

function NoteForm({ label, action = 'Add', start = '', focus = false, onAdd, onCancel }: { label: string; action?: string; start?: string; focus?: boolean; onAdd: (body: string) => Promise<boolean>; onCancel?: () => void }) {
  const [body, setBody] = useState(start);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    if (await onAdd(body.trim())) setBody('');
    setBusy(false);
  };
  return (
    <form className="note-form" onSubmit={submit}>
      <textarea aria-label={label} placeholder={label} rows={2} maxLength={2000} autoFocus={focus} value={body} onChange={(event) => setBody(event.target.value)} />
      <button type="submit" disabled={busy || !body.trim()}>
        {action}
      </button>
      {onCancel && (
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
      )}
    </form>
  );
}

interface Props {
  id: string;
  me: string | undefined;
  nameOf: (user: string | null) => string;
  state: ReturnType<typeof useNotes>;
  /** The words a new comment is about, or null when it's about the whole CV. */
  draft: string | null;
  onDropDraft: () => void;
  /** Adds the comment being written. */
  onAdd: (body: string) => Promise<void>;
  /** The comment being looked at. */
  active: string | null;
  /** Shows a comment's words in the text. False when they aren't there anymore. */
  onShow: (id: string) => boolean;
}

export function CvNotes({ id, me, nameOf, state, draft, onDropDraft, onAdd, active, onShow }: Props) {
  const { notes, error, run } = state;
  const [writing, setWriting] = useState<{ answer?: string; edit?: string }>({});
  const [resolved, setResolved] = useState(false);
  const [gone, setGone] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const line = (note: CvNote): ReactNode => (
    <>
      <small>
        {nameOf(note.author)} · {ago(note.createdAt)}
        {note.edited && ' · edited'}
        {note.author === me && (
          <>
            <button type="button" className="ghost small" onClick={() => setWriting({ edit: note.id })}>
              Edit
            </button>
            <button type="button" className="ghost small" onClick={() => run(deleteNote(note.id))}>
              Delete
            </button>
          </>
        )}
      </small>
      {writing.edit === note.id ? (
        <NoteForm label="Your comment" action="Save" focus start={note.body} onAdd={async (body) => (await run(editNote(note.id, body))) && (setWriting({}), true)} onCancel={() => setWriting({})} />
      ) : (
        <p>{note.body}</p>
      )}
    </>
  );
  const threads = notes.filter((note) => !note.replyTo);
  const settled = threads.filter((note) => note.done).length;
  // In the order of the text, with the ones about the whole CV first.
  const shown = threads.filter((note) => resolved || !note.done).sort((a, b) => Number(a.done) - Number(b.done) || Number(a.quote !== null) - Number(b.quote !== null) || a.from - b.from);
  return (
    <div className="cv-side-panel">
      {draft !== null && (
        <blockquote className="cv-quote">
          {draft}{' '}
          <button type="button" className="ghost small" onClick={onDropDraft}>
            Comment on the whole CV instead
          </button>
        </blockquote>
      )}
      <NoteForm key={draft} focus={draft !== null} label={draft === null ? 'A comment about the whole CV' : 'A comment about these words'} onAdd={(body) => run(onAdd(body))} />
      {error && <p className="error">{error}</p>}
      {shown.map((note) => (
        <article key={note.id} ref={note.id === active ? card : undefined} className={`cv-note${note.done ? ' done' : ''}${note.id === active ? ' active' : ''}`}>
          {note.quote !== null && (
            <button type="button" className="cv-quote" title="Show it in the text" disabled={note.done} onClick={() => setGone(onShow(note.id) ? null : note.id)}>
              {note.quote}
            </button>
          )}
          {gone === note.id && <p className="hint">These words aren't in the text anymore.</p>}
          {line(note)}
          {notes
            .filter((answer) => answer.replyTo === note.id)
            .map((answer) => (
              <div key={answer.id} className="cv-answer">
                {line(answer)}
              </div>
            ))}
          {writing.answer === note.id ? (
            <NoteForm label="Your answer" focus onAdd={async (body) => (await run(addNote(id, body, { replyTo: note.id }))) && (setWriting({}), true)} onCancel={() => setWriting({})} />
          ) : (
            <div className="row">
              <button type="button" className="ghost small" onClick={() => setWriting({ answer: note.id })}>
                Answer
              </button>
              <button type="button" className="ghost small" onClick={() => run(finishNote(note.id, !note.done))}>
                {note.done ? 'Open again' : 'Resolve'}
              </button>
            </div>
          )}
        </article>
      ))}
      {!threads.length && <p className="empty">No comments yet. Select some words in the text and press Comment, or write about the whole CV here.</p>}
      {settled > 0 && (
        <button type="button" className="ghost small" aria-pressed={resolved} onClick={() => setResolved(!resolved)}>
          {resolved ? 'Hide' : 'Show'} the {settled} resolved
        </button>
      )}
    </div>
  );
}
