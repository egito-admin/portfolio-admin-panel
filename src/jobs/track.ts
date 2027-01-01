/**
 * Following the applications: which stage each is in, what to do next and by when, and what happened so far.
 * They're the same jobs as in the other piles, from when there's something to send until it's over.
 */
import { changePath, sayChanged, theSlot, type Changed } from './changes.ts';
import { namesOf, type ShownJob, type Slot } from './proposals.ts';
import { groupOf, isApplication, STAGES, type Look } from './stages.ts';
import { isAnswered, type Job } from './stats.ts';

// ── days ───────────────────────────────────────────────────────────────────────────────

/** A day here, like 2026-12-27. */
export const dayOf = (moment: Date | string) => new Date(moment).toLocaleDateString('sv-SE');
const DAY = 86_400_000;
export const addTo = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
const between = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** "Jan 5", with the year when it isn't this one. */
export function shortDay(day: string, today: string): string {
  return new Date(`${day}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });
}
export function untilDay(day: string, today: string): string {
  const days = between(today, day);
  if (days < -1) return `${-days} days late`;
  return { '-1': '1 day late', 0: 'Today', 1: 'Tomorrow' }[days] ?? (days < 7 ? `In ${days} days` : shortDay(day, today));
}
export const tenseOf = (day: string, today: string) => (day < today ? 'late' : day === today ? 'today' : '');
export const timeOf = (moment: string, timeZone?: string) => new Date(moment).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone });

// ── what's next ────────────────────────────────────────────────────────────────────────

export interface Next {
  what: string;
  on: string;
  /** The moment, when it has a time. */
  at: string | null;
  /** What someone wrote down, or what its stage asks for by itself. */
  kind: 'step' | 'follow' | 'send';
}

/** What to do next with an application. Null when there's nothing, or while Claude's change to it waits for a yes. */
/** A follow-up this many days late isn't worth asking for, like the spreadsheet's old applications. */
const GIVEN_UP = 30;
export function nextOf(job: ShownJob, today: string, followUpDays: number): Next | null {
  const { status, is_applied, applied_at, next_step, next_on, next_at } = job;
  if (isUndecided(job) || !isApplication(job) || groupOf(job) === 'ended') return null;
  if (next_step) return { what: next_step, on: next_at ? dayOf(next_at) : next_on!, at: next_at, kind: 'step' };
  // Without the day it was sent, nobody knows since when it waits.
  const due = applied_at && addTo(dayOf(applied_at), followUpDays);
  const follow = next_on ?? (due && addTo(due, GIVEN_UP) >= today ? due : null);
  if (status === 'waiting' && follow) return { what: 'Follow up, no answer yet', on: follow, at: null, kind: 'follow' };
  if (!is_applied && status !== 'needs') return { what: 'Send it', on: next_on ?? today, at: null, kind: 'send' };
  return null;
}
/** Whether Claude moved it here and nobody said yes yet, so there's only that to decide. */
export const isUndecided = ({ waiting }: ShownJob) => waiting === 'status';

const SOON = 7;
/** What's due in the next days, and what's late, the first ones first. Late follow-ups can wait, so they never hide an interview. */
export function dueSoon(jobs: ShownJob[], today: string, followUpDays: number): { job: ShownJob; next: Next }[] {
  const last = addTo(today, SOON);
  const canWait = ({ kind, on }: Next) => kind === 'follow' && on < today;
  return jobs
    .flatMap((job) => {
      const next = nextOf(job, today, followUpDays);
      return next && next.on <= last ? [{ job, next }] : [];
    })
    .sort((a, b) => Number(canWait(a.next)) - Number(canWait(b.next)) || a.next.on.localeCompare(b.next.on) || (a.next.at ?? '').localeCompare(b.next.at ?? ''));
}

export function summaryOf(jobs: Job[]): string {
  const sent = jobs.filter(({ is_applied }) => is_applied);
  if (!sent.length) return 'What was sent, what to do next, and who to write to.';
  return `${sent.length} sent, ${sent.filter(isAnswered).length} got an answer, and ${sent.filter((job) => groupOf(job) === 'waiting').length} are still waiting.`;
}

// ── what happened ──────────────────────────────────────────────────────────────────────

/** A row of the database's job_events. */
export interface JobEvent {
  id: number;
  action: string;
  details: { lane?: string; /** What someone changed of the job, by its columns. */ fields?: string[]; to?: string; note?: string; at?: string | null; is_by_unknown?: boolean; step?: string; text?: string; name?: string; state?: string; slot?: Slot; document?: string };
  made_by: string | null;
  through_claude: boolean;
  made_at: string;
}
export interface Told {
  id: number;
  /** Null when nobody knows the day. */
  day: string | null;
  words: string;
  more?: string;
  look?: Look;
  /** Where the whole line leads. */
  path?: string;
}

/** What happened to a job, from the oldest to the newest, in words. `nameOf` gives "You" for whoever reads it. */
export function storyOf(events: JobEvent[], nameOf: (user: string | null) => string, of?: { job: string; documents: ReadonlySet<string>; changed: Changed[] }): Told[] {
  const imported = events.find(({ action, details }) => action === 'added' && details.lane === 'import');
  const told = events.flatMap((event): (Told & { at: string; place: number })[] => {
    const { id, action, details, made_by, through_claude, made_at } = event;
    const who = through_claude ? 'Claude' : nameOf(made_by);
    const isMine = who === 'You';
    // What came in with the spreadsheet happened before that, and only sending it can have a day.
    const isOld = made_at === imported?.made_at && event !== imported;
    const tell = (words: string, more?: string, look?: Look, at: string | null = isOld ? null : made_at, path?: string) => [{ id, day: at && dayOf(at), words, more, look, path, at: at ?? made_at, place: event === imported ? 1 : 0 }];
    const by = isMine || isOld ? undefined : `By ${who}`;
    const to = details.document && of?.documents.has(details.document) ? `/cvs/${details.document}` : undefined;
    /** What they changed that day has lines of its own, with more to say. */
    const isTold = (is: (one: Changed) => boolean = () => true) => of?.changed.some((one) => one.day === dayOf(made_at) && one.by === (through_claude ? null : made_by) && is(one)) ?? false;
    switch (action) {
      case 'added':
        return tell(imported ? 'Came from the spreadsheet' : made_by ? `Added by ${isMine ? 'you' : who}` : 'Found by the search');
      case 'attached':
        if (through_claude && isTold(({ isNew, document }) => isNew && (details.document ? document?.id === details.document : document?.slot === details.slot))) return [];
        return tell(through_claude ? `Claude drafted ${theSlot(details.slot ?? 'cv')}` : `${who} attached ${details.slot ? theSlot(details.slot) : 'a document'}`, through_claude ? undefined : details.name, undefined, made_at, to);
      case 'document_sent':
        return tell(`Sent ${details.slot ? theSlot(details.slot) : 'a document'}`, [details.name, by].filter(Boolean).join('. '), 'waiting', details.at ?? made_at, to);
      case 'detached':
        return tell(`${who} took ${details.slot ? theSlot(details.slot) : 'a document'} off`, details.name);
      case 'edited':
        if (isTold()) return [];
        return tell(through_claude ? 'Claude drafted the answers' : `${who} edited the drafts`);
      case 'discarded':
        return tell(`${who} threw the drafts away`);
      case 'sent':
        return tell(details.is_by_unknown ? 'Sent' : `Sent by ${isMine ? 'you' : who}`, undefined, 'waiting', details.at === undefined ? made_at : details.at);
      case 'moved': {
        const stage = STAGES[details.to ?? ''];
        if (details.to === 'skipped' && !made_by) return tell('Rejected by the filter', details.note);
        return tell(stage?.label ?? (details.to === 'skipped' ? 'Turned down by us' : 'Back to the new jobs'), [details.note, by].filter(Boolean).join('. ') || undefined, stage?.look);
      }
      case 'done':
        return tell(`Done: ${details.step}`, by);
      case 'changed':
        return tell(`${isMine ? 'You' : who} changed the job`, details.fields && namesOf(details.fields));
      case 'note':
        return tell(details.text ?? '', by);
      case 'person':
        return details.state === 'written' ? tell(`${who} wrote to ${details.name}`) : details.state === 'answered' ? tell(`${details.name} answered`, undefined, 'talking') : [];
      default:
        return [];
    }
  });
  for (const [index, one] of (of?.changed ?? []).entries()) {
    const { at } = one.changes[0];
    // The table's own ids start at 1, so these are below them.
    told.push({ id: -1 - index, day: one.day, ...sayChanged(one, nameOf), path: changePath(of!.job, one), at, place: 0 });
  }
  told.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.place - b.place || a.id - b.id);
  // Each save of the same stretch of work is an event of its own.
  return told.filter(({ words, day, more }, index) => index === 0 || words !== told[index - 1]!.words || day !== told[index - 1]!.day || more !== told[index - 1]!.more).map(({ at: _, place: __, ...one }) => one);
}
