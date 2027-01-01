/** What was said with someone before a direct message, as one text to paste, and what Claude or a person does with it: write the message, or the next one. */
import { useState } from 'react';
import { createCv, saveConversation, type CvDocument } from '../cv/api.ts';
import { putWithJob } from '../jobs/attach.ts';
import { ClaudeIcon } from './ClaudeIcon.tsx';

interface Props {
  cv: CvDocument;
  /** Reads the library again. */
  onSaved: () => Promise<unknown>;
  /** Opens the box where Claude is asked. Left out while it can't be. */
  onAsk?: () => void;
  onNext: (id: string) => void;
}

/** The conversation with the message that was sent at its end. */
export const withSent = ({ conversation, content }: Pick<CvDocument, 'conversation' | 'content'>) => [conversation.trim(), `Me: ${content.trim()}`].filter(Boolean).join('\n\n');

export function Conversation({ cv, onSaved, onAsk, onNext }: Props) {
  const { id, conversation } = cv;
  /** What's typed and not saved yet, and what it was saved as when that began. */
  const [draft, setDraft] = useState<{ words: string; was: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const words = draft?.words ?? conversation;
  const isChanged = draft !== null && draft.words !== draft.was;
  const save = async () => {
    if (!isChanged) return;
    await saveConversation(id, draft.words, draft.was);
    await onSaved();
    setDraft(null);
  };
  const run = async (work: () => Promise<void>) => {
    setIsBusy(true);
    setError(null);
    await work().catch((failure: Error) => setError(failure.message));
    setIsBusy(false);
  };
  const next = async () => {
    await save();
    const made = await createCv({ kind: 'cv', purpose: 'dm', isText: true, name: nextName(cv.name), content: '', conversation: withSent({ ...cv, conversation: words }), folderId: cv.folderId, categoryId: cv.categoryId, tags: cv.tags });
    if (cv.job) await putWithJob(cv.job, made);
    await onSaved();
    onNext(made.id);
  };
  return (
    <div className="conversation">
      <label className="field">
        <span>{cv.frozenAt ? 'What was said before it' : 'What was said so far'}</span>
        <textarea maxLength={50000} readOnly={cv.status === 'trashed'} placeholder={'Paste the conversation here, the oldest message first. Like:\n\nMe: Hi Ana! I just applied for the game designer job.\nAna: Nice to meet you! Do you have a portfolio?'} value={words} onChange={(event) => setDraft({ words: event.target.value, was: draft?.was ?? conversation })} />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className={isChanged ? 'primary' : ''} disabled={!isChanged || isBusy} onClick={() => void run(save)}>
          {isChanged || !words ? 'Save' : 'Saved'}
        </button>
        {onAsk && (
          <button type="button" className="claude-button" disabled={!words.trim() || isBusy} title="Claude reads this and writes the message" onClick={() => void run(async () => (await save(), onAsk()))}>
            <ClaudeIcon />
            Draft the answer
          </button>
        )}
        {cv.frozenAt && (
          <button type="button" disabled={isBusy} title="Starts another message, with this one at the end of its conversation" onClick={() => void run(next)}>
            Write the next one
          </button>
        )}
      </div>
      <p className="hint">{cv.frozenAt ? 'Their answer to this message goes in the next one, which starts with all of this.' : "Claude reads this with the message, so its answer goes on from here. It isn't sent anywhere by itself."}</p>
    </div>
  );
}

/** "Message to Ana" is followed by "Message to Ana 2". */
export function nextName(name: string): string {
  const [, base, number] = /^(.*?)(?: (\d{1,3}))?$/s.exec(name)!;
  const end = ` ${Number(number ?? 1) + 1}`;
  return `${base!.slice(0, 120 - end.length)}${end}`;
}
