/**
 * An application on the Changes page: what Claude said, what it changed in the CV, the letter and each answer, and
 * writing back to it. Its window on the Jobs page is made of the same parts, on the same data (jobs/application.ts).
 */
import { useState, type ReactNode } from 'react';
import { keep } from '../claude.ts';
import { claudeFor } from '../content/claude.ts';
import { ago } from '../content/time.ts';
import { isAtWork, lastAsk, stateOf, undecidedIn, type Application } from '../jobs/application.ts';
import { listed } from '../jobs/draft.ts';
import { approveJob, changesOf, declineJob, draftsGone, isStale } from '../jobs/proposals.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { RefusalBox, useStep } from './CardSteps.tsx';
import { useNow } from './ClaudeBar.tsx';
import { useConfirm } from './Confirm.tsx';
import { JobAsk } from './JobAsk.tsx';
import { JobDrafts, useWriting } from './JobDrafts.tsx';
import { Modal } from './Modal.tsx';
import { Person } from './Person.tsx';

export function ApplicationCard({ application }: { application: Application }) {
  const { lookAtJobs } = useWorkspace();
  const { nameOf } = useWho();
  const { busy, error, step } = useStep();
  const [dialog, confirm] = useConfirm();
  const now = useNow();
  const writing = useWriting();
  const [isWide, setIsWide] = useState(false);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const { job, drafts, requests, ready } = application;
  const drafted = lastAsk(requests, null);
  // Once it was approved, only what came after it is news.
  const ask = drafted?.settledAt && requests.some(({ settledAt }) => settledAt === null) ? null : drafted;
  const state = stateOf(application, now);
  const stale = ready !== null && isStale(ready);
  const isWorking = isAtWork(requests, now);
  const undecided = undecidedIn(application);
  const [last] = requests;
  const onKeep = (id: string, keeps: boolean) =>
    setKept((before) => {
      const next = new Set(before);
      if (keeps) next.add(id);
      else next.delete(id);
      return next;
    });
  // Read again after a refusal too, which can mean that it changed.
  const run = (work: () => Promise<void>) => step(job.id, () => work().finally(lookAtJobs));
  /** What's being written isn't part of it until it's saved. */
  const mayLose = async (title: string, action: string) => writing[0].size === 0 || (await confirm({ title, body: <p>You wrote an answer that isn't saved. Save it first to keep it.</p>, action }));
  const approve = async () => {
    if (await mayLose('Approve without what you wrote?', 'Approve without it')) await run(() => approveJob(ready!));
  };
  const keepAll = async () => {
    if (await mayLose('Keep it without what you wrote?', 'Keep it without that')) await run(() => keep(undecided));
  };
  const discard = async () => {
    const { gone, stays } = draftsGone(drafts, kept);
    const yes = await confirm(
      stale
        ? { title: 'Discard this?', body: <p>{job.title} at {job.company} stays as it is.</p>, action: 'Discard' }
        : {
            title: 'Discard this application?',
            body: (
              <>
                {gone.length > 0 && <p>This throws away {listed(gone)}. A CV or letter goes to the library's trash, and answers are deleted for good.</p>}
                {stays.length > 0 && <p>You keep {listed(stays)} in the library, no longer tied to this job.</p>}
                <p>
                  {job.title} at {job.company} stays in the list, without drafts.
                </p>
              </>
            ),
            action: 'Discard',
          },
    );
    if (yes) await run(() => declineJob(ready!, [...kept]));
  };
  const all: ReactNode = (
    <>
      {ask && <JobAsk request={ask} now={now} onDone={lookAtJobs} />}
      <JobDrafts job={job} work={application} writing={writing} onChanged={lookAtJobs} isCard keeping={ready && !stale ? { kept, onKeep } : undefined} />
    </>
  );
  const actions: ReactNode = (
    <>
      {ready ? (
        <>
          <button type="button" className="primary small" disabled={busy !== null || stale} onClick={() => void approve()}>
            {busy ? 'Saving…' : 'Approve'}
          </button>
          <button type="button" className="ghost small danger board-discard" disabled={busy !== null} onClick={() => void discard()}>
            Discard
          </button>
        </>
      ) : (
        undecided.length > 0 && (
          <button type="button" className="primary small" disabled={busy !== null || isWorking} title={isWorking ? 'Claude is still working on it' : 'What Claude changed stays, and this card goes away. It can still be reverted from its history'} onClick={() => void keepAll()}>
            {busy ? 'Saving…' : 'Keep the changes'}
          </button>
        )
      )}
    </>
  );
  return (
    <article className="board-card review application-card">
      {dialog}
      <div className="board-card-body">
        <div className="board-card-top">
          <span className="board-label edit">Application</span>
          <span className={`badge ${state.look}`}>{state.label}</span>
        </div>
        <h3 className="board-title">
          {job.url ? (
            <a href={job.url} target="_blank" rel="noreferrer">
              {job.title}
            </a>
          ) : (
            job.title
          )}{' '}
          at {job.company}
        </h3>
        {ready && (
          <>
            {ready.why && <p className="board-why">{ready.why}</p>}
            <dl className="job-changes">
              {changesOf(ready).map(({ label, before, after }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {before && (
                      <>
                        <del>{before}</del> →{' '}
                      </>
                    )}
                    <ins>{after}</ins>
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}
        {!isWide && all}
        {stale && <p className="board-callout warn">Someone moved this job after Claude proposed this, so it can only be discarded.</p>}
        {last && (
          <footer className="board-card-foot">
            <Person user={claudeFor(last.askedBy)} note={`Worked on by ${nameOf(claudeFor(last.askedBy))}`} />
            <span title={new Date(last.heardAt ?? last.askedAt).toLocaleString()}>{ago(last.heardAt ?? last.askedAt)}</span>
          </footer>
        )}
        <RefusalBox error={error} />
        <div className="board-actions">
          {actions}
          <button type="button" className="small" onClick={() => setIsWide(true)}>
            Wide view
          </button>
        </div>
      </div>
      {isWide && (
        <Modal title={`${job.title} at ${job.company}`} wide onClose={() => setIsWide(false)}>
          <div className="application-wide">{all}</div>
          <RefusalBox error={error} />
          <div className="row modal-actions">
            {actions}
            <button type="button" onClick={() => setIsWide(false)}>
              Back to the board
            </button>
          </div>
        </Modal>
      )}
    </article>
  );
}
