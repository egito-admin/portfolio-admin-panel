/** The stages of an application, in the order it goes through them, and where a person can move it. */
import type { Job } from './stats.ts';

export type Look = 'prep' | 'needs' | 'waiting' | 'talking' | 'interview' | 'won' | 'lost' | 'gone';
export type Group = 'prep' | 'waiting' | 'talking' | 'interview' | 'ended';
interface Stage {
  label: string;
  /** Where there's little room. */
  short?: string;
  look: Look;
  group: Group;
}
/** In the order an application goes through them. */
export const STAGES: Record<string, Stage> = {
  needs: { label: 'Missing something', look: 'needs', group: 'prep' },
  ready: { label: 'Ready to send', look: 'prep', group: 'prep' },
  approved: { label: 'Ready to send', look: 'prep', group: 'prep' },
  waiting: { label: 'Waiting for an answer', short: 'Waiting', look: 'waiting', group: 'waiting' },
  followed_up: { label: 'Followed up', look: 'waiting', group: 'waiting' },
  talking: { label: 'Talking', look: 'talking', group: 'talking' },
  interview: { label: 'Interview scheduled', look: 'interview', group: 'interview' },
  interviewed: { label: 'After the interview', look: 'interview', group: 'interview' },
  hired: { label: 'Hired', look: 'won', group: 'ended' },
  finished: { label: 'Job finished', look: 'won', group: 'ended' },
  rejected: { label: 'Rejected', look: 'lost', group: 'ended' },
  expired: { label: 'Expired', look: 'gone', group: 'ended' },
};
const ORDER = Object.keys(STAGES);
/** `to` is the stage of one that's dropped there. */
export const GROUPS: Record<Group, { label: string; look: Look; to?: string }> = {
  prep: { label: 'To send', look: 'prep', to: 'ready' },
  waiting: { label: 'Waiting', look: 'waiting', to: 'waiting' },
  talking: { label: 'Talking', look: 'talking', to: 'talking' },
  interview: { label: 'Interviews', look: 'interview', to: 'interview' },
  ended: { label: 'Ended', look: 'gone' },
};
export const groups = Object.keys(GROUPS) as Group[];

type Where = Pick<Job, 'is_applied' | 'status'>;
/** Whether it's an application, sent or about to be. The rest are jobs nobody decided about, or turned down. */
export const isApplication = ({ is_applied, status }: Where) => is_applied || (status !== 'new' && status !== 'skipped');
/** One that was sent and is missing something still waits for its answer. */
export const groupOf = ({ is_applied, status }: Where): Group => (is_applied && status === 'needs' ? 'waiting' : STAGES[status]!.group);
/** Sorts by how far along it is. */
export const stageOrder = ({ status }: Where) => String(ORDER.indexOf(status)).padStart(2, '0');
/** Where a person can move it, which is what the database takes too (job_set_status). */
export const stagesFor = ({ is_applied }: Where) => ORDER.filter((stage) => (is_applied ? stage !== 'ready' && stage !== 'approved' : stage === 'needs' || stage === 'ready' || stage === 'expired'));
