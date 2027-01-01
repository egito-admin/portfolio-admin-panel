/** One line of a job's history, opened: what Claude or a person changed that day in a document, or in the answers to its form, before and after. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { isRevertible } from '../content/claude.ts';
import { presentSource } from '../cv/api.ts';
import { hasPage, nounOf } from '../cv/library.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { loadQuestions } from '../jobs/answers.ts';
import { loadCompared, type ChangePlace, type Compared } from '../jobs/changes.ts';
import { loadJobs, type Now } from '../jobs/proposals.ts';
import { answersPath, jobPath } from '../jobs/route.ts';
import { dayOf, shortDay } from '../jobs/track.ts';
import { useRevert } from '../useRevert.tsx';
import { useWho } from '../useWho.ts';
import { backTo } from './back.ts';
import { ChangeList, ChangeListButton, Comparison } from './ChangeList.tsx';
import { CvSides, type Side } from './CvCompare.tsx';
import { JobButton } from './JobButton.tsx';
import { PlainCompare } from './Markdown.tsx';

const LABELS: [string, string] = ['Before', 'After'];
type Read = { job: Now | undefined; texts: Compared[]; by: string | null; at: string | null; questions: Map<string, string> };

export function JobChangePage({ job: id, of }: ChangePlace) {
  const [read, setRead] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { nameOf } = useWho();
  const reverting = useRevert();
  const key = of.join(',');
  const load = useCallback(async () => {
    try {
      const [jobs, compared] = await Promise.all([loadJobs([id]), loadCompared(key.split(','))]);
      const questions = await loadQuestions(compared.texts.flatMap(({ kind, item }) => (kind === 'answer' ? [item] : [])));
      setRead({ job: jobs.get(id), ...compared, questions });
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, [id, key]);
  useEffect(() => void load(), [load]);

  if (error) return <p className="error">{error}</p>;
  if (!read) return <p className="hint compare-loading">Loading…</p>;
  const { job, texts, by, at, questions } = read;
  const [first] = texts;
  if (!first || !at) {
    return (
      <p className="empty">
        This was taken back, or its text was deleted. <a {...backTo(jobPath(id))}>Back to the job</a>
      </p>
    );
  }
  const actions = texts.flatMap((text) => text.actions).filter(isRevertible);
  const who = actions.length || by === null ? (actions.length ? 'Claude' : 'someone') : nameOf(by).replace(/^You$/, 'you');
  const title = `changed by ${who} on ${shortDay(dayOf(at), dayOf(new Date()))}${job ? `, for ${job.title} at ${job.company}` : ''}`;
  const buttons = (
    <>
      {actions.length > 0 && !job?.is_applied && (
        <button type="button" className="small" disabled={reverting.busy} title="Takes back what Claude did here" onClick={() => void reverting.revert(actions).then(load)}>
          Revert
        </button>
      )}
      <JobButton job={id} isSmall />
    </>
  );
  const notices = (reverting.dialog || reverting.error) && (
    <>
      {reverting.dialog}
      {reverting.error && <p className="error">{reverting.error}</p>}
    </>
  );
  if (first.kind === 'cv') return <OfDocument text={first} title={title} buttons={buttons} notices={notices} />;
  return (
    <Comparison>
      <header className="compare-bar">
        <strong className="compare-title">
          Form answers
          <small> {title}</small>
        </strong>
        <span className="compare-spacer" />
        <ChangeListButton />
        <a className="button small" href={`#${answersPath(id)}`}>
          Open them
        </a>
        {buttons}
      </header>
      {notices}
      <div className="compare-body">
        <ChangeList />
        <div className="compare-main compare-answers">
          {texts.map(({ item, before, after }) => (
            <section key={item}>
              <h3>{questions.get(item) ?? 'A question that was deleted since'}</h3>
              {after || before ? <PlainCompare before={before ?? ''} after={after} labels={LABELS} /> : <p className="hint">Claude left this one for you to answer.</p>}
            </section>
          ))}
        </div>
      </div>
    </Comparison>
  );
}

function OfDocument({ text: { item, before, after }, title, buttons, notices }: { text: Compared; title: string; buttons: ReactNode; notices: ReactNode }) {
  const { documents, error } = useLibrary();
  if (!documents) return error ? <p className="error">{error}</p> : <p className="hint compare-loading">Loading…</p>;
  const cv = documents.find(({ id }) => id === item);
  if (!cv) return <p className="empty">This document doesn't exist anymore.</p>;
  const layout = documents.find(({ id }) => id === cv.layoutId);
  const side = (which: string, content: string): Side => ({ key: `${cv.id} ${which}`, label: which, content, load: async () => ({ ...(await presentSource(cv, layout)), content }) });
  return (
    <CvSides
      isDrawn={hasPage(cv)}
      name={cv.name}
      title={title}
      left={before === null ? null : side(LABELS[0], before)}
      right={side(LABELS[1], after)}
      labels={LABELS}
      hint={cv.content === after ? 'The right side is what it says now.' : 'It was changed again after this, so what it says now is something else.'}
      controls={
        <>
          <a className="button small" href={`#/cvs/${cv.id}`}>
            Open the {nounOf(cv)}
          </a>
          {buttons}
        </>
      }
    >
      {notices}
    </CvSides>
  );
}
