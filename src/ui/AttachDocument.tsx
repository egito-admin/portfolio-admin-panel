/** Attaching a document of the library to a job: from the job, where the document is picked, or from the document, where the job is. */
import { useEffect, useState, type ReactNode } from 'react';
import { loadCvs, type CvDocument } from '../cv/api.ts';
import { hasWords, matches, nounOf } from '../cv/library.ts';
import { attachDocument, canAttach, isBase, likelyFirst, loadOpenJobs, names, onlyCopied, slotOf, type OpenJob } from '../jobs/attach.ts';
import { slotName, STATUS, type Drafts } from '../jobs/proposals.ts';
import type { Job } from '../jobs/stats.ts';
import { useWorkspace } from '../workspace.tsx';
import { FormModal } from './CvDetails.tsx';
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
function useCopying(cv: CvDocument | undefined, documents: CvDocument[]): { isCopy: boolean; field: ReactNode } {
  const { cvEdits, changes } = useWorkspace();
  const [picked, setPicked] = useState<{ id: string; isCopy: boolean } | null>(null);
  if (!cv) return { isCopy: false, field: null };
  const why = onlyCopied(cv, changes.some((change) => change.cv?.id === cv.id));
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

const whereOf = ({ company, location, status }: OpenJob) => [company, location, STATUS[status]].filter(Boolean).join(' · ');

/** `before` saves what's still being typed in the document. */
export function AttachToJob({ cv, documents, before, onAttached, onClose }: { cv: CvDocument; documents: CvDocument[]; before?: () => Promise<unknown>; onAttached: (id: string) => void; onClose: () => void }) {
  const [jobs, setJobs] = useState<OpenJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const { isCopy, field } = useCopying(cv, documents);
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
        const job = jobs?.find(({ id }) => id === chosen);
        if (!job) throw new Error('Choose a job first.');
        await before?.();
        onAttached(await attachDocument(job, cv, isCopy));
      }}
    >
      {error ? (
        <p className="error">{error}</p>
      ) : (
        <PickOne label="jobs" all={jobs} chosen={chosen} onChoose={setChosen} isFound={(job, search) => hasWords(`${job.title} ${whereOf(job)}`, search)} show={(job) => ({ name: job.title, more: whereOf(job) })} none="There's no job waiting to be applied to." />
      )}
      {field}
    </FormModal>
  );
}

function PickDocument({ job, drafts, onAttached, onClose }: { job: Pick<Job, 'id' | 'title' | 'company'>; drafts: Drafts; onAttached: () => Promise<unknown>; onClose: () => void }) {
  const [documents, setDocuments] = useState<CvDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const cv = documents?.find(({ id }) => id === chosen);
  const { isCopy, field } = useCopying(cv, documents ?? []);
  const taken = drafts.documents.map(({ slot }) => slot);
  useEffect(() => void loadCvs().then(setDocuments, (failure: Error) => setError(failure.message)), []);
  const free = documents && likelyFirst(documents.filter((one) => one.kind === 'cv' && one.status === 'active' && !taken.includes(slotOf(one))), ({ name }) => names(name, job.company));
  return (
    <FormModal
      title={`Attach a document to ${job.title}`}
      action="Attach"
      onClose={onClose}
      onSave={async () => {
        if (!cv) throw new Error('Choose a document first.');
        await attachDocument(job, cv, isCopy);
        await onAttached();
      }}
    >
      {taken.length > 0 && <p className="hint">A job has one of each. To attach another {new Intl.ListFormat('en-US', { type: 'disjunction' }).format(taken.map((slot) => (slot === 'cv' ? 'CV' : slotName(slot).toLowerCase())))}, take off the one it has first.</p>}
      {error ? <p className="error">{error}</p> : <PickOne label="documents" all={free} chosen={chosen} onChoose={setChosen} isFound={(one, search) => matches(one, search, nounOf(one), '')} show={(one) => ({ name: one.name, more: [slotName(slotOf(one)), one.job && 'With another job', one.frozenAt && 'Sent'].filter(Boolean).join(' · ') })} none="The library has nothing else for it." />}
      {field}
    </FormModal>
  );
}

/** Opens the library's documents, to pick one for this job. Nothing for a job that was sent or is over. */
export function AttachButton({ job, drafts, onAttached }: { job: Pick<Job, 'id' | 'title' | 'company' | 'status' | 'is_applied'>; drafts: Drafts; onAttached: () => Promise<unknown> }) {
  const [isOpen, setIsOpen] = useState(false);
  if (!canAttach(job)) return null;
  return (
    <>
      <button type="button" className="small" title="Attaches a CV, letter or email of the library to this job" onClick={() => setIsOpen(true)}>
        + Attach a document
      </button>
      {isOpen && <PickDocument job={job} drafts={drafts} onAttached={onAttached} onClose={() => setIsOpen(false)} />}
    </>
  );
}
