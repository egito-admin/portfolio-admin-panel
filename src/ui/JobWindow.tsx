/**
 * One application: what to do next, what happened so far from the oldest to the newest, what was sent, who to
 * write to there and who helped. What's about the job before it was one is in JobDetails.tsx.
 */
import { useCallback, useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark';
import { useAuth } from '../auth.tsx';
import { loadPost } from '../jobs/api.ts';
import { lastAsk } from '../jobs/application.ts';
import { clocksOf } from '../jobs/places.ts';
import type { ShownJob } from '../jobs/proposals.ts';
import { groupOf, STAGES } from '../jobs/stages.ts';
import { sourceName, type Contact } from '../jobs/stats.ts';
import { dayOf, isUndecided, shortDay, storyOf, timeOf, type JobEvent, type Next } from '../jobs/track.ts';
import { addNote, didWhat, loadEvents, loadOpens, saveFollowUp, setHelper, setPaid, undoLast, type Payment } from '../jobs/tracker.ts';
import { useApplication } from '../jobs/useApplication.ts';
import { useNews } from '../news.ts';
import { usePeople } from '../people.ts';
import { useWho } from '../useWho.ts';
import { AttachButton } from './AttachDocument.tsx';
import { useNow } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { useConfirm } from './Confirm.tsx';
import { JobAsk } from './JobAsk.tsx';
import { Contacts } from './JobContacts.tsx';
import { JobDrafts } from './JobDrafts.tsx';
import { JobPapers } from './JobPapers.tsx';
import type { Act } from './JobTracker.tsx';
import { useMenu } from './Menu.tsx';
import { MessageBox } from './MessageBox.tsx';
import { Modal } from './Modal.tsx';
import { Obstacles } from './Obstacles.tsx';
import { Person } from './Person.tsx';
import { Icon } from './Sidebar.tsx';
import { lookOf, StagePill } from './Stage.tsx';
import { Switch } from './Switch.tsx';

interface Props {
  job: ShownJob;
  /** The other applications to the same company. */
  others: ShownJob[];
  next: Next | null;
  payments: Payment[];
  /** Goes up when something was done, so what happened is read again. */
  turn: number;
  error: string | null;
  onAct: Act;
  onPlan: (step: string, on: string | null, at: string | null) => Promise<boolean>;
  onFinish: (next: Next) => void;
  /** Left out while it can't be moved. */
  onStage?: (event: MouseEvent) => void;
  onOpen: (job: string) => void;
  /** Asks Claude for a message: to someone, or a follow-up. It has a box of its own, so this window closes. */
  onWrite: (to: Contact | null) => void;
  /** Opens the form with what the job says. */
  onEdit: () => void;
  onDraft?: () => void;
  onSend?: () => void;
  onReject?: () => void;
  onClose: () => void;
}

export function JobWindow({ job, others, next, payments, turn, error, onAct, onPlan, onFinish, onStage, onOpen, onWrite, onEdit, onDraft, onSend, onReject, onClose }: Props) {
  const [dialog, confirm] = useConfirm();
  /** What's being written here and isn't saved, by where. */
  const [unsaved, setUnsaved] = useState<ReadonlySet<string>>(new Set());
  const hold = useCallback((what: string, isUnsaved: boolean) => setUnsaved((now) => (now.has(what) === isUnsaved ? now : new Set(isUnsaved ? [...now, what] : [...now].filter((one) => one !== what)))), []);
  const { work, read, error: draftsError } = useApplication(job.id);
  const now = useNow();
  const ask = work && lastAsk(work.requests, null);
  const drafts = work?.drafts;
  const isOver = groupOf(job) === 'ended';
  const isWaiting = isUndecided(job);
  const leave = async (go: () => void) => {
    if (!unsaved.size || (await confirm({ title: 'Leave without what you wrote?', body: <p>Something you wrote here isn't saved. Save it first to keep it.</p>, action: 'Leave without it' }))) go();
  };
  const facts: [string, ReactNode][] = [
    ['Pay', job.pay],
    ['Found on', [...new Set(job.finds.map(({ via }) => sourceName(via)))].join(', ')],
    ['Category', job.category],
    ['Fit', job.fit !== null && `${job.fit}★`],
    ['Obstacles', job.blockers.length > 0 && <Obstacles all={job.blockers} />],
    [
      'Same studio',
      others.length > 0 &&
        others.map((other) => (
          <button key={other.id} type="button" className="ghost small same-studio" onClick={() => void leave(() => onOpen(other.id))}>
            {other.title}, {STAGES[other.status]!.label.toLowerCase()}
          </button>
        )),
    ],
  ];
  return (
    <Modal title={job.title} onClose={() => void leave(onClose)}>
      {dialog}
      <div className="job-window">
        <div className="job-top">
          <p>{[job.company, job.location].filter(Boolean).join(' · ')}</p>
          <StagePill status={job.status} onOpen={onStage} />
        </div>
        {drafts && (
          <div className="row job-papers">
            <JobPapers job={job.id} name={job.title} drafts={drafts} />
            <AttachButton job={job} drafts={drafts} onAttached={read} />
          </div>
        )}
        {error && <p className="error">{error}</p>}
        {isWaiting && <p className="warning">{job.status === 'ready' ? 'Claude says its drafts are ready.' : 'Claude wants to move it here.'} It's not final until you approve it in Changes.</p>}
        {ask && !job.is_applied && <JobAsk request={ask} now={now} onDone={read} />}
        <div className="job-columns">
          <div>
            {!isOver && !isWaiting && (
              <section>
                <h3>Next step</h3>
                <StepForm key={`${job.status} ${job.next_step} ${job.next_on} ${job.next_at}`} job={job} next={next} onPlan={onPlan} onFinish={onFinish} hold={hold} />
                {job.status === 'waiting' && (
                  <MessageBox
                    label="Follow-up to send"
                    saved={job.follow_up}
                    proposed={job.message?.follow_up}
                    onSave={(text) => onAct(() => saveFollowUp(job, text))}
                    onDraft={() => void leave(() => onWrite(null))}
                    draftLabel="Draft a follow-up"
                    hold={(isUnsaved) => hold('follow-up', isUnsaved)}
                  />
                )}
              </section>
            )}
            <Story job={job} turn={turn} onAct={onAct} hold={hold} />
            <section>
              <h3>{job.is_applied ? 'What was sent' : 'The application'}</h3>
              {draftsError && <p className="error">{draftsError}</p>}
              {!work || !drafts ? (
                !draftsError && <p className="hint">Loading…</p>
              ) : drafts.documents.length + drafts.answers.length > 0 ? (
                <JobDrafts job={job} work={work} onChanged={read} isSent={job.is_applied} />
              ) : (
                <p className="hint">{job.is_applied ? 'It was sent without documents from the panel.' : 'Nothing is drafted for it yet.'}</p>
              )}
              {job.is_applied && drafts && drafts.documents.length > 0 && <Opens job={job} />}
            </section>
            <Post job={job.id} />
          </div>
          <div>
            <Contacts job={job} onAct={onAct} onWrite={(to) => void leave(() => onWrite(to))} hold={hold} />
            <Helpers job={job} payments={payments} onAct={onAct} />
            {facts.some(([, value]) => value) && (
              <section>
                <h3>The job</h3>
                <dl className="job-facts">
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
              </section>
            )}
          </div>
        </div>
      </div>
      <div className="row modal-actions">
        <button type="button" onClick={() => void leave(onClose)}>
          Close
        </button>
        <button type="button" onClick={() => void leave(onEdit)}>
          Edit
        </button>
        {onDraft && (
          <button type="button" className="claude-button" onClick={() => void leave(onDraft)}>
            <ClaudeIcon />
            Draft with Claude
          </button>
        )}
        {onSend && (
          <button type="button" className="with-icon solid green" onClick={() => void leave(onSend)}>
            <Icon of={faCheck} />I sent it
          </button>
        )}
        {onReject && (
          <button type="button" className="with-icon solid red" onClick={() => void leave(onReject)}>
            <Icon of={faXmark} />
            Reject
          </button>
        )}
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

type Hold = (what: string, isUnsaved: boolean) => void;

/** With words it's something to do on a day. With only a day, it's when to do what the stage asks for. */
function StepForm({ job, next, onPlan, onFinish, hold }: Pick<Props, 'job' | 'next' | 'onPlan' | 'onFinish'> & { hold: Hold }) {
  const now = { step: job.next_step, on: next?.on ?? job.next_on ?? '', time: job.next_at ? new Date(job.next_at).toTimeString().slice(0, 5) : '' };
  const [form, setForm] = useState(now);
  const [isBusy, setIsBusy] = useState(false);
  const step = form.step.trim();
  const isChanged = step !== now.step || form.on !== now.on || form.time !== now.time;
  useEffect(() => {
    hold('step', isChanged);
    return () => hold('step', false);
  }, [hold, isChanged]);
  const at = step && form.on && form.time ? new Date(`${form.on}T${form.time}`).toISOString() : null;
  const field = (name: keyof typeof form) => ({ value: form[name], onChange: (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value }) });
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    await onPlan(step, form.on || null, at);
    setIsBusy(false);
  };
  return (
    <form className="step-form" onSubmit={(event) => void save(event)}>
      <input aria-label="What to do next" maxLength={300} placeholder={next && next.kind !== 'step' ? next.what : 'What to do next'} {...field('step')} />
      <input type="date" aria-label="On which day" required={!!step} {...field('on')} />
      <input type="time" aria-label="At what time, if it has one" title="At what time, if it has one" disabled={!step} {...field('time')} />
      <span className="row">
        <button type="submit" disabled={isBusy || !isChanged}>
          Save
        </button>
        {next?.kind === 'step' && !isChanged && (
          <button type="button" onClick={() => onFinish(next)}>
            Done
          </button>
        )}
      </span>
      {at && <p className="hint">{[`${timeOf(at)} your time`, ...clocksOf(job.location, new Date(at)).clocks.map(({ place, zone }) => `${timeOf(at, zone)} in ${place}`)].join(', ')}</p>}
    </form>
  );
}

function Story({ job, turn, onAct, hold }: Pick<Props, 'job' | 'turn' | 'onAct'> & { hold: Hold }) {
  const { nameOf } = useWho();
  const [events, setEvents] = useState<JobEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const { id } = job;
  const read = useCallback(() => void loadEvents({ id }).then((read) => (setEvents(read), setError(null)), (failure: Error) => setError(failure.message)), [id]);
  useEffect(read, [read, turn]);
  useNews('jobs', read);
  useEffect(() => hold('note', !!text.trim()), [hold, text]);
  const today = dayOf(new Date());
  const add = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    if (await onAct(() => addNote(job, text), { words: 'Written down', undo: () => undoLast(job, 'note') })) setText('');
    setIsBusy(false);
  };
  return (
    <section>
      <h3>What happened</h3>
      {error && <p className="error">{error}</p>}
      {!events ? (
        !error && <p className="hint">Loading…</p>
      ) : (
        <ol className="story">
          {storyOf(events, nameOf).map(({ id, day, words, more, look }) => (
            <li key={id} className={look && lookOf(look)}>
              {day ? <time dateTime={day}>{shortDay(day, today)}</time> : <span className="story-day">No date</span>}
              <span>
                {words}
                {more && <small>{more}</small>}
              </span>
            </li>
          ))}
        </ol>
      )}
      <form className="note-form" onSubmit={(event) => void add(event)}>
        <input aria-label="Write down what happened" placeholder="Write down what happened" maxLength={1000} value={text} onChange={(event) => setText(event.target.value)} />
        <button type="submit" disabled={isBusy || !text.trim()}>
          Add
        </button>
      </form>
    </section>
  );
}

/** How often someone opened the portfolio from this job's documents. A nicety, so it says nothing when that can't be read. */
function Opens({ job }: { job: ShownJob }) {
  const [opens, setOpens] = useState<string[] | null>(null);
  const { id } = job;
  useEffect(() => {
    let isHere = true;
    loadOpens({ id }).then((read) => isHere && setOpens(read), () => {});
    return () => {
      isHere = false;
    };
  }, [id]);
  if (!opens) return null;
  if (!opens.length) return <p className="hint">Nobody opened the links in it yet.</p>;
  return (
    <p>
      The links in it were opened {opens.length} {opens.length === 1 ? 'time, on' : 'times, last on'} {shortDay(dayOf(opens.at(-1)!), dayOf(new Date()))}.
    </p>
  );
}

/** The post as it was saved, since links die. It's long, so it's read once someone opens it. */
function Post({ job }: { job: string }) {
  const [post, setPost] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = () => void loadPost(job).then(setPost, (failure: Error) => setError(failure.message));
  return (
    <details className="job-text saved-post" onToggle={(event) => event.currentTarget.open && post === null && read()}>
      <summary>The post</summary>
      {error ? <p className="error">{error}</p> : post === null ? <p className="hint">Loading…</p> : post ? <div className="job-post" tabIndex={0}>{post}</div> : <p className="hint">Its text wasn't saved.</p>}
    </details>
  );
}

/** The Owner sees everyone who helped and marks who was paid. A helper sees their own part. */
function Helpers({ job, payments, onAct }: Pick<Props, 'job' | 'payments' | 'onAct'>) {
  const isOwner = useAuth().role === 'owner';
  const { nameOf } = useWho();
  const [menu, menuOf] = useMenu();
  const others = usePeople().filter(({ role, userId }) => role === 'admin' && !job.helpers.includes(userId));
  if (!isOwner && !job.helpers.length) return null;
  const today = dayOf(new Date());
  return (
    <section>
      {menu}
      <h3>{isOwner ? 'Who helped' : 'Your part'}</h3>
      {job.helpers.map((person) => {
        const payment = payments.find(({ user_id }) => user_id === person);
        const paidOn = payment?.paid_at && `Paid ${shortDay(dayOf(payment.paid_at), today)}`;
        return (
          <div key={person} className="helped">
            <Person user={person} />
            <span>
              {nameOf(person)}
              {payment && <small>{didWhat(payment)}</small>}
            </span>
            {!payment ? (
              <small>Counts once it's sent</small>
            ) : isOwner ? (
              <Switch label={paidOn || 'Paid'} isOn={!payment.is_owed} onChange={(paid) => void onAct(() => setPaid([job.id], person, paid), { words: paid ? `${nameOf(person)} was paid for it` : 'Marked as not paid', undo: () => setPaid([job.id], person, !paid) })} />
            ) : (
              <span className={`badge${paidOn ? ' good' : ''}`}>{paidOn || 'Not paid yet'}</span>
            )}
            {isOwner && !paidOn && (
              <button type="button" className="icon-button" aria-haspopup="menu" aria-label={`More about ${nameOf(person)}`} onClick={menuOf(nameOf(person), () => [{ label: "They didn't help with this", danger: true, run: () => void onAct(() => setHelper(job, person, false), { words: `${nameOf(person)} isn't on it anymore`, undo: () => setHelper(job, person, true) }) }])}>
                ⋯
              </button>
            )}
          </div>
        );
      })}
      {isOwner && !job.helpers.length && <p className="hint">Nobody.</p>}
      {isOwner && others.length > 0 && (
        <button type="button" className="small" aria-haspopup="menu" onClick={menuOf('Who helped', () => others.map(({ userId }) => ({ label: nameOf(userId), run: () => void onAct(() => setHelper(job, userId, true), { words: `${nameOf(userId)} is on it now`, undo: () => setHelper(job, userId, false) }) })))}>
          Add who helped
        </button>
      )}
    </section>
  );
}
