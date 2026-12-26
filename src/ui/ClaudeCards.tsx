/**
 * Claude's news on the board (claudeCards.ts): a few lines on the card of what they're about, or
 * a card of their own. The whole answer opens over the board, with the place to write back.
 */
import { useState, type ReactNode } from 'react';
import { useRequests } from '../claude.ts';
import { claudeFor, claudePath, isAnswered, itemPath, kindName, needsYou, subjectOf, verbOf, type Action, type Subject } from '../content/claude.ts';
import { isAsking, isTouched, placeNews, type ClaudeNews, type Shown } from '../content/claudeCards.ts';
import { contextCard, editCard, groupChanges } from '../content/groups.ts';
import { pageTitle } from '../content/mdx.ts';
import { pagePath } from '../content/paths.ts';
import { ago } from '../content/time.ts';
import { useRevert } from '../useRevert.tsx';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { Details, useKeep } from './ClaudeActions.tsx';
import { Answer, CloseAnswer, OutcomeTag, TITLE } from './ClaudeAnswer.tsx';
import { useClaudeWorksOn, useShown } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { Modal } from './Modal.tsx';
import { Person } from './Person.tsx';

/** Claude's news by card, and the ids of the cards that are there only for them. */
export function useBoardNews() {
  const ws = useWorkspace();
  const requests = useRequests();
  const { shown } = useShown(null);
  const cards = new Set([...groupChanges(ws.changes, (slug) => slug).map(({ id }) => id), ...ws.cvEdits.map(({ id }) => editCard(id)), ...ws.proposals.map(({ id }) => contextCard(id))]);
  const news = placeNews(requests, shown, cards);
  return { shown, news, own: [...news.keys()].filter((id) => !cards.has(id)) };
}

/** How many changes wait on the board, Claude's own cards too. */
export function useWaiting() {
  const { changes, cvEdits, proposals } = useWorkspace();
  return changes.length + cvEdits.length + proposals.length + useBoardNews().own.length;
}

const useNameOf = () => {
  const { textOf, branchText } = useWorkspace();
  return (slug: string) => pageTitle(textOf(pagePath(slug)) ?? branchText(pagePath(slug)) ?? '') ?? slug;
};

/** Who Claude did it for, as the end of a sentence. */
const useFor = () => {
  const { me, nameOf } = useWho();
  return (user: string) => (user === me ? 'for you' : `for ${nameOf(user)}`);
};

/** What to press to read an answer, by what it is. */
const readLabel = ({ request }: Shown) => (needsYou(request) ? 'Answer' : request.repliedAt ? 'Send it' : isAnswered(request) ? 'Read its answer' : 'See more');

/** A question, or what keeps Claude from going on, in a few lines. */
function Asking({ one, isHere, onRead }: { one: Shown; /** Whether it's about the card it's on. */ isHere: boolean; onRead: () => void }) {
  const { me } = useWho();
  const forWhom = useFor();
  const { request } = one;
  return (
    <div className="board-asking">
      <p>
        <ClaudeIcon />
        <strong>
          {TITLE[request.outcome!]}
          {!isHere && request.name && ` in ${request.name}`}
          {request.askedBy !== me && `, ${forWhom(request.askedBy)}`}
        </strong>
      </p>
      <p className="board-asking-words">{request.summary}</p>
      <button type="button" className="small" onClick={onRead}>
        {request.askedBy === me ? readLabel(one) : 'Read it'}
      </button>
    </div>
  );
}

/** What Claude did without a review, to keep or revert. */
function Undecided({ actions, footer }: { actions: Action[]; /** Of a card of its own, where this is the main step. */ footer?: ReactNode }) {
  const { dialog, busy, error, revert } = useRevert();
  const { stay, ...keeping } = useKeep();
  const isWorking = useClaudeWorksOn([subjectOf(actions[0]!)]);
  const isBusy = busy || keeping.busy || isWorking;
  const many = actions.length > 1 ? ` all ${actions.length}` : '';
  return (
    <div className="board-undecided">
      {dialog}
      <ul>
        {actions.map((action) => (
          <li key={action.id}>
            <span className={`claude-verb ${action.action}`}>{verbOf(action)}</span>
            <span className="claude-what">
              <Details action={action} />
            </span>
          </li>
        ))}
      </ul>
      {footer}
      {isWorking && <p className="hint">Claude is still working here. You can decide once it's done.</p>}
      <div className="board-actions">
        <button type="button" className={footer ? 'primary small' : 'small'} disabled={isBusy} title="It stays as Claude left it, and doesn't wait here anymore" onClick={() => stay(actions)}>
          Keep{many}
        </button>
        <button type="button" className="ghost small danger board-discard" disabled={isBusy} title="It goes back to how it was before Claude" onClick={() => void revert(actions)}>
          {busy ? 'Reverting…' : `Revert${many}`}
        </button>
      </div>
      {(error ?? keeping.error) && <p className="error">{error ?? keeping.error}</p>}
    </div>
  );
}

interface NewsProps {
  /** The card's id. */
  card: string;
  news: ClaudeNews | undefined;
  onRead: (request: string) => void;
}

/** Claude's news on the card of a CV, a layout or a game. */
export function CardNews({ card, subject, news, onRead }: NewsProps & { subject: Subject }) {
  const forWhom = useFor();
  const requests = useRequests();
  const answers = news?.answers ?? [];
  // One line is enough: the next one takes its place once this one is closed.
  const read = answers.find(({ request }) => !needsYou(request));
  const changed = requests.find((request) => isTouched(request, card));
  const request = read?.request ?? changed;
  const isHere = request !== undefined && isTouched(request, card);
  return (
    <>
      {answers.filter(({ request }) => needsYou(request)).map((one) => (
        <Asking key={one.request.id} one={one} isHere={(subject.documentId ?? null) === one.request.documentId && (subject.game ?? null) === one.request.game} onRead={() => onRead(one.request.id)} />
      ))}
      {request && (
        <div className="board-claude">
          <ClaudeIcon />
          <span>
            {isHere ? 'Claude changed this' : isAnswered(request) ? 'Claude answered' : 'Claude changed nothing here'}, {forWhom(request.askedBy)}. {isAnswered(request) && request.outcome === 'partly' && <OutcomeTag outcome="partly" />}
            {read?.request.repliedAt && 'The answer to it waits to be sent.'}
          </span>
          <span className="board-claude-links">
            {read && (
              <button type="button" className="small ghost" onClick={() => onRead(read.request.id)}>
                {readLabel(read)}
              </button>
            )}
            {isHere && (
              <a className="button small" href={`#${claudePath(request.id)}?${subject.documentId ?? subject.game}`}>
                See what changed
              </a>
            )}
          </span>
        </div>
      )}
      {news && news.undecided.length > 0 && <Undecided actions={news.undecided} />}
    </>
  );
}

/** A card that's there only for Claude's news: something it created, renamed or deleted, or an answer about what has no card. */
export function ClaudeCard({ news, onRead }: Omit<NewsProps, 'card'> & { news: ClaudeNews }) {
  const nameOf = useNameOf();
  const forWhom = useFor();
  const requests = useRequests();
  const [error, setError] = useState<string | null>(null);
  const { answers, undecided } = news;
  const last = undecided.at(-1);
  const read = answers.find(({ request }) => !needsYou(request));
  const { request } = answers[0] ?? { request: requests.find(({ done }) => done.some(({ id }) => id === last!.id))! };
  const label = last ? kindName(last) : request.game ? 'game' : 'Claude';
  const title = last ? ((last.after as { name?: string } | null)?.name ?? last.name) : request.game ? nameOf(request.game) : request.name;
  const to = last ? (last.isGone ? null : itemPath(last)) : request.game ? itemPath({ kind: 'post', item: request.game }) : request.documentId && itemPath({ kind: 'cv', item: request.documentId });
  const at = last?.madeAt ?? request.heardAt ?? request.askedAt;
  const footer = (
    <footer className="board-card-foot">
      <Person user={claudeFor(request.askedBy)} note={`Asked for ${ago(request.askedAt)}`} />
      <span title={new Date(at).toLocaleString()}>{ago(at)}</span>
      {undecided.length === 0 && read && (
        <span className="board-chip-end">
          <CloseAnswer {...read} isOnBoard onError={setError} />
        </span>
      )}
    </footer>
  );
  return (
    <article className={`board-card claude-card${isAsking(news) ? ' asking' : ''}`}>
      <div className="board-card-body">
        <div className="board-card-top">
          <span className="board-label claude">{label}</span>
        </div>
        <h3 className="board-title">{to ? <a href={`#${to}`}>{title ?? 'A request'}</a> : (title ?? 'A request')}</h3>
        {answers.filter(({ request }) => needsYou(request)).map((one) => (
          <Asking key={one.request.id} one={one} isHere={!last || last.item === one.request.documentId} onRead={() => onRead(one.request.id)} />
        ))}
        {read && (
          <div className="board-claude">
            <ClaudeIcon />
            <span>
              {read.request.repliedAt ? 'The answer to Claude waits to be sent' : isAnswered(read.request) ? TITLE[read.request.outcome ?? 'done'] : read.standing === 'unopened' ? 'Claude never opened the request' : 'Claude stopped before it finished'}, {forWhom(read.request.askedBy)}.
            </span>
            <button type="button" className="small ghost" onClick={() => onRead(read.request.id)}>
              {readLabel(read)}
            </button>
          </div>
        )}
        {undecided.length > 0 ? <Undecided actions={undecided} footer={footer} /> : footer}
        {error && <p className="error">{error}</p>}
      </div>
    </article>
  );
}

/** The whole answer, over the board. It goes away by itself once the answer is closed. */
export function AnswerDialog({ one, onClose }: { one: Shown | undefined; onClose: () => void }) {
  if (!one) return null;
  return (
    <Modal title="From Claude" wide onClose={onClose}>
      <Answer request={one.request} standing={one.standing} isAll isNamed />
      <div className="row modal-actions">
        <button type="button" onClick={onClose}>
          Back to the board
        </button>
      </div>
    </Modal>
  );
}
