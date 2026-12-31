/**
 * The applications, from when there's something to send until they're over: what to do next on top, then all
 * of them as a list or a board. They're jobs like the ones in JobPiles.tsx. Whatever a person does here is
 * saved right away and can be undone for a few seconds, except saying that one was sent, which locks it.
 */
import { useCallback, useEffect, useState, type DragEvent, type MouseEvent } from 'react';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { faClock } from '@fortawesome/free-solid-svg-icons/faClock';
import { faList } from '@fortawesome/free-solid-svg-icons/faList';
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus';
import { faTableColumns } from '@fortawesome/free-solid-svg-icons/faTableColumns';
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark';
import { useAuth } from '../auth.tsx';
import { orderBy } from '../content/order.ts';
import { ago } from '../content/time.ts';
import { loadCategories, type Category } from '../cv/api.ts';
import { rejectJob } from '../jobs/api.ts';
import { ASK } from '../jobs/draft.ts';
import type { ShownJob } from '../jobs/proposals.ts';
import { groupOf, GROUPS, groups, isApplication, STAGES, stageOrder, stagesFor, type Group } from '../jobs/stages.ts';
import type { Contact, Job } from '../jobs/stats.ts';
import { addTo, dayOf, dueSoon, isUndecided, nextOf, shortDay, tenseOf, timeOf, untilDay, type Next } from '../jobs/track.ts';
import { finishStep, loadFollowUpDays, loadGoing, loadPayments, moveJob, planStep, sendJob, setFollowUpDays, undoLast, type Payment } from '../jobs/tracker.ts';
import { useAskedJob, type AskedJob } from '../jobs/route.ts';
import { useAsks, type useJobs } from '../jobs/useJobs.ts';
import { useNews } from '../news.ts';
import { useWho } from '../useWho.ts';
import { Choices } from './Choices.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { useConfirm } from './Confirm.tsx';
import { CategoryIcon } from './CvList.tsx';
import { DraftJobs } from './DraftJobs.tsx';
import { AddApplication } from './JobAdd.tsx';
import { EditJob } from './JobForm.tsx';
import { ImportSheet } from './JobImport.tsx';
import { JobPay } from './JobPay.tsx';
import { Reject, When } from './JobPiles.tsx';
import { JobWindow } from './JobWindow.tsx';
import { KindIcon } from './KindIcon.tsx';
import { Cells, ListRow, ListTable, type Column, type Sort } from './ListTable.tsx';
import { ListTools, sortGroup } from './ListTools.tsx';
import { useMenu, type MenuItem } from './Menu.tsx';
import { Person } from './Person.tsx';
import { Company } from './Place.tsx';
import { Icon } from './Sidebar.tsx';
import { lookOf, StagePill } from './Stage.tsx';
import { useToast } from './Toast.tsx';
import { BarActions } from './TopBar.tsx';
import { useNarrow } from './useNarrow.ts';
import { useStored } from './useStored.ts';
import { WriteWithClaude } from './WriteWithClaude.tsx';

type SortBy = 'title' | 'company' | 'stage' | 'sent' | 'next';
type Shown = 'open' | Group | 'pay';
const PAGE = 100;
const WAITS = [7, 14, 21];
const LATER: [number, string][] = [[1, 'Tomorrow'], [3, 'In 3 days'], [7, 'In a week']];
const VIEWS = [['list', 'List', faList], ['board', 'Board', faTableColumns]] as const;
const EMPTY = 'No applications yet. "I applied" on a job puts it here, and so does drafting one with Claude.';

/** Saves something, says so, and reads the list again. It's false when it didn't work, which shows by itself. */
export type Act = (work: () => Promise<unknown>, done?: { words: string; undo?: () => Promise<unknown> }) => Promise<boolean>;

export function JobTracker({ list: { jobs: all, error: failure, read }, asked }: { list: ReturnType<typeof useJobs>; asked: AskedJob }) {
  const isOwner = useAuth().role === 'owner';
  const { me, nameOf } = useWho();
  const isPhone = useNarrow();
  const [confirmDialog, confirm] = useConfirm();
  const [menu, menuOf] = useMenu();
  const [toast, say] = useToast();
  const [view, setView] = useStored<'list' | 'board'>('applications-view', 'list');
  const [group, setGroup] = useState<Shown>('open');
  const [text, setText] = useState('');
  const [sort, setSort] = useState<Sort<SortBy>>({ by: 'sent', down: true });
  const [shown, setShown] = useState(PAGE);
  const [isAllNext, setIsAllNext] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  useAskedJob(asked, setOpened);
  const [asking, setAsking] = useState<'add' | 'import' | null>(null);
  const [rejecting, setRejecting] = useState<Job | null>(null);
  const [editing, setEditing] = useState<ShownJob | null>(null);
  const [drafting, setDrafting] = useState<ShownJob | null>(null);
  const [writing, setWriting] = useState<{ job: Job; to: Contact | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** One on its way to another stage, which it shows already. */
  const [moving, setMoving] = useState<{ id: string; status: string } | null>(null);
  /** Goes up with everything that's done here, so what shows a job reads it again. */
  const [turn, setTurn] = useState(0);
  const { asks, readAsks } = useAsks();
  const [categories, setCategories] = useState<Category[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [followUpDays, setDays] = useState(WAITS[1]!);
  const fail = (problem: Error) => setError(problem.message);
  useEffect(() => void loadCategories().then(setCategories, fail), []);
  const readMore = useCallback(() => Promise.all([loadPayments().then(setPayments), loadFollowUpDays().then(setDays)]).then(() => {}), []);
  useEffect(() => void readMore().catch(fail), [readMore]);
  useNews('jobs', () => void readMore().catch(fail));

  const act: Act = async (work, done) => {
    setError(null);
    let isDone = true;
    try {
      await work();
    } catch (problem) {
      fail(problem as Error);
      isDone = false;
    }
    await Promise.all([read(), readMore().catch(fail)]);
    setTurn((now) => now + 1);
    if (isDone && done) say(done.words, done.undo && (() => void act(done.undo!, { words: 'Undone' })));
    return isDone;
  };

  const move = async (job: Job, to: string) => {
    setMoving({ id: job.id, status: to });
    await act(() => moveJob(job, to), { words: `${job.title} is in "${STAGES[to]!.label}" now`, undo: () => undoLast(job, 'moved') });
    setMoving(null);
  };
  /** Says that it was sent, and then moves it on when it's further along already. */
  const send = async (job: Job, then?: string) => {
    let going;
    try {
      going = await loadGoing(job);
    } catch (problem) {
      return fail(problem as Error);
    }
    const parts = Object.keys(going.documents).length + Object.keys(going.answers).length;
    const yes = await confirm({
      title: 'Did you send this application?',
      body: (
        <>
          <p>
            {job.title} at {job.company} counts as sent today, under your name. This can't be undone.
          </p>
          {parts > 0 && <p>Its documents and answers are locked as they are now, so you can always see what they got.</p>}
          {going.open > 0 && <p className="warning">{going.open === 1 ? '1 question still has no answer here.' : `${going.open} questions still have no answer here.`}</p>}
        </>
      ),
      action: 'I sent it',
    });
    if (yes) await act(async () => (await sendJob(job, going), then && then !== 'waiting' && (await moveJob({ ...job, status: 'waiting' }, then))), { words: `${job.title} was sent` });
  };
  const plan = (job: Job, step: string, on: string | null, at: string | null, words: string) => act(() => planStep(job, step, on, at), { words, undo: () => planStep(job, job.next_step, job.next_on, job.next_at) });
  const finish = (job: Job, next: Next) =>
    next.kind === 'send' ? send(job) : next.kind === 'follow' ? move(job, 'followed_up') : act(() => finishStep(job), { words: 'Done, and written in its history', undo: () => undoLast(job, 'done') });
  const later = (job: Job, next: Next, days: number) => {
    const on = addTo(dayOf(new Date()), days);
    // It keeps its time of the day.
    const at = next.at && new Date(`${on}T${new Date(next.at).toTimeString().slice(0, 5)}`).toISOString();
    void plan(job, next.kind === 'step' ? next.what : '', on, at, `Moved to ${shortDay(on, today)}`);
  };

  const today = dayOf(new Date());
  const jobs = (all ?? []).map((job) => (moving?.id === job.id ? { ...job, status: moving.status } : job)).filter(isApplication);
  const wanted = text.trim().toLowerCase();
  const found = jobs.filter(({ title, company, location }) => `${title} ${company} ${location}`.toLowerCase().includes(wanted));
  const isIn = (job: ShownJob, which: Shown) => (which === 'open' ? groupOf(job) !== 'ended' : groupOf(job) === which);
  const next = (job: ShownJob) => nextOf(job, today, followUpDays);
  const due = dueSoon(jobs, today, followUpDays);
  const isPay = group === 'pay';
  const toPay = isOwner ? 'To pay' : 'Not paid yet';
  const allGroups: { id: Shown; label: string; count: number }[] = [{ id: 'open', label: 'Open', count: found.filter((job) => isIn(job, 'open')).length }, ...groups.map((id) => ({ id, label: GROUPS[id].label, count: found.filter((job) => groupOf(job) === id).length }))];
  const pay = payments.length ? [{ id: 'pay' as const, label: toPay, count: payments.filter(({ is_owed }) => is_owed).length, isAside: true }] : [];
  const chosen = view === 'board' && !isPay ? null : group;
  const show = (id: 'list' | 'board') => (setView(id), (isPay || id === 'board') && setGroup('open'));

  const canMove = (job: ShownJob) => !isUndecided(job) && moving?.id !== job.id;
  const stageItems = (job: ShownJob, only?: Group): MenuItem[] =>
    stagesFor(job)
      .filter((stage) => !only || STAGES[stage]!.group === only)
      .map((stage) => ({ label: STAGES[stage]!.label, dot: lookOf(STAGES[stage]!.look), isOn: STAGES[stage]!.label === STAGES[job.status]!.label, run: () => void (job.status !== stage && move(job, stage)) }));
  const sendItem = (job: ShownJob): MenuItem => ({ label: 'I sent it', color: 'green', icon: faCheck, run: () => void send(job) });
  const rejectItem = (job: ShownJob): MenuItem => ({ label: 'Reject', color: 'red', icon: faXmark, run: () => (setOpened(null), setRejecting(job)) });
  const decide = (job: ShownJob) => (job.is_applied ? [] : [null, sendItem(job), rejectItem(job)]);
  const openStages = (job: ShownJob) => (canMove(job) ? menuOf('Change the stage', () => [...stageItems(job), ...decide(job)]) : undefined);
  /** The same requests as on the Jobs tab. One it's at has its request already. */
  const canDraft = (job: ShownJob) => canMove(job) && !job.is_applied && asks.get(job.id)?.state !== 'working';
  const openRow = (job: ShownJob) =>
    menuOf(job.title, () => [
      { label: 'Open', run: () => setOpened(job.id) },
      ...(job.url ? [{ label: 'Go to the post ↗', run: () => void window.open(job.url!, '_blank', 'noopener') }] : []),
      { label: 'Edit', run: () => setEditing(job) },
      ...(canDraft(job) ? [{ label: 'Draft with Claude', run: () => setDrafting(job) }] : []),
      ...(canMove(job) ? [null, ...stageItems(job), ...decide(job)] : []),
    ]);
  const faces = (job: ShownJob) => (
    <span className="avatars">
      {[...new Set([job.applied_by, ...job.helpers])].map((user) => user && <Person key={user} user={user} note={nameOf(user)} />)}
    </span>
  );
  const step = (job: ShownJob) => <NextStep job={job} next={next(job)} today={today} />;
  const name = (job: ShownJob) => (
    <button type="button" className="list-open" onClick={() => setOpened(job.id)}>
      {job.title}
    </button>
  );

  const valueOf: Record<SortBy, (job: ShownJob) => string | null> = {
    title: ({ title }) => title,
    company: ({ company }) => company,
    stage: stageOrder,
    // The ones to send are the newest of all.
    sent: ({ is_applied, applied_at }) => (is_applied ? applied_at : '9999'),
    next: (job) => next(job)?.on ?? null,
  };
  const columns: Column<ShownJob, SortBy>[] = [
    { label: 'Company', sort: 'company', show: ({ id, company, location }) => <Company name={company} location={location} onOpen={() => setOpened(id)} /> },
    { label: 'Stage', sort: 'stage', show: (job) => <StagePill status={job.status} isShort onOpen={openStages(job)} /> },
    { label: 'Sent', sort: 'sent', isNewestFirst: true, show: ({ is_applied, applied_at }) => (is_applied ? <When at={applied_at} /> : <span className="none">Not yet</span>) },
    { label: 'Next step', sort: 'next', show: step },
    { label: 'Who', show: faces },
  ];
  const headings = [{ label: 'Job', sort: 'title' as const }, ...columns];
  const badges = (job: ShownJob) => [
    ...(job.waiting ? [<span key="waiting" className="badge info">Waiting in Changes</span>] : []),
    ...(asks.has(job.id) ? [<span key="claude" className={`badge ${ASK[asks.get(job.id)!.state].look}`}>{ASK[asks.get(job.id)!.state].label}</span>] : []),
  ];
  const drop = (job: ShownJob, to: Group, event: DragEvent) => {
    if (groupOf(job) === to) return;
    if (to === 'ended') return menuOf('How it ended', () => [...stageItems(job, 'ended'), ...(job.is_applied ? [] : [rejectItem(job)])])(event);
    if (to === 'prep' && job.is_applied) return say("It was sent already, so it can't go back");
    void (to !== 'prep' && !job.is_applied ? send(job, GROUPS[to].to) : move(job, GROUPS[to].to!));
  };

  const inGroup = isPay ? [] : orderBy(found.filter((job) => isIn(job, group)), sort.down, valueOf[sort.by]);
  const open = jobs.find(({ id }) => id === opened);
  const settings: MenuItem[] = [
    ...(isOwner ? [{ label: 'Import the spreadsheet', run: () => setAsking('import') }, null] : []),
    ...[...new Set([...WAITS, followUpDays])].sort((a, b) => a - b).map((days) => ({ label: `Follow up after ${days} days`, isOn: days === followUpDays, run: () => void act(() => setFollowUpDays(days), { words: `Follow-ups are due ${days} days after sending`, undo: () => setFollowUpDays(followUpDays) }) })),
  ];
  const most = isPhone ? 2 : 4;
  return (
    <>
      {confirmDialog}
      {menu}
      {toast}
      {!isPay && due.length > 0 && (
        <section className="next-steps">
          <header>
            <h2>What's next</h2>
            <small>{due.length} in the next 7 days</small>
          </header>
          <ul>
            {(isAllNext ? due : due.slice(0, most)).map(({ job, next }) => (
              <li key={job.id}>
                <span className={`next-when ${tenseOf(next.on, today)}`}>
                  {untilDay(next.on, today)}
                  <small>{next.at ? `${timeOf(next.at)} your time` : shortDay(next.on, today)}</small>
                </span>
                <span>
                  <button type="button" className="next-what" onClick={() => setOpened(job.id)}>
                    {next.what}
                  </button>
                  <small>
                    {job.title} at {job.company}
                    {next.kind === 'follow' && job.applied_at && `, sent ${ago(job.applied_at)}`}
                  </small>
                </span>
                <span className="next-do">
                  {next.kind === 'follow' &&
                    (job.follow_up || job.message?.follow_up ? (
                      <button type="button" className="small" onClick={() => setOpened(job.id)}>
                        Read the follow-up
                      </button>
                    ) : (
                      <button type="button" className="small claude-button" onClick={() => setWriting({ job, to: null })}>
                        <ClaudeIcon />
                        Draft a follow-up
                      </button>
                    ))}
                  {next.kind === 'send' && (
                    <button type="button" className="small" onClick={() => setOpened(job.id)}>
                      Open it
                    </button>
                  )}
                  <button type="button" className="small" onClick={() => void finish(job, next)}>
                    {next.kind === 'send' ? 'I sent it' : 'Done'}
                  </button>
                  <button type="button" className="icon-button" aria-haspopup="menu" aria-label={`Another day for ${job.title}`} title="Another day" onClick={menuOf('Another day', () => LATER.map(([days, label]) => ({ label, run: () => later(job, next, days) })))}>
                    <Icon of={faClock} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {due.length > most && (
            <button type="button" className="ghost small" onClick={() => setIsAllNext(!isAllNext)}>
              {isAllNext ? 'Show fewer' : `Show ${due.length - most} more`}
            </button>
          )}
        </section>
      )}
      {isPhone ? (
        <>
          <BarActions>
            <button type="button" className="primary" onClick={() => setAsking('add')}>
              Add one
            </button>
          </BarActions>
          <ListTools
            label="Search applications"
            text={text}
            onText={(text) => (setText(text), setShown(PAGE))}
            groups={[
              { label: 'Show', options: [...allGroups, ...pay], chosen: group, usual: 'open', onChoose: (id: Shown) => (setGroup(id), setShown(PAGE), id !== 'open' && id !== 'pay' && setView('list')) },
              ...(isPay ? [] : [{ label: 'Show as', options: VIEWS.map(([id, label, icon]) => ({ id, label, icon: <Icon of={icon} /> })), chosen: view, onChoose: show }]),
              ...(view === 'list' && !isPay ? [sortGroup(headings, sort, setSort)] : []),
            ]}
            more={settings}
          />
        </>
      ) : (
        <>
          <div className="list-tools">
            <input type="search" value={text} onChange={(event) => (setText(event.target.value), setShown(PAGE))} placeholder="Search titles, companies and places" aria-label="Search applications" />
            <span className="mode-switch tracker-view" role="group" aria-label="How to show them">
              {VIEWS.map(([id, label, icon]) => (
                <button key={id} type="button" className={view === id ? 'on' : ''} aria-pressed={view === id} onClick={() => show(id)}>
                  <Icon of={icon} />
                  {label}
                </button>
              ))}
            </span>
            <button type="button" className="with-icon" onClick={() => setAsking('add')}>
              <Icon of={faPlus} />
              Add one
            </button>
            <button type="button" className="icon-button" aria-haspopup="menu" aria-label="More about the applications" title="More" onClick={menuOf('More about the applications', () => settings)}>
              ⋯
            </button>
          </div>
          <Choices<Shown> label="Which applications to show" chosen={chosen} onChoose={(id) => (setGroup(id === 'pay' && isPay ? 'open' : id), setShown(PAGE))} options={view === 'board' && !isPay ? pay : [...allGroups, ...pay]} />
        </>
      )}
      {(error ?? failure) && <p className="error">{error ?? failure}</p>}
      {!all ? (
        !failure && <p className="empty">Loading…</p>
      ) : isPay ? (
        <JobPay payments={payments} words={wanted} isOwner={isOwner} onAct={act} onOpen={setOpened} />
      ) : jobs.length === 0 ? (
        <p className="empty">{EMPTY}</p>
      ) : view === 'board' ? (
        <Board jobs={found} dayFor={valueOf.next} today={today} parts={{ name, step, faces, stage: (job, isShort) => <StagePill status={job.status} isShort={isShort} onOpen={openStages(job)} />, onMenu: openRow }} canMove={canMove} onDrop={drop} />
      ) : inGroup.length === 0 ? (
        <p className="empty">Nothing here{wanted && ' matches'}.</p>
      ) : (
        <>
          <ListTable headings={headings} sort={sort} onSort={setSort} isSortedElsewhere={isPhone}>
            {inGroup.slice(0, shown).map((job) => (
              <ListRow key={job.id} icon={job.category ? <CategoryIcon category={categories.find(({ name }) => name === job.category)} /> : <KindIcon kind={job.field} />} name={name(job)} badges={badges(job)} menuFor={`${job.title} at ${job.company}`} onMenu={openRow(job)}>
                <Cells item={job} columns={columns} />
              </ListRow>
            ))}
          </ListTable>
          {inGroup.length > shown && (
            <button type="button" className="list-next" onClick={() => setShown(shown + PAGE)}>
              Show more
            </button>
          )}
        </>
      )}
      {open && (
        <JobWindow
          key={open.id}
          job={open}
          others={jobs.filter(({ id, company }) => id !== open.id && company === open.company)}
          next={next(open)}
          payments={payments.filter(({ job_id }) => job_id === open.id)}
          turn={turn}
          error={error}
          onAct={act}
          onPlan={(step, on, at) => plan(open, step, on, at, step || on ? 'Next step saved' : 'Next step cleared')}
          onFinish={(next) => void finish(open, next)}
          onStage={openStages(open)}
          onOpen={setOpened}
          onWrite={(to) => (setOpened(null), setWriting({ job: open, to }))}
          onEdit={() => (setOpened(null), setEditing(open))}
          onDraft={canDraft(open) ? () => (setOpened(null), setDrafting(open)) : undefined}
          onSend={canMove(open) && !open.is_applied ? () => void send(open) : undefined}
          onReject={canMove(open) && !open.is_applied ? () => (setOpened(null), setRejecting(open)) : undefined}
          onClose={() => setOpened(null)}
        />
      )}
      {writing && <WriteWithClaude key={`${writing.job.id} ${writing.to?.id}`} {...writing} onClose={() => setWriting(null)} />}
      {editing && (
        <EditJob
          key={editing.id}
          job={editing}
          onClose={() => (setEditing(null), setOpened(editing.id))}
          onSaved={() => (setEditing(null), void act(async () => {}, { words: `${editing.title} was changed` }).then(() => setOpened(editing.id)))}
        />
      )}
      {drafting && <DraftJobs key={drafting.id} jobs={[drafting]} onAsked={() => void readAsks()} onClose={() => setDrafting(null)} />}
      {rejecting && <Reject job={rejecting} onClose={() => setRejecting(null)} onReject={(why) => (setRejecting(null), void act(() => rejectJob(rejecting, why), { words: `${rejecting.title} is in Rejected now`, undo: () => undoLast(rejecting, 'moved') }))} />}
      {asking === 'add' && <AddApplication onAct={act} onClose={() => setAsking(null)} />}
      {asking === 'import' && me && <ImportSheet jobs={all ?? []} onAct={act} onClose={() => setAsking(null)} />}
    </>
  );
}

/** What's next in a list: the day first, since that's what matters. One that's far away is quiet. */
function NextStep({ job, next, today }: { job: ShownJob; next: Next | null; today: string }) {
  if (isUndecided(job)) return <span className="none">Review it in Changes</span>;
  if (!next) return <span className="none">Nothing to do</span>;
  if (next.kind === 'follow' && next.on > addTo(today, 7)) return <span className="none">Follow up on {shortDay(next.on, today)}</span>;
  return (
    <>
      <span className={`next-when ${tenseOf(next.on, today)}`}>
        {untilDay(next.on, today)}
        {next.at && `, ${timeOf(next.at)}`}
      </span>
      <small>{next.what}</small>
    </>
  );
}

interface BoardProps {
  jobs: ShownJob[];
  /** The day of what's next, which sorts them. */
  dayFor: (job: ShownJob) => string | null;
  today: string;
  /** What the list shows of one too. */
  parts: Record<'name' | 'step' | 'faces', (job: ShownJob) => React.ReactNode> & { stage: (job: ShownJob, isShort: boolean) => React.ReactNode; onMenu: (job: ShownJob) => (event: MouseEvent) => void };
  canMove: (job: ShownJob) => boolean;
  onDrop: (job: ShownJob, to: Group, event: DragEvent) => void;
}

function Board({ jobs, dayFor, today, parts, canMove, onDrop }: BoardProps) {
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<Group | null>(null);
  const letGo = () => (setHeld(null), setOver(null));
  const spot = (group: Group) => ({
    onDragOver: (event: DragEvent) => held && (event.preventDefault(), setOver(group)),
    onDragLeave: (event: DragEvent) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(null),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      const job = jobs.find(({ id }) => id === held);
      letGo();
      if (job) onDrop(job, group, event);
    },
  });
  const of = (group: Group) => orderBy(jobs.filter((job) => groupOf(job) === group), false, dayFor);
  const ended = orderBy(of('ended'), true, ({ status_at }) => status_at);
  return (
    <>
      <div className="stages">
        {groups
          .filter((group) => group !== 'ended')
          .map((group) => (
            <details key={group} open className={`board-column ${lookOf(GROUPS[group].look)}${over === group ? ' over' : ''}`} {...spot(group)}>
              <summary>
                <span className="board-dot" />
                <strong>{GROUPS[group].label}</strong>
                <span className="count">{of(group).length}</span>
              </summary>
              {of(group).map((job) => (
                <article
                  key={job.id}
                  className={`board-card${held === job.id ? ' held' : ''}`}
                  draggable={canMove(job)}
                  onDragStart={(event) => (event.dataTransfer.setData('text/plain', job.title), (event.dataTransfer.effectAllowed = 'move'), setHeld(job.id))}
                  onDragEnd={letGo}
                  onContextMenu={parts.onMenu(job)}
                >
                  <div className="card-top">
                    {parts.name(job)}
                    <button type="button" className="icon-button" aria-haspopup="menu" aria-label={`Actions for ${job.title} at ${job.company}`} onClick={parts.onMenu(job)}>
                      ⋯
                    </button>
                  </div>
                  <p className="card-company">{job.company}</p>
                  {/* Only when it says more than the column. */}
                  {job.status !== GROUPS[group].to && job.status !== 'approved' && parts.stage(job, true)}
                  <p className="card-step">{parts.step(job)}</p>
                  <div className="card-foot">
                    <small>{!job.is_applied ? 'Not sent yet' : job.applied_at ? `Sent ${shortDay(dayOf(job.applied_at), today)}` : 'Sent'}</small>
                    {parts.faces(job)}
                  </div>
                </article>
              ))}
              {of(group).length === 0 && <p className="board-empty">Drop one here.</p>}
            </details>
          ))}
      </div>
      <details className={`stages-ended ${lookOf('gone')}${over === 'ended' ? ' over' : ''}`} {...spot('ended')}>
        <summary>
          Ended <small>{ended.length}. Drop one here when it's over.</small>
        </summary>
        <ul>
          {ended.map((job) => (
            <li key={job.id}>
              <span>
                {parts.name(job)} <small>{job.company}</small>
              </span>
              {parts.stage(job, false)}
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
