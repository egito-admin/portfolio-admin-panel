/**
 * Something to send to someone outside: written by a person, or by Claude, which then waits in Changes. It's
 * copied from here and sent by hand, in LinkedIn or by email.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { ClaudeIcon } from './ClaudeIcon.tsx';

interface Props {
  label: string;
  saved: string;
  /** What Claude wrote, until someone says yes or no to it. */
  proposed?: string;
  /** The most characters where it goes, which it can still go over. */
  most?: number;
  onSave: (text: string) => Promise<boolean>;
  onDraft: () => void;
  draftLabel: string;
  /** Whether what's in it isn't saved. */
  hold: (isUnsaved: boolean) => void;
  /** More to do with it, after its buttons. */
  children?: ReactNode;
}

export function MessageBox({ label, saved, proposed, most, onSave, onDraft, draftLabel, hold, children }: Props) {
  /** Null while nobody is writing in it. */
  const [written, setWritten] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const text = written ?? saved;
  const isChanged = written !== null && written.trim() !== saved;
  useEffect(() => {
    hold(isChanged);
    return () => hold(false);
    // It only says so when that changes, whoever listens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isChanged]);
  const save = async () => {
    setIsBusy(true);
    if (await onSave(text.trim())) setWritten(null);
    setIsBusy(false);
  };
  const copy = (words: string) => navigator.clipboard.writeText(words).then(() => setCopied(words), () => setCopied(null));
  const copyButton = (words: string) => (
    <button type="button" className="small primary" disabled={!words.trim()} onClick={() => void copy(words)}>
      {copied === words && words ? 'Copied' : 'Copy'}
    </button>
  );
  const draft = (
    <button type="button" className="small claude-button" onClick={onDraft}>
      <ClaudeIcon />
      {text || proposed ? 'Draft another' : draftLabel}
    </button>
  );
  if (proposed !== undefined) {
    return (
      <div className="message">
        <p className="message-text">{proposed}</p>
        <p className="hint">Claude wrote this. It waits for you in Changes.</p>
        <div className="message-foot">
          {copyButton(proposed)}
          {draft}
          {children}
        </div>
      </div>
    );
  }
  if (!text && written === null) {
    return (
      <div className="message-foot">
        {draft}
        <button type="button" className="small" onClick={() => setWritten('')}>
          Write it myself
        </button>
        {children}
      </div>
    );
  }
  return (
    <div className="message">
      <textarea rows={4} maxLength={most ? 2000 : 4000} aria-label={label} autoFocus={written === ''} value={text} disabled={isBusy} onChange={(event) => setWritten(event.target.value)} />
      <div className="message-foot">
        {isChanged ? (
          <button type="button" className="small primary" disabled={isBusy} onClick={() => void save()}>
            Save
          </button>
        ) : (
          copyButton(text)
        )}
        {written !== null && (
          <button type="button" className="ghost small" disabled={isBusy} onClick={() => setWritten(null)}>
            Cancel
          </button>
        )}
        {written === null && draft}
        {children}
        {most && (
          <small className={text.trim().length > most ? 'warning' : ''} title="LinkedIn's free invitations take this many">
            {text.trim().length} of {most}
          </small>
        )}
      </div>
    </div>
  );
}
