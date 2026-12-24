/**
 * The comments on a CV or a post: about the words someone selected, or about all of it, each with
 * its answers, and settled once it's dealt with. A comment's border and the line beside its
 * quote have its author's color, and its background the color they gave it.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { NOTE_COLORS, paintOf } from '../content/colors.ts';
import { ago } from '../content/time.ts';
import { writerOf, type Note, type notesIn, type Written } from '../notes.ts';
import { Person } from './Person.tsx';
import { Swatches } from './Swatches.tsx';

/** `load` has to stay the same function for the same thing, or it's read again each time. */
export function useNotes<Kind extends Note>(load: () => Promise<{ version: number; notes: Kind[] }>) {
  const [read, setRead] = useState<{ version: number; notes: Kind[] }>({ version: 0, notes: [] });
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(
    () =>
      load().then(
        (loaded) => (setRead((before) => (JSON.stringify(before) === JSON.stringify(loaded) ? before : loaded)), setError(null)),
        (failure: Error) => setError(failure.message),
      ),
    [load],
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

export const UNWRITTEN: Written = { body: '', color: null };

const COLORS = [{ value: null, label: 'No color' }, ...NOTE_COLORS];

interface FormProps {
  label: string;
  action?: string;
  box?: RefObject<HTMLTextAreaElement | null>;
  focus?: boolean;
  written: Written;
  onWrite: (written: Written) => void;
  onAdd: () => Promise<unknown>;
  onCancel?: () => void;
}

function NoteForm({ label, action = 'Add', box, focus = false, written, onWrite, onAdd, onCancel }: FormProps) {
  const [busy, setBusy] = useState(false);
  const ready = !busy && written.body.trim() !== '';
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    await onAdd();
    setBusy(false);
  };
  /** Enter adds it and Shift+Enter starts a new line. A touch keyboard has no Shift+Enter, so there Enter stays a new line. */
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || matchMedia('(pointer: coarse)').matches) return;
    event.preventDefault();
    event.currentTarget.form!.requestSubmit();
  };
  return (
    <form className="thread-form" onSubmit={submit}>
      <textarea ref={box} style={{ background: paintOf(written.color) }} aria-label={label} placeholder={label} rows={2} maxLength={2000} autoFocus={focus} value={written.body} onChange={(event) => onWrite({ ...written, body: event.target.value })} onKeyDown={onKey} />
      <div className="row">
        <Swatches label="The comment's color" colors={COLORS} value={written.color} onChange={(color) => onWrite({ ...written, color })} />
        {onCancel && (
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" disabled={!ready} title="Or press Enter. Shift+Enter starts a new line.">
          {action}
        </button>
      </div>
    </form>
  );
}

interface Props {
  /** What they're about, by name. */
  thing: 'CV' | 'post';
  me: string | undefined;
  nameOf: (user: string | null) => string;
  colorOf: (user: string | null) => string;
  state: { notes: Note[]; error: string | null; run: (work: Promise<void>) => Promise<boolean> };
  /** Changing the comments that are there (notes.ts). */
  changes: ReturnType<typeof notesIn>;
  onAnswer: (to: string, written: Written) => Promise<void>;
  /** The words a new comment is about, or null when it's about all of it. */
  draft: string | null;
  onDropDraft: () => void;
  /** The new comment, kept by the editor so another tab or selection doesn't lose it. */
  written: Written;
  onWrite: (written: Written) => void;
  /** Its text box. */
  box: RefObject<HTMLTextAreaElement | null>;
  /** Adds the comment being written. */
  onAdd: (written: Written) => Promise<void>;
  /** The comment being looked at. */
  active: string | null;
  /** Shows a comment's words in the text. False when they aren't there anymore. */
  onShow: (id: string) => boolean;
}

export function Notes({ thing, me, nameOf, colorOf, state, changes, onAnswer, draft, onDropDraft, written, onWrite, box, onAdd, active, onShow }: Props) {
  const { notes, error, run } = state;
  /** The answer or the change being written, and to which comment. */
  const [other, setOther] = useState<{ to: string; kind: 'answer' | 'edit'; written: Written } | null>(null);
  const [resolved, setResolved] = useState(false);
  const [gone, setGone] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const otherForm = (label: string, action: string, save: (written: Written) => Promise<void>) =>
    other && (
      <NoteForm
        label={label}
        action={action}
        focus
        written={other.written}
        onWrite={(next) => setOther({ ...other, written: next })}
        onAdd={async () => (await run(save({ ...other.written, body: other.written.body.trim() }))) && setOther(null)}
        onCancel={() => setOther(null)}
      />
    );

  const message = (note: Note, about?: ReactNode): ReactNode => (
    <div className="thread-note" style={{ borderColor: colorOf(writerOf(note)), background: paintOf(note.color) }}>
      <header>
        <Person user={writerOf(note)} />
        <strong>{nameOf(writerOf(note))}</strong>
        <small>
          {ago(note.createdAt)}
          {note.edited && ', edited'}
        </small>
        {note.author === me && (
          <span className="row">
            <button type="button" className="ghost small" onClick={() => setOther({ to: note.id, kind: 'edit', written: { body: note.body, color: note.color } })}>
              Edit
            </button>
            <button type="button" className="ghost small" onClick={() => run(changes.remove(note.id))}>
              Delete
            </button>
          </span>
        )}
      </header>
      {about}
      {other?.kind === 'edit' && other.to === note.id ? otherForm('Your comment', 'Save', (next) => changes.edit(note.id, next)) : <p>{note.body}</p>}
    </div>
  );
  const threads = notes.filter((note) => !note.replyTo);
  const settled = threads.filter((note) => note.done).length;
  // In the order of the text, with the ones about all of it first.
  const shown = threads.filter((note) => resolved || !note.done).sort((a, b) => Number(a.done) - Number(b.done) || Number(a.quote !== null) - Number(b.quote !== null) || a.from - b.from);
  return (
    <div className="side-panel">
      {draft !== null && (
        <>
          <blockquote className="quote" style={{ borderColor: colorOf(me ?? null) }}>{draft}</blockquote>
          <button type="button" className="ghost small" onClick={onDropDraft}>
            Comment on the whole {thing} instead
          </button>
        </>
      )}
      <NoteForm box={box} label={draft === null ? `A comment about the whole ${thing}` : 'A comment about the selected words'} written={written} onWrite={onWrite} onAdd={() => run(onAdd({ ...written, body: written.body.trim() }))} />
      {error && <p className="error">{error}</p>}
      {shown.map((note) => (
        <article key={note.id} ref={note.id === active ? card : undefined} className={`thread${note.done ? ' done' : ''}${note.id === active ? ' active' : ''}`}>
          {message(
            note,
            <>
              {note.quote !== null && (
                <button type="button" className="quote" style={{ borderColor: colorOf(writerOf(note)) }} title="Show it in the text" disabled={note.done} onClick={() => setGone(onShow(note.id) ? null : note.id)}>
                  {note.quote}
                </button>
              )}
              {gone === note.id && <p className="hint">These words aren't in the text anymore.</p>}
            </>,
          )}
          <div className="thread-answers">
            {notes
              .filter((answer) => answer.replyTo === note.id)
              .map((answer) => (
                <div key={answer.id}>{message(answer)}</div>
              ))}
            {other?.kind === 'answer' && other.to === note.id ? (
              otherForm('Your answer', 'Add', (next) => onAnswer(note.id, next))
            ) : (
              <div className="row">
                <button type="button" className="ghost small" onClick={() => setOther({ to: note.id, kind: 'answer', written: UNWRITTEN })}>
                  Answer
                </button>
                <button type="button" className="ghost small" onClick={() => run(changes.finish(note.id, !note.done))}>
                  {note.done ? 'Open again' : 'Resolve'}
                </button>
              </div>
            )}
          </div>
        </article>
      ))}
      {!threads.length && <p className="empty">No comments yet. Select some words in the text to comment on them, or write about the whole {thing} here.</p>}
      {settled > 0 && (
        <button type="button" className="ghost small" aria-pressed={resolved} onClick={() => setResolved(!resolved)}>
          {resolved ? 'Hide' : 'Show'} the {settled} resolved
        </button>
      )}
    </div>
  );
}
