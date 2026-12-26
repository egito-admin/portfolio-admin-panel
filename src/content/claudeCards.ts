/**
 * Where on the board Claude's news goes: on the card of what it's about, or on a card of its own
 * when that has none, like an answer about something nobody changed.
 */
import { isAnswered, isHeld, isUndecided, needsYou, subjectOf, type Action, type ClaudeRequest, type Standing, type Subject } from './claude.ts';
import { contextCard, editCard, groupOf } from './groups.ts';

export interface Shown {
  request: ClaudeRequest;
  standing: Standing;
}

/** What one card has to say about Claude. */
export interface ClaudeNews {
  /** Answers and leftovers nobody closed yet, the ones that need the person first, then the newest. */
  answers: Shown[];
  /** What Claude did besides edits to its text, which is reviewed with the card, oldest first. */
  undecided: Action[];
}

/** The card of a CV, a layout, a game or one of the site's files, whether it's on the board or not. */
export const cardOf = ({ documentId, game, path }: Subject) => (documentId ? editCard(documentId) : game ? `game:${game}` : groupOf(path!));
const askedAbout = ({ documentId, game }: ClaudeRequest): Subject | null => (documentId ? { documentId } : game ? { game } : null);

/** What Claude did to a card's document besides edits to its text, still to be published, oldest first. */
export const undecidedOn = (requests: ClaudeRequest[], card: string): Action[] =>
  requests.flatMap(({ done }) => done.filter((action) => isUndecided(action) && cardOf(subjectOf(action)) === card)).sort((a, b) => a.id - b.id);

/** Whether Claude changed what the card is about, and not only talked about it. */
export const isTouched = ({ done, proposed }: Pick<ClaudeRequest, 'done' | 'proposed'>, card: string) => done.some((action) => action.revertedAt === null && cardOf(subjectOf(action)) === card) || proposed.some(({ id }) => contextCard(id) === card);

/** Whether an answer is worth a card of its own. What was changed and then reviewed needs nobody anymore. */
const isWorthACard = ({ request, standing }: Shown) => needsYou(request) || (request.done.length === 0 && request.proposed.length === 0) || (request.done.some(({ settledAt, revertedAt }) => settledAt === null && revertedAt === null) && standing !== 'waiting') || request.outcome === 'partly';

/**
 * The news of each card, by the card's id. `cards` are the ones on the board. An id that isn't
 * among them is a card that only Claude's news needs.
 */
export function placeNews(requests: ClaudeRequest[], shown: Shown[], cards: ReadonlySet<string>): Map<string, ClaudeNews> {
  const placed = new Map<string, ClaudeNews>();
  const at = (card: string) => placed.get(card) ?? placed.set(card, { answers: [], undecided: [] }).get(card)!;
  for (const request of requests) for (const action of request.done.filter(isUndecided)) at(cardOf(subjectOf(action))).undecided.push(action);
  for (const news of placed.values()) news.undecided.sort((a, b) => a.id - b.id);
  for (const one of shown) {
    const { request, standing } = one;
    if (standing === 'working' || (standing === 'waiting' && !isAnswered(request))) continue;
    // It didn't stop halfway: it waits for a yes, which has a card of its own.
    if (isHeld(request) && !isAnswered(request)) continue;
    const subject = askedAbout(request);
    const about = subject && cardOf(subject);
    const touched = request.done.map((action) => cardOf(subjectOf(action))).reverse();
    const near = [...(about ? [about] : []), ...touched, ...request.proposed.map(({ id }) => contextCard(id)).reverse()];
    const card = near.find((id) => cards.has(id)) ?? near.find((id) => placed.has(id)) ?? (isWorthACard(one) ? (about ?? `claude:${request.id}`) : null);
    if (card) at(card).answers.push(one);
  }
  for (const news of placed.values()) news.answers.sort((a, b) => Number(needsYou(b.request)) - Number(needsYou(a.request)));
  return placed;
}

/** Whether a card has something Claude can't go on without. */
export const isAsking = (news: ClaudeNews | undefined) => news !== undefined && news.answers.some(({ request }) => needsYou(request));
