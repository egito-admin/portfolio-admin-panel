/**
 * Claude in the panel: what it's called, where one of its requests stands, the links that open
 * it, and a text without what it changed. The panel never talks to Claude. A person sends it a
 * request from their own account, and it saves through the career connector (egito-backend).
 */
import { CONNECTOR_NAME, CONNECTOR_URL } from '../config.ts';
import { editsBetween } from './diff.ts';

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

/** What a request is about: a CV, or a game's page. */
export type Subject = { documentId: string; game?: undefined } | { game: string; documentId?: undefined };

export interface ClaudeRequest {
  id: string;
  documentId: string | null;
  game: string | null;
  instructions: string;
  askedBy: string;
  askedAt: string;
  startedAt: string | null;
  /** When Claude was last heard from. */
  heardAt: string | null;
  finishedAt: string | null;
  /** What Claude said it did. */
  summary: string | null;
  /** How many times it saved. */
  saves: number;
  stoppedAt: string | null;
}

/** What someone sends along with a request: a text as it is, or an image in base64. */
export interface SentFile {
  name: string;
  type: string;
  content: string;
}

/**
 * The types of a file that's already in the portfolio's media, sent as a reference to it. Its
 * name is its path as a <Media> tag takes it. A picture comes with a small copy to look at, as a
 * data: address, and a clip with nothing. The connector has the same two (IN_PORTFOLIO in
 * egito-backend's career/requests.ts).
 */
export const IN_PORTFOLIO = { picture: 'portfolio/picture', clip: 'portfolio/clip' };
export const isInPortfolio = ({ type }: SentFile) => Object.values(IN_PORTFOLIO).includes(type);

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
 * waiting: not sent in Claude yet. unopened: Claude never got to it, because it wasn't sent or its
 * chat was closed right away. quiet: it went silent without saying it's done, because it reached
 * its limit or its chat was closed. Claude can't tell, so silence is all there is to go by.
 */
export type Standing = 'waiting' | 'unopened' | 'working' | 'done' | 'quiet' | 'stopped';

export function standingOf({ askedAt, startedAt, heardAt, finishedAt, stoppedAt }: Pick<ClaudeRequest, 'askedAt' | 'startedAt' | 'heardAt' | 'finishedAt' | 'stoppedAt'>, now: number): Standing {
  if (stoppedAt) return 'stopped';
  if (finishedAt) return 'done';
  if (!startedAt) return now - Date.parse(askedAt) < UNSENT ? 'waiting' : 'unopened';
  return now - Date.parse(heardAt ?? startedAt) < SILENT ? 'working' : 'quiet';
}

export const isAbout = (request: ClaudeRequest, { documentId, game }: Subject) => (documentId ? request.documentId === documentId : request.game === game);

/** For how long Claude has said nothing. */
export const silence = ({ startedAt, heardAt }: Pick<ClaudeRequest, 'startedAt' | 'heardAt'>, now: number) => (startedAt ? Math.max(0, now - Date.parse(heardAt ?? startedAt)) : 0);

/**
 * The ones to show over a text, newest first, as they come. Whoever asked sees all of theirs until
 * they're closed, so none just goes away. The others see the ones that touch the text.
 */
export function toShow(requests: ClaudeRequest[], subject: Subject, me: string | undefined, now: number): ClaudeRequest[] {
  const about = requests.filter((request) => isAbout(request, subject));
  const mine = about.filter(({ askedBy }) => askedBy === me);
  return about.filter((request) => {
    const standing = standingOf(request, now);
    if (standing === 'working' || request.saves > 0) return true;
    // Asking again takes the place of one that Claude never opened.
    if (standing === 'unopened') return request === mine[0] && now - Date.parse(request.askedAt) < FORGOTTEN;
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

/**
 * The text as it would be if Claude hadn't touched it. What people wrote, before and after,
 * stays. So does a piece of Claude's that someone changed since, or already took out.
 */
export function withoutClaude(text: string, edits: ClaudeEdit[]): string {
  return edits.reduceRight((now, { before, after }) => {
    const since = piecesOf(after, now);
    const undone = piecesOf(after, before).filter((piece) => !since.some((edit) => meets(piece, edit)));
    // None of them touch, so in order they make the text anew from Claude's version.
    let [made, at] = ['', 0];
    for (const { from, to, insert } of [...since, ...undone].sort((a, b) => a.from - b.from || a.to - b.to)) {
      made += after.slice(at, from) + insert;
      at = to;
    }
    return made + after.slice(at);
  }, text);
}

export const claudePath = (id: string) => `/claude/${id}`;
export const claudeRoute = (hash: string) => /^\/claude\/([0-9a-f-]{36})$/.exec(hash)?.[1] ?? null;

// ── opening Claude ───────────────────────────────────────────────────────────────────

/** What goes in Claude's message box. The link holds nothing else about the CV or the person. */
export const requestText = (id: string) => `Use my "${CONNECTOR_NAME}" connector to open the request ${id} from my portfolio admin panel, and do what it asks.`;

export type ClaudeApp = 'desktop' | 'web';
/** A new chat with the request in its message box, for the person to send. */
export const chatLink = (app: ClaudeApp, id: string) => `${app === 'desktop' ? 'claude://claude.ai/new' : 'https://claude.ai/new'}?q=${encodeURIComponent(requestText(id))}`;

/**
 * Claude's settings with the connector's name and address filled in. A link can't fill in the
 * client ID (claude.com/docs/connectors/custom/add-unlisted), so the panel shows it to copy.
 */
export const CONNECT_LINK = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(CONNECTOR_NAME)}&connectorUrl=${encodeURIComponent(CONNECTOR_URL)}`;
