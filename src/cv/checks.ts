/**
 * What a CV has to pass before it goes to the site or to an employer, and what's worth a
 * second look. Plain functions with nothing of the panel in them, so the job tool's worker
 * can run the same checks later.
 *
 * They can't tell whether a claim is true. That stays with the person reading it.
 */
import { mentions, wordPattern } from '../content/avoid.ts';
import type { DrawnPage } from './page.ts';
import type { SourceProblem } from './typst.ts';

export interface Check {
  id: string;
  /** "block" stops the CV from going anywhere, "warn" asks for a look. */
  level: 'ok' | 'warn' | 'block';
  label: string;
  found: Finding[];
}

export interface Finding {
  message: string;
  /** 1-based, when it's in the CV's text. */
  line?: number;
}

export interface Rules {
  /** Names that never go out, on a CV or on the site. */
  never: string[];
  companies: Company[];
}

/** A company with words that are left out of what's said about its games, in a CV or in a post. */
export interface Company {
  id: string;
  name: string;
  /** Other ways a text names it, like its tag. */
  aliases: string[];
  words: string[];
  /** Whether it has to approve what a CV says about it, in writing. */
  approves: boolean;
}

const EMPTY_LIST: Finding = { message: 'The list is empty, so nothing was checked. Fill it in with "Words to avoid", below.' };
const NO_NAMES = 'No name that has to stay private';
const NAME = 'Roger Egito';
const UPCOMING = /\b(upcoming|in development|closed beta|unannounced|unreleased)\b/i;

/** Every line where one of the words shows up. */
function findWords(lines: { text: string; line: number }[], words: string[]): Finding[] {
  const patterns = words.filter((word) => word.trim()).map((word) => ({ word: word.trim(), pattern: wordPattern(word) }));
  return lines.flatMap(({ text, line }) => patterns.filter(({ pattern }) => text.search(pattern) >= 0).map(({ word }) => ({ message: `"${word}"`, line })));
}

/** The text's projects and jobs: each from its #project( or #job( line to the next one, or the next heading. */
export function entriesOf(content: string): { text: string; line: number }[][] {
  const entries: { text: string; line: number }[][] = [];
  let open: { text: string; line: number }[] | null = null;
  for (const [index, text] of content.split('\n').entries()) {
    if (/^#(project|job)\(/.test(text)) entries.push((open = []));
    else if (/^=+ /.test(text) || /^#(?!link|game|site|sm|box|emph|strong)/.test(text)) open = null;
    open?.push({ text, line: index + 1 });
  }
  return entries;
}

const isLink = (url: string) => {
  try {
    const { protocol, hostname, pathname } = new URL(url);
    return protocol === 'mailto:' ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(pathname) : ['https:', 'http:'].includes(protocol) && hostname.includes('.');
  } catch {
    return false;
  }
};

const same = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

export function checkCv({ content, problems, page, rules }: { content: string; problems: SourceProblem[]; page: DrawnPage | null; rules: Rules }): Check[] {
  const errors = problems.filter((problem) => problem.severity === 'error');
  const check = (id: string, level: 'warn' | 'block', label: string, found: Finding[]): Check => ({ id, level: found.length ? level : 'ok', label, found });
  const builds = check('builds', 'block', 'The page builds', errors.map((error) => ({ message: error.file === 'layout' ? `In the layout, line ${error.line}: ${error.message}` : error.message, line: error.file === 'main' ? error.line : undefined })));
  // The rest reads the finished page, so there's nothing to say until there is one.
  if (!page) return [errors.length ? builds : { ...builds, level: 'block', found: [{ message: 'The page has not been drawn yet.' }] }];

  const lines = content.split('\n').map((text, index) => ({ text, line: index + 1 }));
  const entries = entriesOf(content);
  const companies = rules.companies
    .filter((company) => company.words.length)
    .map((company) => ({ ...company, lines: entries.filter((entry) => entry.some(({ text }) => mentions(text, company))).flat() }))
    .filter((company) => company.lines.length);
  const upcomingLines = entries.filter((entry) => entry.some(({ text }) => UPCOMING.test(text))).flat();

  const drawn = page.lines.map(same);
  const headings = lines.flatMap(({ text, line }) => (/^= (.+)/.test(text) ? [{ title: text.slice(2).trim(), line }] : []));
  const places = headings.map(({ title }) => drawn.indexOf(same(title)));
  const order: Finding[] = [
    ...(drawn[0] === same(NAME) ? [] : [{ message: `The first thing it says is "${page.lines[0] ?? ''}", not my name.` }]),
    ...headings.flatMap(({ title, line }, index) =>
      places[index] === -1 ? [{ message: `"${title}" can't be read in the page.`, line }] : index > 0 && places[index]! < places[index - 1]! ? [{ message: `"${title}" is read before the section above it.`, line }] : [],
    ),
  ];

  return [
    builds,
    check('pages', 'block', 'It fits on one page', page.pages === 1 ? [] : [{ message: `It takes ${page.pages} pages.` }]),
    check('links', 'block', 'Every link is a real address', page.links.filter((url) => !isLink(url)).map((url) => ({ message: url, line: lines.find(({ text }) => text.includes(url))?.line }))),
    // An empty list finds nothing, which isn't the same as passing.
    // The page is read too: a name can be split over two lines of the text, or come from the layout.
    rules.never.length
      ? check('never', 'block', NO_NAMES, distinct([...findWords(lines, rules.never), ...findWords([{ text: page.lines.join(' '), line: 0 }], rules.never).map(({ message }) => ({ message }))]))
      : check('never', 'warn', NO_NAMES, [EMPTY_LIST]),
    check('order', 'warn', 'A hiring system reads it in order', order),
    ...companies.map(({ id, name, words, lines: about }) => check(`company ${id}`, 'warn', `What it says about ${name} follows its rules`, findWords(about, words))),
    check('shipped', 'warn', '"Shipped" is only for released games', findWords(upcomingLines, ['shipped'])),
    check('dashes', 'warn', 'No long dashes', lines.filter(({ text }) => /[\u2013\u2014]|(?<!-)---?(?!-)/.test(text.replace(/\/\/.*$/, ''))).map(({ line }) => ({ message: 'A long dash', line }))),
  ];
}

/** The page's finding says nothing new when the text already has the word on a line. */
function distinct(found: Finding[]): Finding[] {
  return found.filter((item, index) => found.findIndex((other) => other.message === item.message && (item.line === undefined || other.line === item.line)) === index);
}

export const blocks = (checks: Check[]) => checks.filter((item) => item.level === 'block');
export const warns = (checks: Check[]) => checks.filter((item) => item.level === 'warn');
