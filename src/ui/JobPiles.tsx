/**
 * The jobs in piles: new, applied, rejected, and the ones that didn't match, which are there to see
 * whether the filter is too strict. A plain start: reviewing drafts and following an application come later.
 */
import { useCallback, useEffect, useState } from 'react';
import { ago } from '../content/time.ts';
import { keepMiss, loadJobs, loadMisses, markApplied, rejectJob, takeBack } from '../jobs/api.ts';
import { outcomeOf, REACH, REASONS, sourceName, type Job, type Miss, type Outcome, type Reason } from '../jobs/stats.ts';
import { STATUS, withProposals, type ShownJob } from '../jobs/proposals.ts';
import { useNews } from '../news.ts';
import { usePeople } from '../people.ts';
import { useWorkspace } from '../workspace.tsx';
import { useConfirm } from './Confirm.tsx';
import { Modal } from './Modal.tsx';

const PILES = { New: 'open', Applied: 'applied', Rejected: 'rejected', "Didn't match": 'missed' } satisfies Record<string, Outcome>;
type Pile = keyof typeof PILES;
const PAGE = 100;

export function JobPiles() {
  const [confirmDialog, confirm] = useConfirm();
  const [saved, setJobs] = useState<Job[] | null>(null);
  const { jobProposals } = useWorkspace();
  const jobs = saved && withProposals(saved, jobProposals);
  const [pile, setPile] = useState<Pile>('New');
  const [text, setText] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [rejecting, setRejecting] = useState<Job | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(usePeople().map(({ userId, displayName }) => [userId, displayName]));

  const read = useCallback(() => loadJobs().then(setJobs, (failure: Error) => setError(failure.message)), []);
  useEffect(() => void read(), [read]);
  useNews('jobs', () => void read());

  const act = async (job: Job, work: () => Promise<void>) => {
    setBusy(job.id);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError((failure as Error).message);
    }
    await read();
    setBusy(null);
  };
  const applied = async (job: Job) => {
    const yes = await confirm({ title: 'Did you send this application?', body: <p>{job.title} at {job.company} goes to Applied under your name, from today. It can't go back to New.</p>, action: 'I sent it' });
    if (yes) await act(job, () => markApplied(job));
  };

  const wanted = text.trim().toLowerCase();
  const isWanted = ({ title, company, location }: Pick<Job, 'title' | 'company' | 'location'>) => `${title} ${company} ${location}`.toLowerCase().includes(wanted);
  const list = (jobs ?? []).filter((job) => outcomeOf(job) === PILES[pile] && isWanted(job)).sort((a, b) => (pile === 'New' ? b.found_at.localeCompare(a.found_at) : b.status_at.localeCompare(a.status_at)));

  return (
    <section className="panel">
      {confirmDialog}
      <div className="media-bar">
        <div className="media-filter" role="group" aria-label="Which jobs to show">
          {(Object.keys(PILES) as Pile[]).map((name) => (
            <button key={name} type="button" className={pile === name ? 'on' : ''} aria-pressed={pile === name} onClick={() => (setPile(name), setShown(PAGE))}>
              {name}
              {name !== "Didn't match" && jobs && ` (${jobs.filter((job) => outcomeOf(job) === PILES[name] && isWanted(job)).length})`}
            </button>
          ))}
        </div>
        <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search jobs" aria-label="Search jobs" />
      </div>
      {error && <p className="error">{error}</p>}
      {pile === "Didn't match" ? (
        <Misses isWanted={isWanted} />
      ) : !jobs ? (
        !error && <p className="empty">Loading…</p>
      ) : (
        <>
          {list.length === 0 && <p className="empty">No job here.</p>}
          <ul className="plain-list">
            {list.slice(0, shown).map((job) => (
              <li key={job.id}>
                <span className="studio">
                  <Title {...job} />
                  <small className="hint">
                    {[job.location, job.pay, REACH[job.reach ?? '']].filter(Boolean).join(' · ')}
                    {job.reach_why && `: ${job.reach_why}`}
                  </small>
                  {job.blockers.length > 0 && <small className="warning">{job.blockers.join(' · ')}</small>}
                  <small className="hint">
                    {`Found ${ago(job.found_at)} on ${job.finds.map(({ via }) => sourceName(via)).join(', ')}`}
                    {job.is_applied && ` · Sent ${ago(job.applied_at!)}${by(names, job.applied_by)} · ${STATUS[job.status] ?? job.status}`}
                    {job.status === 'skipped' && ` · Rejected ${ago(job.status_at)}${by(names, job.rejected_by)}: ${job.status_note}`}
                    {job.status === 'ready' && ` · ${STATUS.ready}`}
                  </small>
                  {(pile === 'New' || pile === 'Applied') && <People {...job} />}
                  {job.waiting && (
                    <small className="warning">
                      {job.status === 'ready' && job.waiting === 'status' ? 'Claude says its drafts are ready.' : { add: 'Claude wants to add this job.', status: 'Claude wants to move it here.', fit: 'Claude looked at how well it fits.' }[job.waiting]} It's not final until you approve it in <a href="#/changes">Changes</a>.
                    </small>
                  )}
                </span>
                <span className="row">
                  {pile === 'New' && !isUndecided(job) && (
                    <>
                      <button type="button" disabled={busy === job.id} aria-label={`I applied to ${job.title} at ${job.company}`} onClick={() => void applied(job)}>
                        I applied
                      </button>
                      <button type="button" className="danger" disabled={busy === job.id} aria-label={`Reject ${job.title} at ${job.company}`} onClick={() => setRejecting(job)}>
                        Reject
                      </button>
                    </>
                  )}
                  {pile === 'Rejected' && !isUndecided(job) && (
                    <button type="button" disabled={busy === job.id} aria-label={`Put ${job.title} at ${job.company} back`} onClick={() => void act(job, () => takeBack(job))}>
                      Put back
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {list.length > shown && (
            <button type="button" onClick={() => setShown(shown + PAGE)}>
              Show more
            </button>
          )}
        </>
      )}
      {rejecting && <Reject job={rejecting} onClose={() => setRejecting(null)} onReject={(why) => (setRejecting(null), void act(rejecting, () => rejectJob(rejecting, why)))} />}
    </section>
  );
}

/** Whether Claude moved it here and nobody said yes yet, so there's only that to decide. */
const isUndecided = ({ waiting }: ShownJob) => waiting === 'add' || waiting === 'status';
const by = (names: Map<string, string>, user: string | null) => (user && names.get(user) ? ` by ${names.get(user)}` : '');

function Title({ title, company, url }: Pick<Job, 'title' | 'company' | 'url'>) {
  return (
    <>
      <strong>
        {url ? (
          <a href={url} target="_blank" rel="noreferrer">
            {title}
          </a>
        ) : (
          title
        )}
      </strong>{' '}
      at {company}
    </>
  );
}

/** LinkedIn's own search, which opens signed in as whoever clicks. */
const recruitersAt = (company: string) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${company} recruiter`)}`;

/** Who to write to about a job. */
function People({ people, company }: Pick<Job, 'people' | 'company'>) {
  return (
    <small className="hint">
      {people.map(({ name, role, url }) => (
        <span key={url}>
          Posted by{' '}
          <a href={url} target="_blank" rel="noreferrer">
            {name}
          </a>
          {role && `, ${role}`} ·{' '}
        </span>
      ))}
      <a href={recruitersAt(company)} target="_blank" rel="noreferrer" aria-label={`Find recruiters at ${company}`}>
        Find recruiters there ↗
      </a>
    </small>
  );
}

const WHYS = ['Not what I want to do', 'Asks for too much experience', 'The place or the visa', 'The pay', 'The company'];

function Reject({ job, onClose, onReject }: { job: Job; onClose: () => void; onReject: (why: string) => void }) {
  const [why, setWhy] = useState('');
  return (
    <Modal title={`Reject ${job.title} at ${job.company}?`} onClose={onClose}>
      <form onSubmit={(event) => (event.preventDefault(), onReject(why.trim()))}>
        <p className="hint">It goes to Rejected, and can come back from there. Pick why, or write it.</p>
        <div className="media-filter">
          {WHYS.map((one) => (
            <button key={one} type="button" onClick={() => onReject(one)}>
              {one}
            </button>
          ))}
        </div>
        <label className="field">
          <span>Another reason</span>
          <input autoFocus maxLength={300} value={why} onChange={(event) => setWhy(event.target.value)} />
        </label>
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="danger" disabled={!why.trim()}>
            Reject
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Misses({ isWanted }: { isWanted: (miss: Miss) => boolean }) {
  const [count, setCount] = useState(PAGE);
  const [read, setRead] = useState<Awaited<ReturnType<typeof loadMisses>> | null>(null);
  const [reason, setReason] = useState<Reason | null>(null);
  const [error, setError] = useState<string | null>(null);
  const look = useCallback(() => loadMisses(count).then(setRead, (failure: Error) => setError(failure.message)), [count]);
  useEffect(() => void look(), [look]);
  const keep = async (miss: Miss) => {
    setError(null);
    try {
      await keepMiss(miss);
      await look();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  const list = (read?.misses ?? []).filter((miss) => (!reason || miss.reason === reason) && isWanted(miss));
  return (
    <>
      <p className="hint">What the filter left out, newest first. If good jobs end up here, change the words in Filter.</p>
      <div className="media-filter" role="group" aria-label="Why they didn't match">
        {[null, ...(Object.keys(REASONS) as Reason[])].map((one) => (
          <button key={one ?? 'all'} type="button" className={reason === one ? 'on' : ''} aria-pressed={reason === one} onClick={() => setReason(one)}>
            {one ? REASONS[one] : 'All'}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {!read ? !error && <p className="empty">Loading…</p> : list.length === 0 && <p className="empty">{read.hasMore ? 'None among the ones shown so far.' : 'No job here.'}</p>}
      <ul className="plain-list">
        {list.map((miss) => (
          <li key={miss.id}>
            <span className="studio">
              <Title {...miss} />
              <small className="hint">{[miss.location, `${REASONS[miss.reason]}${miss.why && `: ${miss.why}`}`].filter(Boolean).join(' · ')}</small>
              <small className="hint">{`Found ${ago(miss.found_at)} on ${sourceName(miss.via)}`}</small>
            </span>
            <button type="button" aria-label={`Keep ${miss.title} at ${miss.company}`} onClick={() => void keep(miss)}>
              Keep it
            </button>
          </li>
        ))}
      </ul>
      {read?.hasMore && (
        <button type="button" onClick={() => setCount(count + PAGE)}>
          Show more
        </button>
      )}
    </>
  );
}
