/**
 * Claude's news on the board (claudeCards.ts): a few lines on the card of what they're about, or
 * a card of their own. The whole answer opens over the board, with the place to write back.
 */
import { useEffect, useState } from 'react';
import type { Change } from '../api.ts';
import { loadPdfNotes, useHeld, useRequests } from '../claude.ts';
import { claudeFor, claudePath, isAnswered, itemPath, needsYou, subjectOf, textKey, verbOf, type Action, type Subject } from '../content/claude.ts';
import { cardOf, isAsking, isTouched, placeNews, type ClaudeNews, type Shown } from '../content/claudeCards.ts';
import { actionFile, contextCard, editCard, groupChanges } from '../content/groups.ts';
import { pageTitle } from '../content/mdx.ts';
import { pagePath } from '../content/paths.ts';
import { ago } from '../content/time.ts';
import { isReady } from '../jobs/application.ts';
import { cardsOf } from '../jobs/proposals.ts';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { Details } from './ClaudeActions.tsx';
import { Answer, CloseAnswer, TITLE } from './ClaudeAnswer.tsx';
import { useShown } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { Modal } from './Modal.tsx';
import { OutcomeTag } from './OutcomeTag.tsx';
import { Person } from './Person.tsx';

/** Claude's news by card, and the ids of the cards that are there only for them. */
export function useBoardNews() {
  const ws = useWorkspace();
  const requests = useRequests();
  const { shown } = useShown(null);
  const cards = new Set([...groupChanges(ws.changes, (slug) => slug).map(({ id }) => id), ...ws.cvEdits.map(({ id }) => editCard(id)), ...ws.proposals.map(({ id }) => contextCard(id))]);
  const news = placeNews(requests, shown, cards);
  return { shown, news, own: [...news.keys()].filter((id) => !cards.has(id) && news.get(id)!.answers.length > 0) };
}

/** How many changes wait on the board, Claude's own cards too, but not what's in Going live. */
export function useWaiting() {
  const { changes, cvEdits, proposals, jobProposals, applications } = useWorkspace();
  return changes.length + cvEdits.filter((edit) => !edit.goingLiveAt).length + proposals.filter((proposal) => !proposal.going_live_at).length + cardsOf(jobProposals.filter((proposal) => !isReady(proposal))).count + applications.length + useBoardNews().own.length + useHeld().length;
}

export const useNameOf = () => {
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

/** What Claude did besides edits to a text, with what each thing was and is. */
export const DoneList = ({ actions }: { actions: Action[] }) => (
  <ul className="board-done">
    {actions.map((action) => (
      <li key={action.id} data-file={actionFile(action)}>
        <span className={`claude-verb ${action.action}`}>{verbOf(action)}</span>
        <span className="claude-what">
          <Details action={action} />
        </span>
      </li>
    ))}
  </ul>
);

interface NewsProps {
  /** The card's id. */
  card: string;
  news: ClaudeNews | undefined;
  onRead: (request: string) => void;
}

/** Claude's news on the card of anything it changes or proposes. `from` is the request a proposal came from, which can be over by now. */
export function CardNews({ card, subject, from, news, onRead }: NewsProps & { subject: Subject | null; from?: string }) {
  const forWhom = useFor();
  const requests = useRequests();
  const answers = news?.answers ?? [];
  // One line is enough: the next one takes its place once this one is closed.
  const read = answers.find(({ request }) => !needsYou(request));
  const changed = requests.find((request) => isTouched(request, card));
  const request = read?.request ?? changed;
  const isHere = request !== undefined && isTouched(request, card);
  const text = request?.done.find((action) => action.isText && cardOf(subjectOf(action)) === card);
  return (
    <>
      {answers.filter(({ request }) => needsYou(request)).map((one) => (
        <Asking key={one.request.id} one={one} isHere={subject !== null && (subject.documentId ?? null) === one.request.documentId && (subject.game ?? null) === one.request.game} onRead={() => onRead(one.request.id)} />
      ))}
      {request && (
        <div className="board-claude">
          <ClaudeIcon />
          <span>
            {isHere ? (from ? 'Claude proposed this' : 'Claude changed this') : isAnswered(request) ? 'Claude answered' : 'Claude changed nothing here'}, {forWhom(request.askedBy)}. {isAnswered(request) && request.outcome === 'partly' && <OutcomeTag outcome="partly" />}
            {read?.request.repliedAt && 'The answer to it waits to be sent.'}
          </span>
          <span className="board-claude-links">
            {read && (
              <button type="button" className="small ghost" onClick={() => onRead(read.request.id)}>
                {readLabel(read)}
              </button>
            )}
            {isHere && (
              <a className="button small" href={`#${claudePath(request.id)}${text ? `?${textKey(text)}` : ''}`}>
                {from ? 'See the whole request' : 'See what changed'}
              </a>
            )}
          </span>
        </div>
      )}
      {!request && from && (
        <div className="board-claude">
          <ClaudeIcon />
          <span>Claude proposed this for a request.</span>
          <span className="board-claude-links">
            <a className="button small" href={`#${claudePath(from)}`}>
              See the whole request
            </a>
          </span>
        </div>
      )}
      {news && news.undecided.length > 0 && <DoneList actions={news.undecided} />}
    </>
  );
}

/** What the checks found in a PDF that Claude put in review. For one a person put there, they looked at it before. */
export function PdfNotes({ path, cv }: { path: string; cv: NonNullable<Change['cv']> }) {
  const { id, version } = cv;
  const [notes, setNotes] = useState('');
  useEffect(() => {
    let current = true;
    loadPdfNotes(path, { id, version }).then((found) => current && setNotes(found), (failure: Error) => current && setNotes(failure.message));
    return () => {
      current = false;
    };
  }, [path, id, version]);
  return notes && <p className="board-callout warn">Look at this before you approve it: {notes}</p>;
}

/** A card that's there only for an answer about something that has no card. */
export function ClaudeCard({ news, onRead }: Omit<NewsProps, 'card'> & { news: ClaudeNews }) {
  const nameOf = useNameOf();
  const forWhom = useFor();
  const [error, setError] = useState<string | null>(null);
  const { answers } = news;
  const read = answers.find(({ request }) => !needsYou(request));
  const { request } = answers[0]!;
  const title = (request.game ? nameOf(request.game) : request.name) ?? request.instructions;
  const to = request.game ? itemPath({ kind: 'post', item: request.game }) : request.documentId && itemPath({ kind: 'cv', item: request.documentId });
  const at = request.heardAt ?? request.askedAt;
  return (
    <article className={`board-card claude-card${isAsking(news) ? ' asking' : ''}`}>
      <div className="board-card-body">
        <div className="board-card-top">
          <span className="board-label claude">Claude</span>
        </div>
        <h3 className="board-title claude-asked">{to ? <a href={`#${to}`}>{title}</a> : title}</h3>
        {answers.filter(({ request }) => needsYou(request)).map((one) => (
          <Asking key={one.request.id} one={one} isHere onRead={() => onRead(one.request.id)} />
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
        <footer className="board-card-foot">
          <Person user={claudeFor(request.askedBy)} note={`Asked for ${request.fromChat ? 'in a chat ' : ''}${ago(request.askedAt)}`} />
          <span title={new Date(at).toLocaleString()}>{ago(at)}</span>
          {read && (
            <span className="board-chip-end">
              <CloseAnswer {...read} isOnBoard onError={setError} />
            </span>
          )}
        </footer>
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
