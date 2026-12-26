/**
 * Where new jobs come from and which ones count: the settings behind the Jobs page. The reading and the
 * filter are the discover function's, in egito-backend.
 */
import { dayInBrazil } from './times.ts';

/** The kinds of company, each with its own titles. */
export const KINDS = { games: 'Games', ai: 'AI' } as const;
export type Kind = keyof typeof KINDS;
/** Which titles count depends on the kind of company. LinkedIn's alerts and the services have companies that aren't followed too. */
export type AnyKind = Kind | 'other';

export interface Field {
  /** Words of the titles to look at. Every title, when it's empty. */
  titles: string[];
  /** Words of the titles to leave out. */
  not: string[];
  /** Whether to keep close matches that may not be possible from here. */
  unsure: boolean;
}
/** The same as `Rules` in the discover function's filter.ts. */
export interface SearchRules {
  home: string[];
  fields: Record<AnyKind, Field>;
  core: string[];
  senior: string[];
  high: string[];
  years: number;
}

export interface Board {
  id: string;
  system: string;
  slug: string;
  region: string;
  /** The company. */
  name: string;
  field: Kind;
  is_on: boolean;
  /** Its jobs from before it was followed weren't all looked at yet. */
  is_new: boolean;
  read_at: string | null;
  last_error: string | null;
}
/** The emails about new jobs. A script in a Google account of ours sends them. */
export interface Alerts {
  /** Null until it's connected. */
  script_url: string | null;
  send_to: string[];
  /** When someone asked for a test that hasn't gone out yet. */
  test_asked_at: string | null;
  sent_at: string | null;
  /** Why the last one didn't go out. */
  error: string | null;
  /** Whether LinkedIn's own alerts are read from that account. */
  reads_linkedin: boolean;
  linkedin_read_at: string | null;
  linkedin_error: string | null;
  /** Jobs in the last day's emails that couldn't be read. */
  linkedin_unread: number;
}
/** A service that sells job posts, used up to what it gives for free. */
export interface Service {
  via: string;
  has_key: boolean;
  is_on: boolean;
  /** The most jobs it may give in a month. */
  monthly_limit: number;
  /** The last day it was used, and what it gave that month. */
  used_on: string;
  used_month: number;
  read_at: string | null;
  error: string | null;
  /** The searches that were started and aren't collected yet. */
  pending: unknown[];
  /** While it's being read, when to stop waiting for that. */
  busy_until: string | null;
}
/** What it gave this month. The database starts the count again when it's next read. */
export const usedNow = ({ used_on, used_month }: Service) => (used_on.slice(0, 7) === dayInBrazil().slice(0, 7) ? used_month : 0);
export type BoardPlace = Pick<Board, 'system' | 'slug' | 'region'>;

interface System {
  label: string;
  /** Finds the company in the address of a careers page or of one of its jobs. */
  find: (url: URL) => { slug?: string | null; region?: string } | null;
  page: (place: BoardPlace) => string;
}

/** A company in the path, like jobs.example.com/company. */
const inPath = (hosts: Record<string, string>) => ({ hostname, pathname }: URL) => (hostname in hosts ? { slug: pathname.split('/')[1], region: hosts[hostname] } : null);
/** A company in front of the system's own name, like company.example.com. */
const inHost = (domain: string) => ({ hostname }: URL) => (hostname.endsWith(`.${domain}`) ? { slug: hostname.slice(0, -domain.length - 1) } : null);

/** Phenom isn't one to add: its boards are on each company's own address, with nothing to tell them by. */
const SYSTEMS: Record<string, System> = {
  greenhouse: {
    label: 'Greenhouse',
    // A board shown inside a company's own page has its name after "for".
    find: (url) => (/^(job-)?boards(\.eu)?\.greenhouse\.io$/.test(url.hostname) ? { slug: url.searchParams.get('for') ?? url.pathname.split('/')[1] } : null),
    page: ({ slug }) => `https://job-boards.greenhouse.io/${slug}`,
  },
  lever: { label: 'Lever', find: inPath({ 'jobs.lever.co': '', 'jobs.eu.lever.co': 'eu' }), page: ({ slug, region }) => `https://jobs.${region === 'eu' ? 'eu.' : ''}lever.co/${slug}` },
  ashby: { label: 'Ashby', find: inPath({ 'jobs.ashbyhq.com': '' }), page: ({ slug }) => `https://jobs.ashbyhq.com/${slug}` },
  workable: { label: 'Workable', find: inPath({ 'apply.workable.com': '' }), page: ({ slug }) => `https://apply.workable.com/${slug}/` },
  smartrecruiters: { label: 'SmartRecruiters', find: inPath({ 'careers.smartrecruiters.com': '', 'jobs.smartrecruiters.com': '' }), page: ({ slug }) => `https://careers.smartrecruiters.com/${slug}` },
  teamtailor: { label: 'Teamtailor', find: inHost('teamtailor.com'), page: ({ slug }) => `https://${slug.includes('.') ? slug : `${slug}.teamtailor.com`}/jobs` },
  recruitee: { label: 'Recruitee', find: inHost('recruitee.com'), page: ({ slug }) => `https://${slug.includes('.') ? slug : `${slug}.recruitee.com`}/` },
  bamboohr: { label: 'BambooHR', find: inHost('bamboohr.com'), page: ({ slug }) => `https://${slug}.bamboohr.com/careers` },
  breezy: { label: 'Breezy', find: inHost('breezy.hr'), page: ({ slug }) => `https://${slug}.breezy.hr/` },
  phenom: { label: 'Phenom', find: () => null, page: ({ slug }) => `https://${slug}/` },
};
export const READABLE = Object.entries(SYSTEMS).filter(([id]) => id !== 'phenom').map(([, { label }]) => label);
export const systemLabel = ({ system }: BoardPlace) => SYSTEMS[system]?.label ?? system;
export const careersPage = (board: BoardPlace) => SYSTEMS[board.system]?.page(board);

/** Which board an address is from, or null when it's none that can be read. */
export function boardOf(address: string): BoardPlace | null {
  const text = address.trim();
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  if (!url) return null;
  for (const [system, { find }] of Object.entries(SYSTEMS)) {
    const found = find(url);
    // The same letters the database takes.
    if (found?.slug && /^[a-z0-9][a-z0-9._-]{0,99}$/i.test(found.slug)) return { system, slug: found.slug, region: found.region ?? '' };
  }
  return null;
}

export const SHOWN = {
  All: () => true,
  Games: ({ field }: Board) => field === 'games',
  AI: ({ field }: Board) => field === 'ai',
  'Not answering': ({ is_on, last_error }: Board) => is_on && last_error !== null,
  Paused: ({ is_on }: Board) => !is_on,
} satisfies Record<string, (board: Board) => boolean>;
export type Shown = keyof typeof SHOWN;
