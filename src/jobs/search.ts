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
  /** Added by itself, because it had a job that matched. */
  is_auto: boolean;
  read_at: string | null;
  last_error: string | null;
}
/** The emails about new jobs with 4 or 5 stars. A script in a Google account of ours sends them. */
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
/** The Claude task that rates new jobs by itself. The database starts it a few minutes after they're found. */
export interface Rater {
  /** Null until it's connected. */
  fire_url: string | null;
  started_at: string | null;
  /** Why the last run didn't start. */
  error: string | null;
}
/** A service that sells job posts, used up to what it gives for free, or a job site with a free feed. */
export interface Service {
  via: string;
  has_key: boolean;
  is_on: boolean;
  /** The most jobs it may give in a month. Null for a site, which has no limit and needs no key. */
  monthly_limit: number | null;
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
  /** What the address of a job's form adds to the one of its post. Some have the form on the post itself, with no address of its own. */
  form?: string;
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
    form: '#application-form',
  },
  lever: { label: 'Lever', find: inPath({ 'jobs.lever.co': '', 'jobs.eu.lever.co': 'eu' }), page: ({ slug, region }) => `https://jobs.${region === 'eu' ? 'eu.' : ''}lever.co/${slug}`, form: '/apply' },
  ashby: { label: 'Ashby', find: inPath({ 'jobs.ashbyhq.com': '' }), page: ({ slug }) => `https://jobs.ashbyhq.com/${slug}`, form: '/application' },
  workable: { label: 'Workable', find: inPath({ 'apply.workable.com': '' }), page: ({ slug }) => `https://apply.workable.com/${slug}/`, form: '/apply' },
  smartrecruiters: { label: 'SmartRecruiters', find: inPath({ 'careers.smartrecruiters.com': '', 'jobs.smartrecruiters.com': '' }), page: ({ slug }) => `https://careers.smartrecruiters.com/${slug}`, form: '?oga=true' },
  teamtailor: { label: 'Teamtailor', find: inHost('teamtailor.com'), page: ({ slug }) => `https://${slug.includes('.') ? slug : `${slug}.teamtailor.com`}/jobs`, form: '/applications/new' },
  recruitee: { label: 'Recruitee', find: inHost('recruitee.com'), page: ({ slug }) => `https://${slug.includes('.') ? slug : `${slug}.recruitee.com`}/`, form: '/c/new' },
  bamboohr: { label: 'BambooHR', find: inHost('bamboohr.com'), page: ({ slug }) => `https://${slug}.bamboohr.com/careers` },
  breezy: { label: 'Breezy', find: inHost('breezy.hr'), page: ({ slug }) => `https://${slug}.breezy.hr/`, form: '/apply' },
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

/** A job, as far as finding its form goes. `system` is what its studio posts on, and `board` its name there. */
export interface Posted {
  url: string | null;
  system: string | null;
  board: string | null;
  finds: { via: string; url: string | null }[];
}
/** Where to apply for a job: its form, or its post when the form has no address that's known. The studio's own post goes first. */
export function applyAt({ url, system, board, finds }: Posted): { url: string; isForm: boolean } | null {
  const posts = [...finds.filter(({ via }) => via === 'studios').map((find) => find.url), url].filter((one) => one !== null);
  for (const post of posts) {
    // A studio with a site of its own shows Greenhouse's form in it, by an id in the address. The form has a page too.
    const id = system === 'greenhouse' && board && URL.parse(post)?.searchParams.get('gh_jid');
    if (id && !boardOf(post)) return { url: `https://job-boards.greenhouse.io/embed/job_app?${new URLSearchParams({ for: board, token: id })}`, isForm: true };
    // A studio's own address doesn't say which system is behind it, but its board does.
    const form = SYSTEMS[boardOf(post)?.system ?? (post === url ? system : null) ?? '']?.form;
    // Greenhouse's form is only on its own pages.
    if (!form || (form.startsWith('#') && !boardOf(post))) continue;
    const at = new URL(post);
    if (form.startsWith('#')) at.hash = form;
    else if (form.startsWith('?')) at.search = form;
    else if (!at.pathname.endsWith(form)) at.pathname = at.pathname.replace(/\/$/, '') + form;
    return { url: at.href, isForm: true };
  }
  return posts[0] ? { url: posts[0], isForm: false } : null;
}

export const SHOWN = {
  All: () => true,
  Games: ({ field }: Board) => field === 'games',
  AI: ({ field }: Board) => field === 'ai',
  'Added by itself': ({ is_auto }: Board) => is_auto,
  'Not answering': ({ is_on, last_error }: Board) => is_on && last_error !== null,
  Paused: ({ is_on }: Board) => !is_on,
} satisfies Record<string, (board: Board) => boolean>;
export type Shown = keyof typeof SHOWN;
