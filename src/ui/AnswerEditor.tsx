/**
 * One answer to a job's form, open to write: everyone types in it at once and it's saved as it's typed, with its
 * comments and its history under it, like a CV's editor.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { placeholder } from '@codemirror/view';
import { claudeFor } from '../content/claude.ts';
import { comments as commentMarks } from '../content/comments.ts';
import { cursorOf, cursors } from '../content/cursors.ts';
import { versionTime } from '../content/time.ts';
import type { LiveText } from '../cv/live.ts';
import { useLiveText } from '../cv/useLive.ts';
import { addAnswerNote, answerNotes, answerTransport, loadAnswerNotes, loadAnswerVersions, settleAnswer, type Answer, type AnswerVersion } from '../jobs/answers.ts';
import { useWho } from '../useWho.ts';
import { CodeEditor, type CodeEditorHandle } from './CodeEditor.tsx';
import { TextDiff } from './DiffView.tsx';
import { Notes, useNotes } from './Notes.tsx';
import { Peers } from './Peers.tsx';
import { SaveState } from './SaveState.tsx';
import { useTextComments } from './useTextComments.ts';

interface Props {
  job: string;
  answer: Answer;
  /** Claude is writing in it, so for now nobody else does. */
  isLocked: boolean;
  /** Reads the answers again, after this one changed. */
  onChanged: () => Promise<void>;
}

export function AnswerEditor({ job, answer, isLocked, onChanged }: Props) {
  const { id, question, needs_input, max_length } = answer;
  const { me, nameOf, colorOf } = useWho();
  const editor = useRef<CodeEditorHandle>(null);
  const code = useCallback(() => editor.current?.view() ?? null, []);
  const notes = useNotes(useCallback(() => loadAnswerNotes(id), [id]));
  const [start] = useState(() => ({ content: answer.answer, version: answer.text_version }));
  const doc = useLiveText({ text: start, transport: answerTransport(id), channel: `job:${job}`, part: id, me, nameOf, colorOf, view: code, onNotes: notes.reload, withClaude: isLocked });
  const { live } = doc;
  const [panel, setPanel] = useState<'comments' | 'history' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const comments = useTextComments({ live, version: doc.version, notes, code, nameOf, colorOf, add: (...comment) => addAnswerNote(id, ...comment), isShown: panel === 'comments' });
  const startComment = () => {
    comments.aboutSelection();
    setPanel('comments');
    requestAnimationFrame(() => requestAnimationFrame(() => comments.list.box.current?.focus()));
  };
  const latest = useRef({ startComment, onSelect: comments.onSelect, onOpen: (note: string) => (comments.setActive(note), setPanel('comments')), onChanged });
  latest.current = { startComment, onSelect: comments.onSelect, onOpen: (note) => (comments.setActive(note), setPanel('comments')), onChanged };
  // Made once, like the editor itself.
  const [extensions] = useState(() => [live.extension, cursors, commentMarks((note) => latest.current.onOpen(note), () => latest.current.startComment(), () => latest.current.onSelect()), placeholder('Write the answer')]);
  // What's shown once it's folded is what it says now.
  useEffect(() => {
    const from = start.version;
    const close = async () => {
      await live.flush();
      if (live.version !== from) await latest.current.onChanged();
    };
    return () => void close().catch(() => {});
  }, [live, start]);

  const settle = async () => {
    setError(null);
    try {
      await live.flush();
      await settleAnswer(id);
      await onChanged();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  const showComment = (note: string) => {
    const mark = comments.find(note);
    if (mark) editor.current!.select(mark.from, mark.to);
    return mark !== null;
  };
  const { length } = doc.text.trim();
  const tab = (which: NonNullable<typeof panel>, label: string) => (
    <button type="button" className={`small ghost${panel === which ? ' on' : ''}`} aria-expanded={panel === which} aria-label={`${label} on the answer to ${question}`} onClick={() => setPanel(panel === which ? null : which)}>
      {label}
    </button>
  );
  return (
    <div className="answer-editor">
      {needs_input && <p className="warning">{needs_input}</p>}
      <CodeEditor ref={editor} value={doc.text} onChange={doc.setText} problems={[]} language={extensions} live isProse label={`The answer to ${question}`} readOnly={isLocked} onPointer={(_line, position) => comments.onPointer(position) && setPanel('comments')} keys={[{ key: 'Mod-Alt-m', run: () => (latest.current.startComment(), true) }]} />
      {error && <p className="error">{error}</p>}
      <div className="row">
        {needs_input && (
          <button type="button" className="small primary" disabled={isLocked || !length} title={length ? 'Says that you wrote what Claude needed' : 'Write it first'} onClick={() => void settle()}>
            Done
          </button>
        )}
        {tab('comments', `Comments${notes.open ? ` (${notes.open})` : ''}`)}
        {tab('history', 'History')}
        <small className={max_length !== null && length > max_length ? 'warning' : 'hint'}>
          {length}
          {max_length !== null && ` of ${max_length}`} characters
        </small>
        <SaveState doc={doc} fixed={isLocked ? 'Claude is writing' : null} />
        {doc.peers.length > 0 && (
          <Peers
            peers={doc.peers}
            onPick={(peer) => {
              const at = cursorOf(code()!, peer.tab);
              if (at !== undefined) editor.current!.goTo(at);
            }}
          />
        )}
      </div>
      {panel === 'comments' && <Notes thing="answer" me={me} nameOf={nameOf} colorOf={colorOf} state={notes} changes={answerNotes} {...comments.list} onShow={showComment} />}
      {panel === 'history' && <AnswerHistory id={id} live={live} version={doc.version} text={doc.text} canEdit={!isLocked} />}
    </div>
  );
}

/** What it said each time someone worked on it, with what changed since and a way back. */
function AnswerHistory({ id, live, version, text, canEdit }: { id: string; live: LiveText; version: number; text: string; canEdit: boolean }) {
  const { nameOf } = useWho();
  const [versions, setVersions] = useState<AnswerVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let isHere = true;
    loadAnswerVersions(id).then((read) => isHere && setVersions(read), (failure: Error) => isHere && setError(failure.message));
    return () => {
      isHere = false;
    };
  }, [id, version]);
  const past = versions?.filter(({ content }) => content !== text) ?? [];
  return (
    <div className="answer-history">
      {error && <p className="error">{error}</p>}
      {!versions && !error && <p className="hint">Loading…</p>}
      {versions && past.length === 0 && <p className="hint">It hasn't said anything else.</p>}
      {past.map((one) => (
        <div key={one.id} className="job-step">
          <details>
            <summary>
              {versionTime(one.saved_at)} <small>{one.authors.map((author) => nameOf(one.through_claude ? claudeFor(author) : author)).join(', ')}</small> <span className="job-step-open">Compare with now</span>
            </summary>
            <TextDiff before={one.content} after={text} isNew={false} />
          </details>
          {canEdit && (
            <button type="button" className="small" title="Puts this back. What it says now stays in the history" onClick={() => void live.replace(one.content).then(() => setError(null), (failure: Error) => setError(failure.message))}>
              Restore
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
