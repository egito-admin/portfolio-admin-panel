import type { Outcome } from '../content/claude.ts';

/** How a request went, in a word or two. */
export const OUTCOME: Record<Outcome, string> = { done: 'Done', partly: 'Partly done', blocked: 'Blocked', question: 'Question' };
export const OutcomeTag = ({ outcome }: { outcome: Outcome }) => <span className={`claude-outcome ${outcome}`}>{OUTCOME[outcome]}</span>;
