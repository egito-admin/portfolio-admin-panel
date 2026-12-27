/** One job in a window: whether it can be taken, what's drafted for it, where it was found, who posted it and its post. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ago, madeOn } from '../content/time.ts';
import { loadPost } from '../jobs/api.ts';
import { loadAsk } from '../jobs/draft.ts';
import { editedLater } from '../jobs/filters.ts';
import { timesAt } from '../jobs/places.ts';
import { loadDrafts, STATUS, type Drafts, type ShownJob } from '../jobs/proposals.ts';
import { PLACES, REACH, sourceName } from '../jobs/stats.ts';
import { isAnswered, standingOf, type ClaudeRequest } from '../content/claude.ts';
import { useNews } from '../news.ts';
import { Answer } from './ClaudeAnswer.tsx';
import { useConfirm } from './Confirm.tsx';
import { JobDrafts, useWriting } from './JobDrafts.tsx';
import { Modal } from './Modal.tsx';
import { Obstacles } from './Obstacles.tsx';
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
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [draftsError, setDraftsError] = useState<string | null>(null);
  const writing = useWriting();
  const [dialog, confirm] = useConfirm();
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
  const readDrafts = useCallback(async () => setDrafts((await loadDrafts([job.id])).get(job.id)!), [job.id]);
  useEffect(() => {
    if (isSaved) readDrafts().catch((failure: Error) => setDraftsError(failure.message));
  }, [isSaved, readDrafts]);
  const [ask, setAsk] = useState<ClaudeRequest | null>(null);
  // Claude's saves say so one by one, so its drafts show up here while it works.
  const readAsk = useCallback(() => loadAsk(job.id).then(setAsk, (failure: Error) => setDraftsError(failure.message)), [job.id]);
  useEffect(() => {
    if (isSaved) void readAsk();
  }, [isSaved, readAsk]);
  useNews('claude', () => isSaved && void Promise.all([readAsk(), readDrafts()]).catch(() => {}));
  const standing = ask && standingOf(ask, Date.now());
  const close = async () => {
    const isLosing = writing[0].size > 0;
    if (!isLosing || (await confirm({ title: 'Close without what you wrote?', body: <p>You wrote an answer that isn't saved. Save it first to keep it.</p>, action: 'Close without it' }))) onClose();
  };
  const by = (user: string | null) => (nameOf(user) ? ` by ${nameOf(user)}` : '');
  const edited = editedLater(job);
  const facts: [string, ReactNode][] = [
    ['Fit', job.fit !== null && `${'★'.repeat(job.fit)} ${job.fit} of 5${job.fit_notes && `. ${job.fit_notes}`}`],
    ['Eligibility', REACH[job.reach ?? ''] && `${REACH[job.reach!]}${job.reach_why && `. ${job.reach_why}`}`],
    ['Where', PLACES[String(job.is_remote)]],
    ['Obstacles', job.blockers.length > 0 && <Obstacles all={job.blockers} />],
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
    <Modal title={job.title} onClose={() => void close()}>
      {dialog}
      <div className="job-details">
        <p className="hint">{[job.company, job.location].filter(Boolean).join(' · ')}</p>
        {job.waiting && (
          <p className="warning">
            {job.status === 'ready' && job.waiting === 'status' ? 'Claude says its drafts are ready.' : { add: 'Claude wants to add this job.', status: 'Claude wants to move it here.', fit: 'Claude looked at how well it fits.' }[job.waiting]} It's not final until you approve it in Changes.
          </p>
        )}
        {ask && standing && (standing === 'quiet' || (standing !== 'working' && isAnswered(ask))) && <Answer request={ask} standing={standing} isNamed={false} />}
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
        {draftsError && <p className="error">{draftsError}</p>}
        {drafts && drafts.documents.length + drafts.answers.length > 0 && (
          <>
            <h3>The application</h3>
            <JobDrafts job={job} drafts={drafts} writing={writing} onSaved={readDrafts} isSent={job.is_applied} />
          </>
        )}
        {isSaved && (
          <>
            <h3>The post</h3>
            {error ? <p className="error">{error}</p> : post === null ? <p className="hint">Loading…</p> : post ? <div className="job-post" tabIndex={0}>{post}</div> : <p className="hint">Its text wasn't read. The link has it.</p>}
          </>
        )}
      </div>
      <div className="row modal-actions">
        <button type="button" onClick={() => void close()}>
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
