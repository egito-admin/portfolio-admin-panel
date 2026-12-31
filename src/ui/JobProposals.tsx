/** What Claude wants to change about a job, as a card of the Changes page. Approving it is the only step, and makes it final. Its drafts have a card of their own (ApplicationCard.tsx). */
import { claudeFor } from '../content/claude.ts';
import { ago } from '../content/time.ts';
import { approveJob, changesOf, declineJob, isStale, type JobProposal } from '../jobs/proposals.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { RefusalBox, useStep } from './CardSteps.tsx';
import { useConfirm } from './Confirm.tsx';
import { TextDiff } from './DiffView.tsx';
import { Person } from './Person.tsx';

const WHAT: Record<JobProposal['what'], string> = { edit: 'Change what the job says', status: "Change the job's status", fit: 'How well the job fits', message: 'What to write to them' };

export function JobProposalCard({ proposal }: { proposal: JobProposal }) {
  const { lookAtJobs } = useWorkspace();
  const { nameOf } = useWho();
  const { busy, error, step } = useStep();
  const [dialog, confirm] = useConfirm();
  const { id, what, why, author, updatedAt } = proposal;
  const { title, company, url } = proposal.job;
  const stale = isStale(proposal);
  // Read again after a refusal too, which can mean that it changed.
  const run = (work: (proposal: JobProposal) => Promise<void>) => step(id, () => work(proposal).finally(lookAtJobs));
  const discard = async () => {
    const yes = await confirm({ title: 'Discard this?', body: <p>{title} at {company} stays as it is.</p>, action: 'Discard' });
    if (yes) await run(declineJob);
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
        {proposal.what === 'edit' && proposal.data.description && (
          <details className="job-text">
            <summary>What changes in the post</summary>
            <TextDiff before={String(proposal.data.description.from ?? '')} after={String(proposal.data.description.to ?? '')} isNew={false} />
          </details>
        )}
        {stale && <p className="board-callout warn">Someone {what === 'status' ? 'moved' : 'changed'} this job after Claude proposed this, so it can only be discarded.</p>}
        <footer className="board-card-foot">
          <Person user={claudeFor(author)} note={`Proposed by ${nameOf(claudeFor(author))}`} />
          <span title={new Date(updatedAt).toLocaleString()}>{ago(updatedAt)}</span>
        </footer>
        <RefusalBox error={error} />
        <div className="board-actions">
          <button type="button" className="primary small" disabled={busy !== null || stale} onClick={() => void run(approveJob)}>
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
