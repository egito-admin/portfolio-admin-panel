/** What Claude wants to change about a job, as a card of the Changes page. Approving it is the only step, and makes it final. */
import { useState } from 'react';
import { claudeFor } from '../content/claude.ts';
import { ago } from '../content/time.ts';
import { approveJob, changesOf, declineJob, draftsGone, isStale, type JobProposal } from '../jobs/proposals.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { RefusalBox, useStep } from './CardSteps.tsx';
import { useConfirm } from './Confirm.tsx';
import { JobDrafts, useWriting } from './JobDrafts.tsx';
import { Person } from './Person.tsx';

const WHAT: Record<JobProposal['what'], string> = { add: 'Add this job', status: "Change the job's status", fit: 'How well the job fits' };

const listed = (names: string[]) => new Intl.ListFormat('en-US').format(names);

export function JobProposalCard({ proposal }: { proposal: JobProposal }) {
  const { lookAtJobs } = useWorkspace();
  const { nameOf } = useWho();
  const { busy, error, step } = useStep();
  const [dialog, confirm] = useConfirm();
  const writing = useWriting();
  const { id, what, why, author, updatedAt } = proposal;
  const { title, company, url } = proposal.what === 'add' ? proposal.data : proposal.job;
  const stale = isStale(proposal);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const drafts = draftsGone(proposal, kept);
  const onKeep = (id: string, keep: boolean) =>
    setKept((before) => {
      const next = new Set(before);
      if (keep) next.add(id);
      else next.delete(id);
      return next;
    });
  // Read again after a refusal too, which can mean that it changed.
  const run = (work: (proposal: JobProposal) => Promise<void>) => step(id, () => work(proposal).finally(lookAtJobs));
  const approve = async () => {
    const isLosing = writing[0].size > 0;
    if (!isLosing || (await confirm({ title: 'Approve without what you wrote?', body: <p>You wrote an answer that isn't saved. Save it first to keep it.</p>, action: 'Approve without it' }))) await run(approveJob);
  };
  const discard = async () => {
    const yes = await confirm(
      drafts
        ? {
            title: 'Discard this application?',
            body: (
              <>
                {drafts.gone.length > 0 && <p>This throws away {listed(drafts.gone)}. A CV or letter goes to the library's trash, and answers are deleted for good.</p>}
                {drafts.stays.length > 0 && <p>You keep {listed(drafts.stays)} in the library, no longer tied to this job.</p>}
                <p>
                  {title} at {company} stays in the list, without drafts.
                </p>
              </>
            ),
            action: 'Discard',
          }
        : { title: 'Discard this?', body: <p>{what === 'add' ? `${title} at ${company} isn't added.` : `${title} at ${company} stays as it is.`}</p>, action: 'Discard' },
    );
    if (yes) await run((one) => declineJob(one, [...kept]));
  };
  return (
    <article className="board-card review">
      {dialog}
      <div className="board-card-body">
        <div className="board-card-top">
          <span className="board-label edit">Job</span>
          <small>{WHAT[what]}</small>
        </div>
        <h3 className="board-title">
          {url ? (
            <a href={url} target="_blank" rel="noreferrer">
              {title}
            </a>
          ) : (
            title
          )}{' '}
          at {company}
        </h3>
        {why && <p className="board-why">{why}</p>}
        <dl className="job-changes">
          {changesOf(proposal).map(({ label, before, after }) => (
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
        {proposal.what === 'add' && proposal.data.description && (
          <details className="job-text">
            <summary>The post</summary>
            <p>{proposal.data.description}</p>
          </details>
        )}
        {proposal.what === 'status' && proposal.data.status === 'ready' && <JobDrafts job={proposal.job} drafts={proposal.drafts} writing={writing} onSaved={lookAtJobs} keeping={drafts ? { kept, onKeep } : undefined} />}
        {stale && <p className="board-callout warn">Someone moved this job after Claude proposed this, so it can only be discarded.</p>}
        <footer className="board-card-foot">
          <Person user={claudeFor(author)} note={`Proposed by ${nameOf(claudeFor(author))}`} />
          <span title={new Date(updatedAt).toLocaleString()}>{ago(updatedAt)}</span>
        </footer>
        <RefusalBox error={error} />
        <div className="board-actions">
          <button type="button" className="primary small" disabled={busy !== null || stale} onClick={() => void approve()}>
            {busy ? 'Saving…' : 'Approve'}
          </button>
          <button type="button" className="ghost small danger board-discard" disabled={busy !== null} onClick={() => void discard()}>
            Discard
          </button>
        </div>
      </div>
    </article>
  );
}
