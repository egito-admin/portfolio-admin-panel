/** The stars Claude gave to several jobs, on one card of the Changes page, to approve all at once. And the way to ask for them. */
import { useState } from 'react';
import { useConnection } from '../claude.ts';
import { claudeFor, RATE_TEXT, textLink } from '../content/claude.ts';
import { ago } from '../content/time.ts';
import { FITS } from '../jobs/filters.ts';
import { changesOf, decideJobs, type Rating } from '../jobs/proposals.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { RefusalBox, useStep } from './CardSteps.tsx';
import { APP_LABEL, useAppHere } from './ClaudeSend.tsx';
import { useConfirm } from './Confirm.tsx';
import { Person } from './Person.tsx';

export function JobRatingsCard({ ratings }: { ratings: Rating[] }) {
  const { lookAtJobs } = useWorkspace();
  const { nameOf } = useWho();
  const { busy, error, step } = useStep();
  const [dialog, confirm] = useConfirm();
  // Read again after a refusal too, which can mean that one changed.
  const decide = (some: Rating[], isApproved: boolean) => step('ratings', () => decideJobs(some, isApproved).finally(lookAtJobs));
  const discardAll = async () => {
    const yes = await confirm({ title: `Discard all ${ratings.length} ratings?`, body: <p>These jobs stay without stars, and Claude doesn't rate them again by itself.</p>, action: 'Discard all' });
    if (yes) await decide(ratings, false);
  };
  const latest = ratings.reduce((last, one) => (one.updatedAt > last.updatedAt ? one : last));
  const authors = [...new Set(ratings.map(({ author }) => author))];
  return (
    <article className="board-card review">
      {dialog}
      <div className="board-card-body">
        <div className="board-card-top">
          <span className="board-label edit">Jobs</span>
          <small>How well they fit</small>
        </div>
        <h3 className="board-title">Stars for {ratings.length} jobs</h3>
        <div className="job-ratings">
          {FITS.map((stars) => {
            const some = ratings.filter(({ data }) => data.fit === stars);
            return (
              some.length > 0 && (
                <details key={stars}>
                  <summary>
                    <span className="badge stars" aria-label={stars === 1 ? '1 star' : `${stars} stars`}>
                      {stars}★
                    </span>{' '}
                    {some.length} {some.length === 1 ? 'job' : 'jobs'}
                  </summary>
                  {some.map((rating) => (
                    <details key={rating.id} className="job-rating">
                      <summary>
                        <strong>{rating.job.title}</strong> at {rating.job.company}
                      </summary>
                      <dl className="job-changes">
                        {changesOf(rating).map(({ label, before, after }) => (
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
                      <div className="row">
                        {rating.job.url && (
                          <a className="button small" href={rating.job.url} target="_blank" rel="noreferrer">
                            Go to the post ↗
                          </a>
                        )}
                        <button type="button" className="ghost small danger" disabled={busy !== null} aria-label={`Discard the stars of ${rating.job.title} at ${rating.job.company}`} onClick={() => void decide([rating], false)}>
                          Discard
                        </button>
                      </div>
                    </details>
                  ))}
                </details>
              )
            );
          })}
        </div>
        <footer className="board-card-foot">
          <span className="avatars">
            {authors.map((author) => (
              <Person key={author} user={claudeFor(author)} note={`Proposed by ${nameOf(claudeFor(author))}`} />
            ))}
          </span>
          <span title={new Date(latest.updatedAt).toLocaleString()}>{ago(latest.updatedAt)}</span>
        </footer>
        <RefusalBox error={error} />
        <div className="board-actions">
          <button type="button" className="primary small" disabled={busy !== null} onClick={() => void decide(ratings, true)}>
            {busy ? 'Saving…' : `Approve all ${ratings.length}`}
          </button>
          <button type="button" className="ghost small danger board-discard" disabled={busy !== null} onClick={() => void discardAll()}>
            Discard all
          </button>
        </div>
      </div>
    </article>
  );
}

/** Asks Claude to rate the jobs without stars. It opens a chat with the message typed in, for the person to send. */
export function AskForStars() {
  const { connected } = useConnection();
  const app = useAppHere();
  const [said, setSaid] = useState<string | null>(null);
  if (!connected) return null;
  const copy = () =>
    navigator.clipboard.writeText(RATE_TEXT).then(
      () => setSaid('Now paste it in Claude and send it.'),
      () => setSaid('The browser blocked copying. Open Claude with the other button.'),
    );
  return (
    <div className="ask-stars">
      <p>
        <strong>Ask Claude for their stars</strong>
        <small>{said ?? 'It reads the posts and rates about 50 at a time. They wait in Changes for you to approve.'}</small>
      </p>
      <button type="button" onClick={() => void copy()}>
        Copy the message
      </button>
      <a className="button" href={textLink(app, RATE_TEXT)} target={app === 'web' ? '_blank' : undefined} rel="noreferrer">
        {APP_LABEL[app]}
      </a>
    </div>
  );
}
