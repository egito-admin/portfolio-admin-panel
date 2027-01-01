/**
 * Claude in the panel: what it's called, where one of its requests stands, the links that open
 * it, and a text without what it changed. The panel never talks to Claude. A person sends it a
 * request from their own account, and it saves through the career connector (egito-backend).
 */
import { CONNECTOR_NAME, CONNECTOR_URL, OUTLOOK_NAME } from '../config.ts';
import { answerPath } from '../jobs/route.ts';
import { editsBetween } from './diff.ts';
import { BANNER_PATH, CVS_PATH, EDITORS, gameOf, GAMES_DIR, HERO_PATH, isShared, ORDER_PATH, pagePath, SITE_PATH, TAGS_PATH, THEME_PATH } from './paths.ts';

// ── who made an edit ─────────────────────────────────────────────────────────────────

/**
 * What Claude does for someone is saved as theirs, with a mark. Wherever the panel shows a
 * person, that edit goes by an id of its own, so it gets Claude's name, color and picture.
 */
const FOR = 'claude:';
export const claudeFor = (user: string | null) => `${FOR}${user ?? ''}`;
/** Whose Claude it is, null when that isn't known, or undefined for a person. */
export const askerOf = (id: string | null | undefined): string | null | undefined => (id?.startsWith(FOR) ? id.slice(FOR.length) || null : undefined);
/** Claude at work in an open text, by the name of its "tab" and whoever it's for. */
export const CLAUDE = 'claude';
/** Who saved something, as the panel shows them. */
export const saverOf = ({ updatedBy, throughClaude }: { updatedBy: string | null; throughClaude?: boolean }) => (throughClaude ? claudeFor(updatedBy) : updatedBy);

// ── requests ─────────────────────────────────────────────────────────────────────────

interface Subjects {
  documentId: string;
  game: string;
  /** One of the site's own files. Only an action is about one. */
  path: string;
  /** A file of the career context. */
  contextPath: string;
  jobId: string;
}
/** What a request is about, which is one of these. */
export type Subject = { [Key in keyof Subjects]: Pick<Subjects, Key> & { [Other in Exclude<keyof Subjects, Key>]?: undefined } }[keyof Subjects];

/** How a request went, as Claude says at the end. The last two need the person. */
export type Outcome = 'done' | 'partly' | 'blocked' | 'question';

export interface ClaudeRequest {
  id: string;
  documentId: string | null;
  game: string | null;
  /** The job it's about, whose CV, letter and answers wait with it and not on the Changes page. */
  jobId: string | null;
  /** The one answer to the job's form that it's about, which is all it can save. */
  answerId: string | null;
  /** The file of the career context it's about. */
  contextPath: string | null;
  /** It's to add a job, which it's about once Claude added it. */
  addsJob: boolean;
  /** The CV's or the layout's. */
  name: string | null;
  instructions: string;
  askedBy: string;
  askedAt: string;
  startedAt: string | null;
  /** When Claude was last heard from. */
  heardAt: string | null;
  finishedAt: string | null;
  /** Claude's last answer, and how it went. */
  summary: string | null;
  outcome: Outcome | null;
  /** What the person answered to that, and when. */
  reply: string | null;
  repliedAt: string | null;
  /** How many times it saved. */
  saves: number;
  stoppedAt: string | null;
  /** When what it changed was published, committed or thrown away. */
  settledAt: string | null;
  /** When this person last closed it. */
  dismissedAt: string | null;
  /** What Claude said was left to do, at its last save. */
  leftToDo: string | null;
  /** What it did, oldest first, whatever became of it since. */
  done: Action[];
  /** What it proposed for the career context, oldest first. */
  proposed: Proposed[];
  /** Started by a chat with Claude, and not in the panel. */
  fromChat: boolean;
  /** What it asked to be allowed, oldest first. Only a request from a chat has any. */
  holds: Hold[];
  /** The chat it's worked on in, once the person pasted its link. */
  chatUrl: string | null;
}

/** Something that was said for a request: Claude's answers have an outcome, and the rest is the person's. */
export interface Said {
  outcome: Outcome | null;
  body: string;
  at: string;
}

/** A text that a reply can be about, by the name to pick it by. */
export interface Text {
  kind: 'cv' | 'layout' | 'post' | 'site' | 'answer';
  item: string;
  label: string;
}
const isText = ({ kind, item, action, isGone }: Action) => kind !== 'media' && kind !== 'pdf' && item !== 'background' && action !== 'delete' && !isGone;
/** The texts Claude worked on for a request, once each and by their names now. */
export const textsOf = ({ done }: Pick<ClaudeRequest, 'done'>): Text[] =>
  [...new Map(done.filter(isText).map((action) => [textKey(action), { kind: action.kind as Text['kind'], item: action.item, label: `${kindName(action).replace(/^./, (letter) => letter.toUpperCase())} "${action.name}"` }])).values()];

/** The ones a reply is most likely about: what Claude changed since the person last wrote, or else what it changed last. */
export function lastChanged({ done }: Pick<ClaudeRequest, 'done'>, talk: Said[]): Set<string> {
  const texts = done.filter(isText);
  const wrote = talk.findLast(({ outcome }) => outcome === null)?.at;
  const since = wrote ? texts.filter(({ madeAt }) => time(madeAt) > time(wrote)) : texts;
  return new Set((since.length ? since : texts.slice(-1)).map(textKey));
}

/** Something a request can't do until a person allows it: everything, or deleting or changing one item. */
export interface Hold {
  id: number;
  what: 'changes' | 'delete' | 'layout';
  kind: Action['kind'] | null;
  item: string | null;
  /** What it was called then, or the game's address. */
  name: string | null;
  /** The CVs that used the layout then. */
  affects: string[];
  decidedAt: string | null;
}

/** What still waits for a yes or a no. */
export const waitingHolds = ({ holds, stoppedAt }: Pick<ClaudeRequest, 'holds' | 'stoppedAt'>) => (stoppedAt ? [] : holds.filter(({ decidedAt }) => decidedAt === null));
export const isHeld = (request: Pick<ClaudeRequest, 'holds' | 'stoppedAt'>) => waitingHolds(request).length > 0;

/** A change to the career context that a request proposed, and what became of it. */
export interface Proposed {
  id: string;
  path: string;
  status: 'pending' | 'approved' | 'declined' | 'withdrawn';
  what: 'edit' | 'create' | 'delete';
  updatedAt: string;
}

/** One thing Claude did to a CV, a layout, a game, or the site's settings and pictures. The database writes it down as it happens. */
export interface Action {
  id: number;
  action: 'edit' | 'create' | 'rename' | 'details' | 'layout' | 'delete';
  kind: 'cv' | 'layout' | 'post' | 'site' | 'media' | 'pdf' | 'answer';
  /** The CV's or the layout's id, the id of a job's answer, the game's address, the setting's id, the picture's path among the games', or the PDF's in the repo. */
  item: string;
  /** What it was called then. */
  name: string;
  /** The CVs that used the layout then. */
  affects: string[];
  madeAt: string;
  /** It doesn't wait on the board anymore: published, or taken back. */
  settledAt: string | null;
  revertedAt: string | null;
  revertedBy: string | null;
  /** Its item was deleted for good, so there's nothing to go back to. */
  isGone: boolean;
  /** It changed a text, which can be reverted around what people wrote since. */
  isText: boolean;
  /** Of a cover letter, or a layout for them. Not known once it's deleted for good. */
  purpose: 'cv' | 'letter' | 'email' | 'dm' | null;
  /** Of a CV made for a job, which has no card on the Changes page. */
  forJob: boolean;
  /** The name or the details, as they were and as Claude left them. */
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

const VERB: Record<Action['action'], string> = { edit: 'Edited', create: 'Created', rename: 'Renamed', details: 'Changed details', layout: 'Changed layout', delete: 'Deleted' };
export const verbOf = ({ action, kind }: Pick<Action, 'action' | 'kind'>) => (kind === 'pdf' ? 'Made' : VERB[action]);
const KIND_NAME: Record<Action['kind'], string> = { cv: 'CV', layout: 'layout', post: 'game', site: 'setting', media: 'picture', pdf: 'PDF for the site of', answer: 'answer to' };
/** What it did something to, as said inside a sentence. */
export const kindName = ({ kind, item, purpose }: Pick<Action, 'kind' | 'item' | 'purpose'>) => (kind === 'cv' && purpose === 'letter' ? 'cover letter' : kind === 'cv' && purpose === 'email' ? 'email' : kind === 'cv' && purpose === 'dm' ? 'direct message' : kind === 'media' && item.endsWith('.mp4') ? 'clip' : KIND_NAME[kind]);

/** The settings Claude can change, by the ids it knows them by. The same as claude_path in egito-backend. */
const SETTINGS: Record<string, string> = { background: BANNER_PATH, info: SITE_PATH, colors: THEME_PATH, tags: TAGS_PATH, order: ORDER_PATH, header: HERO_PATH };
/** The repo's file behind an action, or null for a CV, a layout and an answer, which have none. */
export const fileOf = ({ kind, item }: Pick<Action, 'kind' | 'item'>): string | null => (kind === 'post' ? pagePath(item) : kind === 'site' ? (SETTINGS[item] ?? null) : kind === 'media' ? `${GAMES_DIR}/${item}` : kind === 'pdf' ? item : null);
/** What an action was about, apart from anything else: a game and a setting can have the same name. */
export const textKey = ({ kind, item }: Pick<Action, 'kind' | 'item'>) => (kind === 'site' ? `site/${item}` : item);

export function subjectOf(action: Pick<Action, 'kind' | 'item'>): Subject {
  const path = fileOf(action);
  if (path === null) return { documentId: action.item };
  const game = gameOf(path);
  return game ? { game } : { path };
}
/** Where to open what an action was about. */
export function itemPath(action: Pick<Action, 'kind' | 'item'>): string {
  if (action.kind === 'answer') return answerPath(action.item);
  const { documentId, game, path } = subjectOf(action);
  return documentId ? `/cvs/${documentId}` : game ? `/games/${game}` : isShared(path!) ? '/media?shared' : EDITORS[action.kind === 'pdf' ? CVS_PATH : path!]!;
}

const DETAIL: Record<string, string> = { name: 'Name', category_name: 'Type', folder_name: 'Folder', tags: 'Tags', template: 'Template', layout_name: 'Layout', status: 'Status' };
const asWords = (value: unknown) => (Array.isArray(value) ? value.join(', ') : value === true ? 'yes' : value === false ? 'no' : String(value ?? '')) || 'none';
/** A name or details in words, like "Type" with "Designer". */
export const detailsOf = (values: Record<string, unknown> | null | undefined) => Object.entries(values ?? {}).flatMap(([key, value]) => (key in DETAIL ? [{ label: DETAIL[key]!, value: asWords(value) }] : []));

/**
 * Whether its card on the Changes page has to name it, since no text or file there shows it:
 * something new, a name, the details, or a text made for a job.
 */
export const isUndecided = ({ kind, isText, forJob, settledAt, revertedAt }: Action) => settledAt === null && revertedAt === null && (kind === 'cv' || kind === 'layout') && (!isText || forJob);
export const countActions = (count: number) => (count === 0 ? 'Nothing was changed' : `${count} ${count === 1 ? 'change' : 'changes'}`);
/** How much a request did, with what it proposed. What it proposed about a job, like its rating, has a card of its own, so without drafts it only says that. */
export function countDone({ done, proposed, jobId, addsJob }: Pick<ClaudeRequest, 'done' | 'proposed' | 'jobId' | 'addsJob'>): string {
  const added = addsJob && jobId !== null;
  const parts = [...(added ? ['Added the job'] : []), ...(done.length ? [countActions(done.length)] : []), ...(proposed.length ? [`${proposed.length} proposed for the career context`] : [])];
  return parts.length ? parts.join(', ') : jobId !== null ? 'No drafts were changed' : countActions(0);
}
/** Names in a row, quoted since they can have commas of their own. */
export const namesInRow = (names: string[]) => names.map((name) => `"${name}"`).join(', ');
/** Whether its text has a comparison to open. */
export const isCompared = ({ isText, isGone }: Pick<Action, 'isText' | 'isGone'>) => isText && !isGone;
/** Whether it can still be taken back. */
export const isRevertible = ({ revertedAt, isGone }: Action) => revertedAt === null && !isGone;

/** What someone sends along with a request: a text as it is, or an image in base64. */
export interface SentFile {
  name: string;
  type: string;
  content: string;
  /** A picture as the panel uploads one, for Claude to add to the media. `content` is a smaller one to look at. */
  full?: string;
  /** Where a clip waits for Claude, in the bucket for those. It has no content, since Claude can't watch one. */
  object?: string;
}

/**
 * The types of a file that's already in the portfolio's media, sent as a reference to it. Its
 * name is its path as a <Media> tag takes it. A picture comes with a small copy to look at, as a
 * data: address, and a clip with nothing. The connector has the same two (IN_PORTFOLIO in
 * egito-backend's career/requests.ts).
 */
export const IN_PORTFOLIO = { picture: 'portfolio/picture', clip: 'portfolio/clip' };
export const isInPortfolio = ({ type }: Pick<SentFile, 'type'>) => Object.values(IN_PORTFOLIO).includes(type);

/** A CV's PDF that Claude asked to put on the site, which an open panel makes. */
export interface AskedPdf {
  id: string;
  documentId: string;
  /** Which of the site's CVs it replaces, like general, and that one's path. */
  role: string;
  path: string;
  askedAt: string;
  doneAt: string | null;
  /** Why it couldn't be put there. */
  problem: string | null;
  /** What the checks want a person to look at. */
  notes: string;
}

/** One stretch of what Claude did to a text, with nobody else's edits in it. */
export interface ClaudeEdit {
  before: string;
  after: string;
}

/** How long Claude can be silent before the panel stops saying it's at work. */
export const SILENT = 5 * 60_000;
/** How long until the panel says that it's silent, and that Stop unlocks the text sooner. */
export const SLOW = 2 * 60_000;
/** How long a request waits to be opened in Claude before the panel says that it never was. */
export const UNSENT = 15 * 60_000;
/** How long it says so. By then it's one nobody wants anymore. */
export const FORGOTTEN = 24 * 60 * 60_000;

/**
 * waiting: not sent in Claude yet, or the reply to its answer isn't. unopened: Claude never got to it, because it wasn't sent or its
 * chat was closed right away. quiet: it went silent without saying it's done, because it reached
 * its limit or its chat was closed. Claude can't tell, so silence is all there is to go by.
 */
export type Standing = 'waiting' | 'unopened' | 'working' | 'done' | 'quiet' | 'stopped';

type Times = Pick<ClaudeRequest, 'askedAt' | 'startedAt' | 'heardAt' | 'finishedAt' | 'stoppedAt' | 'repliedAt'>;
const time = (at: string | null) => (at ? Date.parse(at) : 0);

export function standingOf({ askedAt, startedAt, heardAt, finishedAt, stoppedAt, repliedAt }: Times, now: number): Standing {
  if (stoppedAt) return 'stopped';
  if (repliedAt && time(repliedAt) > time(heardAt)) return now - time(repliedAt) < UNSENT ? 'waiting' : 'unopened';
  if (finishedAt) return 'done';
  if (!startedAt) return now - Date.parse(askedAt) < UNSENT ? 'waiting' : 'unopened';
  return now - Date.parse(heardAt ?? startedAt) < SILENT ? 'working' : 'quiet';
}

/** Whether it was asked about it, or Claude did something to it on the way. */
export const isAbout = ({ documentId, game, contextPath, done, proposed }: Pick<ClaudeRequest, 'documentId' | 'game' | 'contextPath' | 'done' | 'proposed'>, subject: Subject) =>
  (subject.documentId ? documentId === subject.documentId : subject.game ? game === subject.game : subject.contextPath ? contextPath === subject.contextPath || proposed.some(({ path, status }) => path === subject.contextPath && status === 'pending') : false) ||
  done.map(subjectOf).some((of) => of.documentId === subject.documentId && of.game === subject.game && of.path === subject.path);

/** For how long Claude has said nothing. */
export const silence = ({ startedAt, heardAt }: Pick<ClaudeRequest, 'startedAt' | 'heardAt'>, now: number) => (startedAt ? Math.max(0, now - Date.parse(heardAt ?? startedAt)) : 0);

/** Whether there's an answer to read, which stays there after the person wrote back. */
export const isAnswered = ({ finishedAt, stoppedAt }: Pick<ClaudeRequest, 'finishedAt' | 'stoppedAt'>) => finishedAt !== null && stoppedAt === null;

/** Whether Claude can't go on without the person. */
export const needsYou = ({ outcome, repliedAt }: Pick<ClaudeRequest, 'outcome' | 'repliedAt'>) => (outcome === 'blocked' || outcome === 'question') && repliedAt === null;

/** Whether the person closed it, with nothing new from Claude since. */
export const isClosed = ({ dismissedAt, heardAt, finishedAt }: Pick<ClaudeRequest, 'dismissedAt' | 'heardAt' | 'finishedAt'>) => dismissedAt !== null && time(dismissedAt) >= Math.max(time(heardAt), time(finishedAt));

/**
 * The ones to show over a text, or of all the texts without one, newest first, as they come.
 * Whoever asked sees all of theirs until they're closed, so none just goes away. The others see
 * the ones that touch the text.
 */
export function toShow(requests: ClaudeRequest[], subject: Subject | null, me: string | undefined, now: number): ClaudeRequest[] {
  const about = subject ? requests.filter((request) => isAbout(request, subject)) : requests;
  return about.filter((request) => {
    const standing = standingOf(request, now);
    if (standing === 'working') return true;
    if (isClosed(request)) return false;
    if (request.saves > 0) return true;
    // Asking again takes the place of one that Claude never opened.
    if (standing === 'unopened' && !isAnswered(request)) return now - Date.parse(request.askedAt) < FORGOTTEN && request === about.find((other) => other.askedBy === me && other.documentId === request.documentId && other.game === request.game);
    return standing !== 'stopped' && request.askedBy === me;
  });
}

interface Piece {
  from: number;
  to: number;
  insert: string;
}

/** The edits that turn one text into another, with lines changed one after the other as an edit each. */
const piecesOf = (before: string, after: string): Piece[] =>
  editsBetween(before, after).flatMap(({ from, to, insert }) => {
    const [old, now] = [before.slice(from, to).split('\n'), insert.split('\n')];
    if (old.length !== now.length) return [{ from, to, insert }];
    let at = from;
    return old.flatMap((line, index) => {
      const start = at;
      at += line.length + 1;
      return line === now[index] ? [] : [{ from: start, to: start + line.length, insert: now[index]! }];
    });
  });

/** Whether an edit changed any of a piece. Next to it doesn't count, unless the piece is only a place. */
const meets = (piece: Piece, other: Piece) =>
  piece.from === piece.to ? other.from <= piece.from && other.to >= piece.to : other.from < piece.to && other.to > piece.from;

/** Something Claude wrote that someone changed since, as both have it, in whole lines. */
export interface Kept {
  claude: string;
  now: string;
}

const linesAt = (text: string, from: number, to: number) => {
  const end = text.indexOf('\n', to);
  return text.slice(text.lastIndexOf('\n', from - 1) + 1, end < 0 ? undefined : end).trim();
};
const grown = (edits: Piece[]) => edits.reduce((all, { from, to, insert }) => all + insert.length - (to - from), 0);

/**
 * The text as it would be if Claude hadn't touched it. What people wrote, before and after,
 * stays. So does a piece of Claude's that someone changed since, which `kept` tells about.
 */
export function undoClaude(text: string, edits: ClaudeEdit[]): { text: string; kept: Kept[] } {
  const kept: Kept[] = [];
  const undone = edits.reduceRight((now, { before, after }) => {
    const since = piecesOf(after, now);
    const undone = piecesOf(after, before).filter((piece) => {
      const met = since.filter((edit) => meets(piece, edit));
      // Taken out by someone already, so nothing of Claude's is left there.
      const isOut = met.some((edit) => edit.from <= piece.from && edit.to >= piece.to && (edit.insert === '' || (edit.from === piece.from && edit.to === piece.to && edit.insert === piece.insert)));
      if (met.length && !isOut) {
        const [from, to] = [Math.min(piece.from, ...met.map((edit) => edit.from)), Math.max(piece.to, ...met.map((edit) => edit.to))];
        const start = from + grown(since.filter((edit) => !met.includes(edit) && edit.to <= from));
        const end = to + grown(since.filter((edit) => met.includes(edit) || edit.to <= to));
        const both = { claude: linesAt(after, from, to), now: linesAt(now, start, end) };
        if (!kept.some((other) => other.claude === both.claude && other.now === both.now)) kept.push(both);
      }
      return !met.length;
    });
    // None of them touch, so in order they make the text anew from Claude's version.
    let [made, at] = ['', 0];
    for (const { from, to, insert } of [...since, ...undone].sort((a, b) => a.from - b.from || a.to - b.to)) {
      made += after.slice(at, from) + insert;
      at = to;
    }
    return made + after.slice(at);
  }, text);
  return { text: undone, kept };
}

/** What Claude did for a request, and everything it ever did. */
export const claudePath = (id: string) => `/claude/${id}`;
/** With the item whose text to show, when it isn't the first. */
export function claudeRoute(hash: string): { id: string; item: string | null } | null {
  const [, id, item] = /^\/claude\/([0-9a-f-]{36})(?:\?([a-z0-9/-]+))?$/.exec(hash) ?? [];
  return id ? { id, item: item ?? null } : null;
}
export const CLAUDE_HISTORY = '/claude';

// ── opening Claude ───────────────────────────────────────────────────────────────────

/** What goes in Claude's message box. The link holds nothing else about the CV or the person. */
export const requestText = (id: string) => `Use my "${CONNECTOR_NAME}" connector to open the request ${id} from my portfolio admin panel, and do what it asks.`;

export type ClaudeApp = 'desktop' | 'web';
/** What goes in the chat it was worked on in, where Claude knows the rest. The texts can have changed since. */
export const replyText = (id: string, words: string) => `${words}\n\n(My reply to the request ${id} in my portfolio admin panel. Open it again with open_request before you change anything, since the texts there may have changed.)`;

/** The address of a chat from what someone pasted, in the one form the database takes, or null when it isn't one. */
export function chatUrlOf(pasted: string): string | null {
  const id = /^https:\/\/claude\.ai\/chat\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:[/?#]|$)/i.exec(pasted.trim())?.[1];
  return id ? `https://claude.ai/chat/${id.toLowerCase()}` : null;
}
/** Opens a chat that exists. Nothing can be typed in there from a link (support.claude.com/en/articles/14729294). */
export const sameChatLink = (app: ClaudeApp, url: string) => (app === 'desktop' ? url.replace('https:', 'claude:') : url);

/** A new chat with this in its message box, for the person to send. */
export const textLink = (app: ClaudeApp, text: string) => `${app === 'desktop' ? 'claude://claude.ai/new' : 'https://claude.ai/new'}?q=${encodeURIComponent(text)}`;
export const chatLink = (app: ClaudeApp, id: string) => textLink(app, requestText(id));
/** Asks for the stars of so many of the jobs without any. The connector says how to go about it. */
export const rateText = (many: number, unrated: number) =>
  `Use my "${CONNECTOR_NAME}" connector to rate ${many >= unrated ? `all ${unrated} jobs` : many === 1 ? '1 of the jobs' : `${many} of the jobs`} in my portfolio admin panel that have no stars yet.`;

/** Asks for a message about an application, for a person to send: a follow-up, or a note to someone there. */
export const messageText = (job: string, to: { id: string; name: string } | null) =>
  `Use my "${CONNECTOR_NAME}" connector to write ${to ? `a note to ${to.name} (person ${to.id}) about` : 'a follow-up for'} the application ${job} in my portfolio admin panel.`;

/** Asks for an email of the library as a draft in Outlook. The connector turns away any style, so its look is only what these tags have. */
export const outlookText = (id: string) =>
  `Read the email ${id} with read_item (kind cv) from my "${CONNECTOR_NAME}" connector. Then put it in my Outlook as a new draft with my "${OUTLOOK_NAME}" connector, and don't send it. Take To, Cc and the subject from the lines on top. The body is what's under them, word for word, as HTML with only p, br, strong, em, ul, li and a tags and no style attributes: each paragraph in a p, **these marks** as strong, *these* as em, [words](address) as links, lines that start with a dash as a list, and the lines of the signature in one p with br between them. Don't put the Attachments line or any HTML of your own in it. When it's done, tell me what's attached in the library, since I add those files to the draft myself.`;

/**
 * Claude's settings with the connector's name and address filled in. A link can't fill in the
 * client ID (claude.com/docs/connectors/custom/add-unlisted), so the panel shows it to copy.
 */
export const CONNECT_LINK = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(CONNECTOR_NAME)}&connectorUrl=${encodeURIComponent(CONNECTOR_URL)}`;
