/**
 * The spreadsheet the applications were kept in before, read from its CSV. Nothing of it is saved until
 * someone looked at every row. What's in it is private, so this only knows its columns and its words.
 */
import { parseCsv } from '../analytics/csv.ts';
import { STAGES } from './stages.ts';
import type { Job } from './stats.ts';

/** A row as job_import takes it. */
export interface SheetRow {
  company: string;
  title: string;
  status: string;
  is_sent: boolean;
  sent_on: string | null;
  posted_on: string | null;
  url: string | null;
  description: string;
  blockers: string[];
  is_mine: boolean;
  reason: string;
  note: string;
  helper: string | null;
  is_paid: boolean;
  /** One that's in the panel already and wasn't sent there. */
  job: string | null;
}
/** A row as it was read. */
export interface ReadRow extends Pick<SheetRow, 'company' | 'title' | 'status' | 'sent_on' | 'posted_on' | 'url' | 'description' | 'blockers' | 'is_mine' | 'note' | 'job'> {
  /** Its line in the file, to find it there. */
  line: number;
  was_paid: boolean;
  /** Why it's left out unless someone says otherwise. */
  skip: 'twice' | 'here' | null;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const COLUMNS = { paid: /^pago/, status: /^status/, company: /^empresa/, title: /^cargo/, posted: /^criacao/, sent: /^aplicacao/, asks: /^requerimentos/, obstacles: /^impedimentos/, links: /^links?/ };
type ColumnOf = Record<keyof typeof COLUMNS, number>;

/** The sheet's words for a stage, the first that fits. */
const WORDS: [RegExp, string][] = [
  [/follow ?up/, 'followed_up'],
  [/^aguardando/, 'waiting'],
  [/^em conversa/, 'talking'],
  [/^entrevista/, 'interview'],
  [/^pos.?entrevista/, 'interviewed'],
  [/^encerrado ap|^at work/, 'hired'],
  [/^trabalho concluido/, 'finished'],
  [/^encerrado rp/, 'rejected'],
  [/^expirado/, 'expired'],
  [/^documentacao/, 'needs'],
  [/^sem requisitos/, 'skipped'],
  [/^para analise|^preenchimento/, 'ready'],
];
/** Where a row can go, with what the job wasn't right for. */
export const SHEET_STAGES: Record<string, string> = { ...Object.fromEntries(Object.entries(STAGES).filter(([stage]) => stage !== 'approved').map(([stage, { label }]) => [stage, label])), rejected: 'Rejected by them', skipped: 'Rejected by us' };

/** Only gets a stage after it was sent. One that expired could be either. */
const isSentStage = (status: string) => !['ready', 'needs', 'expired', 'skipped'].includes(status);
export const isSentRow = ({ status, sent_on }: Pick<ReadRow, 'status' | 'sent_on'>, isExpiredSent: boolean) => sent_on !== null || isSentStage(status) || (status === 'expired' && isExpiredSent);

/** From dd/mm/yy, or null when it isn't a day. */
export function readDay(text: string): string | null {
  const [, day, month, year] = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(text.trim()) ?? [];
  if (!day || !month || !year) return null;
  const iso = `${year.length === 2 ? `20${year}` : year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return Number.isNaN(Date.parse(iso)) || new Date(iso).toISOString().slice(0, 10) !== iso ? null : iso;
}

/** What says how someone got to a post, and nothing about which post it is. */
const TRACKING = /^(utm_\w+|trackingid|refid|ebp|trk\w*|rcm|lipi|midtoken|midsig|otptoken|fbclid|gclid|alternatechannel|recommendedflavor|pagenum|position)$/i;
export function cleanLink(link: string): string {
  const at = new URL(link);
  if (/(^|\.)linkedin\./.test(at.hostname) && at.pathname.startsWith('/jobs/view/')) at.search = '';
  for (const name of [...at.searchParams.keys()]) if (TRACKING.test(name)) at.searchParams.delete(name);
  return at.href;
}
const sameLink = (link: string) => cleanLink(link).replace(/^https?:\/\/(www\.)?/, '').replace(/[/#]+$/, '');

const LONG = 200;
/** "Done by" someone by name, which says that nobody has to be paid for it. */
const DONE_BY = /\(\s*feito pel[oa][^)]*\)/i;

/** Reads the rows with something in them. Throws when it isn't that sheet. */
export function readSheet(csv: string, jobs: Pick<Job, 'id' | 'url' | 'company' | 'title' | 'is_applied'>[]): ReadRow[] {
  const table = parseCsv(csv);
  const findColumns = (cells: string[]) => Object.fromEntries(Object.entries(COLUMNS).map(([name, words]) => [name, cells.findIndex((cell) => words.test(plain(cell)))])) as ColumnOf;
  const top = table.findIndex((cells) => {
    const { company, title, status } = findColumns(cells);
    return company >= 0 && title >= 0 && status >= 0;
  });
  if (top < 0) throw new Error("This isn't the applications sheet. It needs the columns Status, Empresa and Cargo.");
  const columns = findColumns(table[top]!);

  const byLink = new Map(jobs.flatMap((job) => (job.url ? [[sameLink(job.url), job] as const] : [])));
  const nameOf = (company: string, title: string) => `${plain(company)}|${plain(title)}`;
  const byName = new Map(jobs.map((job) => [nameOf(job.company, job.title), job]));
  /** What earlier rows took. */
  const links = new Set<string>();
  const names = new Set<string>();
  const taken = new Set<string>();

  return table.slice(top + 1).flatMap((cells, index): ReadRow[] => {
    const cell = (name: keyof ColumnOf) => (cells[columns[name]] ?? '').trim();
    const [company, title] = [cell('company').slice(0, 120), cell('title').slice(0, 200)];
    // Rows that wait for something to be typed have only a status.
    if (!company && !title) return [];
    const status = WORDS.find(([words]) => words.test(plain(cell('status'))))?.[1] ?? 'ready';
    const sent_on = readDay(cell('sent'));

    const found = cell('links').match(/https?:\/\/[^\s,;]+/g)?.filter((link) => URL.canParse(link)) ?? [];
    const others = cell('links').replace(/https?:\/\/[^\s,;]+/g, ' ').trim();
    let url = found[0] ? cleanLink(found[0]) : null;
    const same = url && sameLink(url);
    const name = nameOf(company, title);
    const isTwice = !!title && names.has(name) && (same === null || links.has(same));
    const here = isTwice ? undefined : ((same && byLink.get(same)) || (title && byName.get(name))) || undefined;
    // Two different jobs can't have one link.
    if (same && links.has(same)) url = null;
    if (same) links.add(same);
    names.add(name);
    const isFree = here && !taken.has(here.id);
    if (here) taken.add(here.id);

    const obstacles = cell('obstacles');
    const lines = obstacles.replace(DONE_BY, '').split('\n').map((line) => line.trim()).filter((line) => /[\p{L}\p{N}]/u.test(line));
    const notes = [/[\p{L}\p{N}]/u.test(others) && `In the sheet's link: ${others}`, ...found.slice(1).map((link) => `Another link: ${cleanLink(link)}`)].filter(Boolean);
    return [
      {
        line: top + index + 2, company, title, url, sent_on, posted_on: readDay(cell('posted')),
        // Something that was sent can't have been turned down by us.
        status: status === 'skipped' && sent_on ? 'rejected' : status === 'ready' && sent_on ? 'waiting' : status,
        description: [cell('asks'), ...lines.filter((line) => line.length > LONG)].filter(Boolean).join('\n\n'),
        blockers: lines.filter((line) => line.length <= LONG),
        is_mine: DONE_BY.test(obstacles),
        was_paid: /^(true|sim|yes|x)$/i.test(cell('paid')),
        note: notes.join('\n').slice(0, 1000),
        job: isFree && !here.is_applied ? here.id : null,
        skip: isTwice ? 'twice' : here && (here.is_applied || !isFree) ? 'here' : null,
      },
    ];
  });
}

/** Whose work it was: the Owner's own, or a helper's who was or wasn't paid. */
export type Who = 'mine' | 'owed' | 'paid';
/** What's saved of a row. */
export function rowToSave({ line: _, was_paid: __, skip: ___, ...row }: ReadRow, who: Who, helper: string | null, isExpiredSent: boolean): SheetRow {
  const is_sent = isSentRow(row, isExpiredSent);
  return { ...row, is_sent, is_mine: row.is_mine && who === 'mine', helper: who === 'mine' ? null : helper, is_paid: who === 'paid', reason: row.status === 'skipped' ? row.blockers.join(', ').slice(0, 1000) || "Didn't have what it asks for" : '' };
}
/** Unchecked in the sheet means that the helper is owed, once it was sent. */
export const whoOf = (row: ReadRow, helper: string | null, isExpiredSent: boolean): Who => (row.is_mine || row.was_paid || !helper || !isSentRow(row, isExpiredSent) ? 'mine' : 'owed');
