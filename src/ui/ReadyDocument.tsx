/** A job's CV, letter or email with what's needed of it: its PDF to upload, a letter's words to paste in a form, and an email to paste in Outlook. */
import { useState } from 'react';
import { faDownload } from '@fortawesome/free-solid-svg-icons/faDownload';
import { download } from '../cv/download.ts';
import { readyEmail, readyPdf, readyWords } from '../cv/ready.ts';
import { slotName, type Drafts } from '../jobs/proposals.ts';
import { CopyButton } from './CopyButton.tsx';
import { Icon } from './Sidebar.tsx';

export function ReadyDocument({ document: { id, slot }, onTakeOff }: { document: Drafts['documents'][number]; /** Left out while it can't leave its job. */ onTakeOff?: () => Promise<void> }) {
  const [isMaking, setIsMaking] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setIsMaking(true);
    setError(null);
    try {
      const { name, pdf } = await readyPdf(id);
      download(name, pdf, 'application/pdf');
    } catch (failure) {
      setError((failure as Error).message);
    }
    setIsMaking(false);
  };
  const takeOff = async () => {
    setIsLeaving(true);
    setError(null);
    await onTakeOff!().catch((failure: Error) => setError(failure.message));
    setIsLeaving(false);
  };
  return (
    <div className="ready-document">
      <a className="button small" href={`#/cvs/${id}`} title="Open it in the library">
        {slotName(slot)}
      </a>
      {(slot === 'cv' || slot === 'letter') && (
        <button type="button" className="small with-icon" aria-label={`Download the ${slotName(slot)} as a PDF`} disabled={isMaking} onClick={() => void save()}>
          <Icon of={faDownload} />
          {isMaking ? 'Making it…' : 'PDF'}
        </button>
      )}
      {slot === 'email' && <CopyButton text={async () => (await readyEmail(id)).text} html={async () => (await readyEmail(id)).html} about="the email with its look" label="Copy for Outlook" />}
      {(slot === 'letter' || slot === 'text') && <CopyButton text={() => readyWords(id)} about={`the text of the ${slotName(slot)}`} label="Copy its text" />}
      {onTakeOff && (
        <button type="button" className="ghost small" aria-label={`Take the ${slotName(slot)} off the job`} title="Takes it off this job. It stays in the library." disabled={isLeaving} onClick={() => void takeOff()}>
          Take off
        </button>
      )}
      {error && <small className="error">{error}</small>}
    </div>
  );
}
