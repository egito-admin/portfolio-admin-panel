/** A job's CV or letter with what a form takes of it: its PDF to upload, and a letter's words to paste. */
import { useState } from 'react';
import { faDownload } from '@fortawesome/free-solid-svg-icons/faDownload';
import { download } from '../cv/download.ts';
import { readyPdf, readyWords } from '../cv/ready.ts';
import { slotName, type Drafts } from '../jobs/proposals.ts';
import { CopyButton } from './CopyButton.tsx';
import { Icon } from './Sidebar.tsx';

export function ReadyDocument({ document: { id, slot } }: { document: Drafts['documents'][number] }) {
  const [isMaking, setIsMaking] = useState(false);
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
  return (
    <div className="ready-document">
      <a className="button small" href={`#/cvs/${id}`} title="Open it in the library">
        {slotName(slot)}
      </a>
      {slot !== 'text' && (
        <button type="button" className="small with-icon" aria-label={`Download the ${slotName(slot)} as a PDF`} disabled={isMaking} onClick={() => void save()}>
          <Icon of={faDownload} />
          {isMaking ? 'Making it…' : 'PDF'}
        </button>
      )}
      {slot !== 'cv' && <CopyButton text={() => readyWords(id)} about={`the text of the ${slotName(slot)}`} label="Copy its text" />}
      {error && <small className="error">{error}</small>}
    </div>
  );
}
