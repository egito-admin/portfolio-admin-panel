/** Attaching a document of the library to a job: from the job, where the document is picked, or from the document, where the job is. */
import { useEffect, useState, type ReactNode } from 'react';
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus';
import { loadCvs, type CvDocument } from '../cv/api.ts';
import { hasWords, matches, nounOf } from '../cv/library.ts';
import { attachDocument, attachWritten, canAttach, canBeSentApart, isBase, likelyFirst, loadOpenJobs, names, onlyCopied, slotOf, takenIn, type OpenJob, type Written } from '../jobs/attach.ts';
import { slotName, STATUS, type JobDocument, type Slot } from '../jobs/proposals.ts';
import type { Job } from '../jobs/stats.ts';
import { dayOf } from '../jobs/track.ts';
import { useWorkspace } from '../workspace.tsx';
import { FormModal } from './CvDetails.tsx';
import { Icon } from './Sidebar.tsx';
import { Switch } from './Switch.tsx';

/** The most that are listed at once. A search finds the rest. */
const MOST = 40;

function PickOne<T extends { id: string }>({ label, all, chosen, onChoose, isFound, show, none }: { label: string; all: T[] | null; chosen: string | null; onChoose: (id: string) => void; isFound: (one: T, search: string) => boolean; show: (one: T) => { name: string; more: string }; none: string }) {
  const [search, setSearch] = useState('');
  if (!all) return <p className="hint">Loading…</p>;
  if (!all.length) return <p className="hint">{none}</p>;
  // The one that's chosen stays in sight, whatever is searched for next.
  const found = all.filter((one) => one.id === chosen || isFound(one, search));
  return (
    <>
      <input type="search" autoFocus aria-label={`Search the ${label}`} placeholder={`Search ${all.length} ${label}`} value={search} onChange={(event) => setSearch(event.target.value)} />
      <div className="pick-list" role="radiogroup" aria-label={`The ${label}`}>
        {found.slice(0, MOST).map((one) => {
          const { name, more } = show(one);
          return (
            <label key={one.id}>
              <input type="radio" name="pick-one" checked={one.id === chosen} onChange={() => onChoose(one.id)} />
              <span>
                {name}
                <small>{more}</small>
              </span>
            </label>
          );
        })}
        {!found.length && <p className="hint">Nothing has these words.</p>}
      </div>
      {found.length > MOST && <p className="hint">{found.length - MOST} more. Search to find them.</p>}
    </>
  );
}

/** Whether a copy goes with the job, and what happens to the document either way. */
function useCopying(cv: CvDocument | undefined, documents: CvDocument[], job: Pick<Job, 'is_applied'> | undefined): { isCopy: boolean; field: ReactNode } {
  const { cvEdits, changes } = useWorkspace();
  const [picked, setPicked] = useState<{ id: string; isCopy: boolean } | null>(null);
  if (!cv) return { isCopy: false, field: null };
  const why = onlyCopied(cv, changes.some((change) => change.cv?.id === cv.id), job);
  const isCopy = why !== null || (picked?.id === cv.id ? picked.isCopy : isBase(cv, documents));
  const waits = cvEdits.some(({ id }) => id === cv.id);
  return {
    isCopy,
    field: (
      <div className="attach-copy">
        <Switch label="Attach a copy" isOn={isCopy} disabled={why !== null} onChange={(isCopy) => setPicked({ id: cv.id, isCopy })} />
        <p className="hint">
          {why ? `${why}, so only a copy can go with this one.` : isCopy ? `"${cv.name}" stays as it is.` : `"${cv.name}" itself moves to the job's folder.`}
          {!isCopy && waits && ' Its card in Changes goes away, so this also approves what waits there.'}
        </p>
      </div>
    ),
  };
}

/** Whether it went out already, and on which day. Null while its kind can't have a day of its own. */
function useSentOn(job: Pick<Job, 'is_applied'> | undefined, slot: Slot | undefined, /** The day it was locked on, when it was. */ lockedOn: string | null = null) {
  const canBe = job !== undefined && slot !== undefined && canBeSentApart(job, slot);
  const [picked, setPicked] = useState<boolean | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const isSent = canBe && (lockedOn !== null || (picked ?? job.is_applied));
  const on = day ?? lockedOn ?? '';
  return {
    sentOn: isSent ? on : null,
    field: canBe && (
      <div className="attach-copy">
        <Switch label="I sent it already" isOn={isSent} disabled={lockedOn !== null} onChange={setPicked} />
        {isSent && (
          <label className="field">
            <span>Sent on</span>
            <input type="date" required max={dayOf(new Date())} value={on} onChange={(event) => setDay(event.target.value)} />
          </label>
        )}
        <p className="hint">{isSent ? 'It shows on that day in what happened, and its text is locked as they have it.' : 'It stays open to edit until you say that you sent it.'}</p>
      </div>
    ),
  };
}

const whereOf = ({ company, location, status }: OpenJob) => [company, location, STATUS[status]].filter(Boolean).join(' · ');

/** `before` saves what's still being typed in the document. */
export function AttachToJob({ cv, documents, before, onAttached, onClose }: { cv: CvDocument; documents: CvDocument[]; before?: () => Promise<unknown>; onAttached: (id: string) => void; onClose: () => void }) {
  const [jobs, setJobs] = useState<OpenJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const job = jobs?.find(({ id }) => id === chosen);
  const { isCopy, field } = useCopying(cv, documents, job);
  const { sentOn, field: sentField } = useSentOn(job, slotOf(cv), cv.frozenAt && !isCopy ? dayOf(cv.frozenAt) : null);
  const { name } = cv;
  useEffect(() => {
    loadOpenJobs().then(
      (read) => {
        const isLikely = ({ company }: OpenJob) => names(name, company);
        const likely = read.filter(isLikely);
        setJobs(likelyFirst(read, isLikely));
        if (likely.length === 1) setChosen(likely[0]!.id);
      },
      (failure: Error) => setError(failure.message),
    );
  }, [name]);
  return (
    <FormModal
      title={`Attach ${cv.name} to a job`}
      action="Attach"
      onClose={onClose}
      onSave={async () => {
        if (!job) throw new Error('Choose a job first.');
        await before?.();
        onAttached(await attachDocument(job, cv, isCopy, sentOn));
      }}
    >
      {error ? (
        <p className="error">{error}</p>
      ) : (
        <PickOne label="jobs" all={jobs} chosen={chosen} onChoose={setChosen} isFound={(job, search) => hasWords(`${job.title} ${whereOf(job)}`, search)} show={(job) => ({ name: job.title, more: whereOf(job) })} none="There's no job to attach it to." />
      )}
      {field}
      {sentField}
    </FormModal>
  );
}

type ForJob = { job: Pick<Job, 'id' | 'title' | 'company' | 'is_applied'>; documents: JobDocument[]; onAttached: () => Promise<unknown>; onClose: () => void; /** Both ways to do it, to switch between them. */ ways: ReactNode };

function PickDocument({ job, documents: its, onAttached, onClose, ways }: ForJob) {
  const [documents, setDocuments] = useState<CvDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const cv = documents?.find(({ id }) => id === chosen);
  const { isCopy, field } = useCopying(cv, documents ?? [], job);
  const { sentOn, field: sentField } = useSentOn(job, cv && slotOf(cv), cv?.frozenAt && !isCopy ? dayOf(cv.frozenAt) : null);
  const taken = takenIn(job, its);
  useEffect(() => void loadCvs().then(setDocuments, (failure: Error) => setError(failure.message)), []);
  const here = its.map(({ id }) => id);
  const free = documents && likelyFirst(documents.filter((one) => one.kind === 'cv' && one.status === 'active' && !here.includes(one.id) && !taken.includes(slotOf(one))), ({ name }) => names(name, job.company));
  return (
    <FormModal
      title={`Attach a document to ${job.title}`}
      action="Attach"
      onClose={onClose}
      onSave={async () => {
        if (!cv) throw new Error('Choose a document first.');
        await attachDocument(job, cv, isCopy, sentOn);
        await onAttached();
      }}
    >
      {ways}
      {taken.length > 0 && <p className="hint">Until it's sent, a job has one of each. To attach another {new Intl.ListFormat('en-US', { type: 'disjunction' }).format(taken.map((slot) => (slot === 'cv' ? 'CV' : slotName(slot).toLowerCase())))}, take off the one it has first.</p>}
      {error ? <p className="error">{error}</p> : <PickOne label="documents" all={free} chosen={chosen} onChoose={setChosen} isFound={(one, search) => matches(one, search, nounOf(one), '')} show={(one) => ({ name: one.name, more: [slotName(slotOf(one)), one.job && 'With another job', one.frozenAt && 'Sent'].filter(Boolean).join(' · ') })} none="The library has nothing else for it." />}
      {field}
      {sentField}
    </FormModal>
  );
}

const WRITTEN: Record<Written, string> = { dm: 'Direct message', email: 'Email', text: 'Cover letter as text' };

/** For what was written somewhere else, like a message that was typed on LinkedIn. */
function WriteDocument({ job, documents, onAttached, onClose, ways }: ForJob) {
  const taken = takenIn(job, documents);
  const [slot, setSlot] = useState<Written>('dm');
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const { sentOn, field } = useSentOn(job, slot);
  const usual = `${WRITTEN[slot]} - ${job.company}`.slice(0, 120);
  return (
    <FormModal
      title={`Attach a document to ${job.title}`}
      action="Attach"
      onClose={onClose}
      onSave={async () => {
        await attachWritten(job, { slot, name: name.trim() || usual, content }, sentOn);
        await onAttached();
      }}
    >
      {ways}
      <div className="two-fields">
        <label className="field">
          <span>What it is</span>
          <select value={slot} onChange={(event) => setSlot(event.target.value as Written)}>
            {(Object.keys(WRITTEN) as Written[]).map((one) => (
              <option key={one} value={one} disabled={taken.includes(one)}>
                {WRITTEN[one]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Name</span>
          <input value={name} maxLength={120} placeholder={usual} onChange={(event) => setName(event.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>What it says</span>
        <textarea rows={8} required maxLength={50000} placeholder="Write it, or paste what you sent" value={content} onChange={(event) => setContent(event.target.value)} />
      </label>
      {field}
    </FormModal>
  );
}

/** Attaches a document to this job: one of the library, or one that's written or pasted there. Nothing for a job that's over and was never sent. */
export function AttachButton({ job, documents, onAttached }: { job: Pick<Job, 'id' | 'title' | 'company' | 'status' | 'is_applied'>; documents: JobDocument[]; onAttached: () => Promise<unknown> }) {
  const [isOpen, setIsOpen] = useState(false);
  /** What's added after sending is most often a message that was written somewhere else. */
  const [isWritten, setIsWritten] = useState(job.is_applied);
  if (!canAttach(job)) return null;
  const Form = isWritten ? WriteDocument : PickDocument;
  const ways = (
    <div className="mode-switch job-ways" role="group" aria-label="Where it comes from">
      <button type="button" className={isWritten ? 'on' : ''} aria-pressed={isWritten} onClick={() => setIsWritten(true)}>
        Write or paste it
      </button>
      <button type="button" className={isWritten ? '' : 'on'} aria-pressed={!isWritten} onClick={() => setIsWritten(false)}>
        From Documents
      </button>
    </div>
  );
  return (
    <>
      <button type="button" className="with-icon" title="Attaches a CV, letter, email or message to this job" onClick={() => setIsOpen(true)}>
        <Icon of={faPlus} /> Attach a document
      </button>
      {isOpen && <Form job={job} documents={documents} onAttached={onAttached} onClose={() => setIsOpen(false)} ways={ways} />}
    </>
  );
}
