/**
 * All that was written for a job, a button for each: it opens the document, and the menu beside it copies or downloads it
 * without opening it, says when it was sent, or takes it off the job.
 */
import { useState, type MouseEvent } from 'react';
import { faClockRotateLeft } from '@fortawesome/free-solid-svg-icons/faClockRotateLeft';
import { faListCheck } from '@fortawesome/free-solid-svg-icons/faListCheck';
import { download } from '../cv/download.ts';
import { readyEmail, readyPdf, readyWords } from '../cv/ready.ts';
import { isAtWork, type Work } from '../jobs/application.ts';
import { canChangeDay, canDetach, canMarkSent, detachDocument, markDocumentSent } from '../jobs/attach.ts';
import { namesOfAll, type JobDocument } from '../jobs/proposals.ts';
import { answersPath } from '../jobs/route.ts';
import { dayOf, shortDay } from '../jobs/track.ts';
import { useNow } from './ClaudeBar.tsx';
import { PastButton } from './ClaudePast.tsx';
import { copyWords } from './copying.ts';
import { FormModal } from './CvDetails.tsx';
import { DOCUMENT_ICON } from './documentIcon.ts';
import { useMenu, type MenuItem } from './Menu.tsx';
import { Icon } from './Sidebar.tsx';

interface Props {
  job: { id: string; title: string; is_applied: boolean };
  work: Work;
  /** Reads it again, after anything that changed. */
  onChanged: () => Promise<unknown>;
  /** On the page of the answers themselves. */
  isOnAnswers?: boolean;
}

export function JobPapers({ job, work, onChanged, isOnAnswers = false }: Props) {
  const { documents, answers } = work.drafts;
  const [menu, menuOf] = useMenu();
  const now = useNow();
  const [said, setSaid] = useState<{ words: string; isError?: boolean } | null>(null);
  const [dating, setDating] = useState<JobDocument | null>(null);
  const names = namesOfAll(documents);
  const today = dayOf(new Date());
  const run = (work: () => Promise<unknown>, done: string, doing?: string) => () => {
    setSaid(doing ? { words: doing } : null);
    work().then(
      () => setSaid({ words: done }),
      (failure: Error) => setSaid({ words: failure.message, isError: true }),
    );
  };
  const menuItems = (document: JobDocument): MenuItem[] => {
    const { id, slot } = document;
    const name = names.get(id)!;
    const save = async () => {
      const { name, pdf } = await readyPdf(id);
      download(name, pdf, 'application/pdf');
    };
    return [
      ...(slot === 'cv' || slot === 'letter' ? [{ label: 'Download the PDF', run: run(save, `${name} downloaded`, 'Making the PDF…') }] : []),
      ...(slot === 'letter' || slot === 'text' || slot === 'dm' ? [{ label: 'Copy its text', run: run(() => copyWords(() => readyWords(id)), `${name} copied`) }] : []),
      ...(slot === 'email' ? [{ label: 'Copy for Outlook', run: run(() => copyWords(async () => (await readyEmail(id)).text, async () => (await readyEmail(id)).html), `${name} copied, paste it in Outlook`) }] : []),
      ...(canMarkSent(job, document) ? [{ label: 'I sent it', run: () => setDating(document) }] : []),
      ...(canChangeDay(document) ? [{ label: 'Change the day it was sent', run: () => setDating(document) }] : []),
      ...(canDetach(job, document) && !isAtWork(work.requests, now, id) ? [{ label: 'Take it off this job', danger: true, run: run(() => detachDocument(id).then(onChanged), `${name} is off this job. It stays in the library.`) }] : []),
    ];
  };
  const noteOf = ({ isSent, sentAt }: JobDocument) => (sentAt ? `Sent ${shortDay(dayOf(sentAt), today)}` : job.is_applied && !isSent ? 'Not sent yet' : null);
  return (
    <>
      {menu}
      {documents.map((document) => {
        const { id, slot } = document;
        const name = names.get(id)!;
        const note = noteOf(document);
        const more: (event: MouseEvent) => void = menuOf(name, () => menuItems(document));
        return (
          <span key={id} className="paper" onContextMenu={more}>
            <a className="button with-icon" href={`#/cvs/${id}`} title={document.name}>
              <Icon of={DOCUMENT_ICON[slot]} />
              <span>
                {name}
                {note && <small>{note}</small>}
              </span>
            </a>
            <button type="button" aria-haspopup="menu" aria-label={`More about the ${name}`} title="Copy, download and more" onClick={more}>
              ⋯
            </button>
          </span>
        );
      })}
      {!isOnAnswers && answers.length > 0 && (
        <a className="button with-icon paper-link" href={`#${answersPath(job.id)}`}>
          <Icon of={faListCheck} /> Form answers
        </a>
      )}
      <PastButton subject={{ jobId: job.id }} name={job.title} icon={faClockRotateLeft} />
      {said && (
        <small role="status" className={said.isError ? 'error' : 'paper-said'}>
          {said.words}
        </small>
      )}
      {dating && <SentDay document={dating} name={names.get(dating.id)!} onSaved={onChanged} onClose={() => setDating(null)} />}
    </>
  );
}

/** When a document that didn't go out with the application was sent. */
function SentDay({ document: { id, isSent, sentAt }, name, onSaved, onClose }: { document: JobDocument; name: string; onSaved: () => Promise<unknown>; onClose: () => void }) {
  const today = dayOf(new Date());
  const [day, setDay] = useState(sentAt ? dayOf(sentAt) : today);
  return (
    <FormModal
      title={`${name}: the day you sent it`}
      action="Save"
      onClose={onClose}
      onSave={async () => {
        await markDocumentSent(id, day);
        await onSaved();
      }}
    >
      <label className="field">
        <span>Sent on</span>
        <input type="date" autoFocus required max={today} value={day} onChange={(event) => setDay(event.target.value)} />
      </label>
      {!isSent && <p className="hint">This also locks its text as they have it. To reuse it, make a copy.</p>}
    </FormModal>
  );
}
