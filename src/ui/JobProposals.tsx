/** What Claude wants to change about a job, as a card of the Changes page. Approving it is the only step, and makes it final. */
import { claudeFor } from '../content/claude.ts';
import { ago } from '../content/time.ts';
import { approveJob, changesOf, declineJob, isStale, type Drafts, type JobProposal } from '../jobs/proposals.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { RefusalBox, useStep } from './CardSteps.tsx';
import { useConfirm } from './Confirm.tsx';
import { Person } from './Person.tsx';

const WHAT: Record<JobProposal['what'], string> = { add: 'Add this job', status: "Change the job's status", fit: 'How well the job fits' };
const SLOT: Record<Drafts['documents'][number]['slot'], string> = { cv: 'CV', letter: 'Cover letter', text: 'Letter as text' };

export function JobProposalCard({ proposal }: { proposal: JobProposal }) {
  const { lookAtJobs } = useWorkspace();
  const { nameOf } = useWho();
  const { busy, error, step } = useStep();
  const [dialog, confirm] = useConfirm();
  const { id, what, why, author, updatedAt } = proposal;
  const { title, company, url } = proposal.what === 'add' ? proposal.data : proposal.job;
  const stale = isStale(proposal);
  // Read again after a refusal too, which can mean that it changed.
  const run = (work: (proposal: JobProposal) => Promise<void>) => step(id, () => work(proposal).finally(lookAtJobs));
  const discard = async () => {
    const yes = await confirm({ title: 'Discard this?', body: <p>{what === 'add' ? `${title} at ${company} isn't added.` : `${title} at ${company} stays as it is.`}</p>, action: 'Discard' });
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
        {proposal.what === 'add' && proposal.data.description && (
          <details className="job-text">
            <summary>The post</summary>
            <p>{proposal.data.description}</p>
          </details>
        )}
        {proposal.what === 'status' && proposal.data.status === 'ready' && <Written drafts={proposal.drafts} />}
        {stale && <p className="board-callout warn">Someone moved this job after Claude proposed this, so it can only be discarded.</p>}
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

/** What Claude wrote for the job, to read before approving. */
function Written({ drafts: { documents, answers } }: { drafts: Drafts }) {
  return (
    <>
      {documents.length > 0 && (
        <div className="row">
          {documents.map(({ id, slot }) => (
            <a key={id} className="button small" href={`#/cvs/${id}`}>
              {SLOT[slot]}
            </a>
          ))}
        </div>
      )}
      {answers.length > 0 && (
        <details className="job-text">
          <summary>
            {answers.length} {answers.length === 1 ? 'answer' : 'answers'}
          </summary>
          {answers.map(({ question, answer, needs }) => (
            <div key={question}>
              <strong>{question}</strong>
              <p>{answer || 'No answer yet.'}</p>
              {needs && <small className="warning">Needs you: {needs}</small>}
            </div>
          ))}
        </details>
      )}
    </>
  );
}
