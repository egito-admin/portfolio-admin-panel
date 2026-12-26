/** One job in a window: whether it can be taken, where it was found, who posted it and its post. */
import { useEffect, useState, type ReactNode } from 'react';
import { ago, madeOn } from '../content/time.ts';
import { loadPost } from '../jobs/api.ts';
import { editedLater } from '../jobs/filters.ts';
import { timesAt } from '../jobs/places.ts';
import { STATUS, type ShownJob } from '../jobs/proposals.ts';
import { REACH, sourceName } from '../jobs/stats.ts';
import { Modal } from './Modal.tsx';
import { LocalTimes } from './Place.tsx';

/** LinkedIn's own search, which opens signed in as whoever clicks. */
export const recruitersAt = (company: string) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${company} recruiter`)}`;
/** Whether Claude moved it here and nobody said yes yet, so there's only that to decide. */
export const isUndecided = ({ waiting }: ShownJob) => waiting === 'add' || waiting === 'status';

const Out = ({ to, children }: { to: string; children: ReactNode }) => (
  <a href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
);

/** `children` are what can be done with it. */
export function JobDetails({ job, nameOf, onClose, children }: { job: ShownJob; nameOf: (user: string | null) => string | undefined; onClose: () => void; children: ReactNode }) {
  const [post, setPost] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One that Claude wants to add isn't saved yet.
  const isSaved = job.waiting !== 'add';
  useEffect(() => {
    if (!isSaved) return;
    let isHere = true;
    loadPost(job.id).then(
      (text) => isHere && setPost(text),
      (failure: Error) => isHere && setError(failure.message),
    );
    return () => {
      isHere = false;
    };
  }, [job.id, isSaved]);
  const by = (user: string | null) => (nameOf(user) ? ` by ${nameOf(user)}` : '');
  const edited = editedLater(job);
  const facts: [string, ReactNode][] = [
    ['Can I take it', REACH[job.reach ?? ''] && `${REACH[job.reach!]}${job.reach_why && `. ${job.reach_why}`}`],
    ['Watch out for', job.blockers.length > 0 && <span className="warning">{job.blockers.join(' · ')}</span>],
    ['Posted', job.posted_at ? `${madeOn(job.posted_at)}, ${ago(job.posted_at)}` : 'Not said'],
    ['Last edited', edited && `${madeOn(edited)}, ${ago(edited)}`],
    ['Local time', timesAt(job.location).length > 0 && <LocalTimes location={job.location} />],
    ['Pay', job.pay],
    ['Category', job.category],
    ['Status', job.is_applied && `${STATUS[job.status] ?? job.status}, sent ${ago(job.applied_at!)}${by(job.applied_by)}`],
    ['Rejected', job.status === 'skipped' && `${ago(job.status_at)}${by(job.rejected_by)}${job.status_note && `: ${job.status_note}`}`],
    [
      'Found on',
      job.finds.map(({ via, url, at }) => (
        <span key={`${via} ${url}`}>
          {url ? <Out to={url}>{sourceName(via)}</Out> : sourceName(via)} on {madeOn(at)}, {ago(at)}
        </span>
      )),
    ],
    [
      'Who to write to',
      <>
        {job.people.map(({ name, role, url }) => (
          <span key={url}>
            <Out to={url}>{name}</Out> posted it{role && `, ${role}`}
          </span>
        ))}
        <span>
          <Out to={recruitersAt(job.company)}>Find recruiters there ↗</Out>
        </span>
      </>,
    ],
  ];
  return (
    <Modal title={job.title} onClose={onClose}>
      <div className="job-details">
        <p className="hint">{[job.company, job.location].filter(Boolean).join(' · ')}</p>
        {job.waiting && (
          <p className="warning">
            {job.status === 'ready' && job.waiting === 'status' ? 'Claude says its drafts are ready.' : { add: 'Claude wants to add this job.', status: 'Claude wants to move it here.', fit: 'Claude looked at how well it fits.' }[job.waiting]} It's not final until you approve it in Changes.
          </p>
        )}
        <dl>
          {facts.map(
            ([label, value]) =>
              value && (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
        {isSaved && (
          <>
            <h3>The post</h3>
            {error ? <p className="error">{error}</p> : post === null ? <p className="hint">Loading…</p> : post ? <div className="job-post" tabIndex={0}>{post}</div> : <p className="hint">Its text wasn't read. The link has it.</p>}
          </>
        )}
      </div>
      <div className="row modal-actions">
        <button type="button" onClick={onClose}>
          Close
        </button>
        {children}
        {job.waiting && (
          <a className="button" href="#/changes">
            See it in Changes
          </a>
        )}
        {job.url && (
          <a className="button" href={job.url} target="_blank" rel="noreferrer">
            Go to the post ↗
          </a>
        )}
      </div>
    </Modal>
  );
}
