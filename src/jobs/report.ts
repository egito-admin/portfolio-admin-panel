/**
 * The job report: how many jobs were found, matched, applied to and rejected, by whom, and which
 * sources they came from. Laid out like the visits' report (src/analytics), with its styles, charts
 * and tables, and drawn from scratch on each change for the same reasons. The counting is in
 * stats.ts. Who got paid for helping isn't here.
 */
import { legend, rankList, stackedColumns } from '../analytics/charts.ts';
import { reportConfig } from '../analytics/config.ts';
import { day, el, hideTip, number, percent, segmented, shortDay, tip, type Child } from '../analytics/dom.ts';
import { clock } from '../analytics/explore.ts';
import { card, datesMenu, note, periodIn, periodsUntil, reportTabs, type Menus } from '../analytics/parts.ts';
import { table, type SortState } from '../analytics/table.ts';
import {
  compare, COUNTS, counts, DIMENSIONS, entriesOf, filterEntries, isAnswered, noFilters, OUTCOMES, outcomeOf, outcomes, sharesOf, slicesOf, sum,
  type Compared, type Count, type Dimension, type Entry, type Filters, type Job, type MissCount, type Outcome,
} from './stats.ts';

export interface JobData {
  jobs: Job[];
  misses: MissCount[];
  /** Everyone's name, by user. */
  names: Map<string, string>;
}

const TZ = reportConfig.timeZone;
const TABS = { overview: 'Overview', sources: 'Sources', jobs: 'Jobs' } as const;
type Tab = keyof typeof TABS;
/** The outcomes each count can have. */
const SHOWN: Record<Count, Outcome[]> = { found: outcomes, matched: ['applied', 'rejected', 'open'], applied: ['applied'], rejected: ['rejected'] };
const DASH = '-';

const named = (kinds: Outcome[]) => Object.fromEntries(kinds.map((kind) => [kind, OUTCOMES[kind]])) as Record<Outcome, string>;
const jobsWord = (count: number) => (count === 1 ? 'job' : 'jobs');
/** "40 min", "5 h" or "3 days". */
const wait = (hours: number) => (hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} days`);

/** Puts the report in a shadow root. Returns how to read the jobs again, and how to close it. */
export function openJobReport(shadow: ShadowRoot, load: () => Promise<JobData>): { refresh: () => void; close: () => void } {
  let names = new Map<string, string>();
  let entries: Entry[] = [];
  let filters: Filters = noFilters();
  let tab: Tab = 'overview';
  let count: Count = 'matched';
  let compared: 'source' | 'site' = 'source';
  const cardTabs: Record<string, Dimension> = {};
  const sorts: Record<string, SortState> = {};
  const expanded = new Set<string>();
  const menus: Menus = { open: null };
  const closing = new AbortController();

  const status = el('p', { class: 'status', 'aria-live': 'polite' }, 'Reading the jobs…');
  const controls = el('div', { class: 'controls' });
  const tabRow = el('nav', { class: 'tabs', role: 'tablist', 'aria-label': 'Views' });
  const chips = el('div', { class: 'chips', hidden: true });
  const search = el('input', { type: 'search', placeholder: 'Search titles, companies, places…' });
  const main = el('div', { class: 'main' });
  const app = el(
    'div',
    { class: 'app waiting' },
    el(
      'header',
      { class: 'topbar' },
      el('div', { class: 'topbar-row' }, reportTabs('/analytics/jobs', el('a', { href: '#/jobs' }, 'Go to the Jobs page'), ` · ${TZ}`), controls),
      el('div', { class: 'topbar-row' }, tabRow, el('label', { class: 'search' }, el('span', { class: 'visually-hidden' }, 'Search'), search)),
      chips
    ),
    status,
    main
  );
  const root = el('div', { class: 'report' }, app);

  const today = () => clock(new Date(), TZ).date;
  const set = (work: () => void) => () => (work(), draw());
  const button = (attributes: Record<string, string>, work: () => void, ...children: Child[]) => {
    const node = el('button', { type: 'button', ...attributes }, ...children);
    node.addEventListener('click', set(work));
    return node;
  };
  const toggle = (dimension: Dimension, value: string) => {
    const now = filters.values[dimension] ?? [];
    filters = { ...filters, values: { ...filters.values, [dimension]: now.includes(value) ? now.filter((one) => one !== value) : [...now, value] } };
  };
  const span = (from: string | null, to: string | null) => void (filters = { ...filters, from, to });

  function draw() {
    hideTip();
    const rows = filterEntries(entries, filters);
    const counted = rows.filter((entry) => counts(count, entry));
    controls.replaceChildren(datesMenu(menus, filters, { first: entries[0]?.day ?? null, last: entries.at(-1)?.day ?? null }, today(), ({ from, to }) => set(() => span(from, to))()));
    tabRow.replaceChildren(...(Object.keys(TABS) as Tab[]).map((id) => button({ role: 'tab', class: 'tab', 'aria-selected': String(tab === id) }, () => (tab = id), TABS[id])));
    drawChips();
    main.replaceChildren(numbers(rows), ...(tab === 'overview' ? [chart(counted), cards()] : tab === 'sources' ? [sources(rows)] : [list(counted)]));
  }

  function drawChips() {
    const chip = (text: string, remove: () => void) => button({ class: 'chip', 'aria-label': `Remove ${text}` }, remove, text, el('span', { class: 'chip-x', 'aria-hidden': 'true' }, '✕'));
    const clearSearch = () => {
      search.value = '';
      filters = { ...filters, search: '' };
    };
    const all = [
      ...(filters.from || filters.to ? [chip(`Dates ${filters.from ? day(filters.from) : 'start'} – ${filters.to ? day(filters.to) : 'end'}`, () => span(null, null))] : []),
      ...(Object.entries(filters.values) as [Dimension, string[]][]).flatMap(([dimension, values]) => values.map((value) => chip(`${DIMENSIONS[dimension]}: ${value}`, () => toggle(dimension, value)))),
      ...(filters.search ? [chip(`Search “${filters.search}”`, clearSearch)] : []),
    ];
    if (all.length) all.push(button({ class: 'link small' }, () => ((search.value = ''), (filters = noFilters())), 'Reset'));
    chips.replaceChildren(...all);
    chips.hidden = !all.length;
  }

  /** The strip of numbers, which chooses what everything under it counts. */
  function numbers(rows: Entry[]) {
    const of = (id: Count) => rows.filter((entry) => counts(id, entry));
    const total = Object.fromEntries((Object.keys(COUNTS) as Count[]).map((id) => [id, sum(of(id))])) as Record<Count, number>;
    const people = (id: Count) => sharesOf(of(id), 'person').map(({ value, jobs }) => `${value} ${number(jobs)}`).join(' · ');
    const answered = of('applied').filter(({ job }) => isAnswered(job!)).length;
    const stat = (id: Count, sub: string, hint: string) => button({ class: 'stat', 'aria-pressed': String(count === id), title: hint }, () => (count = id), el('span', { class: 'stat-label' }, COUNTS[id]), el('strong', { class: 'stat-value' }, number(total[id])), sub ? el('span', { class: 'stat-sub' }, sub) : null);
    return el(
      'section',
      { class: 'card hero' },
      el(
        'div',
        { class: 'stats' },
        stat('found', 'every new post read', "Every new post the sources had. One that didn't match counts once for each source that had it."),
        stat('matched', total.found ? `${percent(total.matched / total.found)} of what was found` : '', 'The ones that passed the filter, or that someone added'),
        stat('applied', people('applied'), 'By the day it was sent'),
        stat('rejected', people('rejected'), 'By the day someone here or the filter rejected it'),
        el('div', { class: 'stat', title: 'Applications that the company answered, even with a no' }, el('span', { class: 'stat-label' }, 'Answered'), el('strong', { class: 'stat-value' }, number(answered)), total.applied ? el('span', { class: 'stat-sub' }, `${percent(answered / total.applied)} of the applied`) : null)
      )
    );
  }

  function chart(rows: Entry[]) {
    const { slices, granularity } = slicesOf(rows, filters);
    const shown = SHOWN[count];
    const periods = periodsUntil(today());
    const isPicked = ({ from, to }: { from: string; to: string }) => filters.from === from && filters.to === to;
    return el(
      'section',
      { class: 'card hero' },
      el(
        'div',
        { class: 'chart-bar' },
        shown.length > 1 ? legend(named(shown)) : el('span', { class: 'muted small' }, `${COUNTS[count]} per ${granularity}`),
        segmented('Period', periods.filter(({ id }) => id !== '90').map(({ id, short }) => [id, short] as [string, string]), periodIn(periods, filters)?.id ?? '', (id) => set(() => {
          const { from, to } = periods.find((period) => period.id === id)!;
          span(from, to);
        })())
      ),
      rows.length
        ? stackedColumns({
            columns: slices.map((slice) => ({ label: granularity === 'month' ? slice.key.slice(0, 7) : shortDay(slice.from), title: slice.from === slice.to ? day(slice.from) : `${day(slice.from)} – ${day(slice.to)}`, values: slice.byKind, selected: isPicked(slice) })),
            show: shown,
            names: OUTCOMES,
            unit: 'jobs',
            height: 280,
            ariaLabel: `${COUNTS[count]} jobs per ${granularity}`,
            onClick: (at) => set(() => (isPicked(slices[at]!) ? span(null, null) : span(slices[at]!.from, slices[at]!.to)))(),
          })
        : el('p', { class: 'empty' }, 'Nothing with these filters.'),
      note(`Click a column to keep only that ${granularity}, and again to let go.`)
    );
  }

  /** A card with small tabs, counting what the strip of numbers has picked. Its rows filter the page. */
  function shares(options: [Dimension, string][]) {
    const name = options[0]![0];
    const dimension = cardTabs[name] ?? name;
    const id = `${count}:${dimension}`;
    const rows = filterEntries(entries, filters, dimension).filter((entry) => counts(count, entry));
    const all = sharesOf(rows, dimension);
    const shown = expanded.has(id) ? all : all.slice(0, 9);
    const total = sum(rows);
    return card(
      el('div', { class: 'card-tabs', role: 'tablist' }, ...options.map(([value, label]) => button({ role: 'tab', 'aria-selected': String(value === dimension) }, () => (cardTabs[name] = value), label))),
      null,
      all.length
        ? rankList({
            head: [DIMENSIONS[dimension], COUNTS[count]],
            names: OUTCOMES,
            rows: shown.map(({ value, jobs, byKind }) => ({ value, label: value, amount: jobs, byKind, selected: filters.values[dimension]?.includes(value) ?? false, note: `${percent(jobs / total)} of the ${number(total)} counted` })),
            format: number,
            onPick: (value) => set(() => toggle(dimension, value))(),
          })
        : el('p', { class: 'empty' }, dimension === 'person' ? 'Pick Applied or Rejected above to see who.' : dimension === 'reason' ? 'Pick Found above to see why the others didn’t match.' : 'Nothing with these filters.'),
      all.length > shown.length ? button({ class: 'more' }, () => void expanded.add(id), `Show all ${all.length}`) : null
    );
  }

  const cards = () =>
    el(
      'div',
      { class: 'cards' },
      shares([['source', 'Sources'], ['site', 'Sites']]),
      shares([['role', 'Roles'], ['kind', 'Kinds of company'], ['company', 'Companies']]),
      shares([['person', 'Who'], ['reach', 'Eligibility']]),
      shares([['reason', 'Why they didn’t match']])
    );

  const sorted = (name: string, fallback: SortState) => ({ sort: sorts[name] ?? fallback, onSort: (sort: SortState) => set(() => void (sorts[name] = sort))() });

  function sources(rows: Entry[]) {
    const share = (part: number, whole: number) => (whole ? `${number(part)} (${percent(part / whole)})` : DASH);
    return card(
      'Which sources are worth it',
      segmented('Compare', [['source', 'Who found it'], ['site', 'Where it was']], compared, (by) => set(() => (compared = by))()),
      table<Compared>({
        label: 'Sources side by side',
        ...sorted('sources', { key: 'matched', descending: true }),
        rows: compare(rows, compared),
        columns: [
          { key: 'value', label: compared === 'source' ? 'Source' : 'Site', sort: (row) => row.value, cell: (row) => button({ class: 'link' }, () => toggle(compared, row.value), row.value) },
          { key: 'found', label: 'Found', numeric: true, sort: (row) => row.found, cell: (row) => number(row.found) },
          { key: 'matched', label: 'Matched', numeric: true, sort: (row) => row.matched, cell: (row) => share(row.matched, row.found), hint: 'How many passed the filter, and their part of what it found' },
          { key: 'only', label: 'Only here', numeric: true, sort: (row) => row.only, cell: (row) => share(row.only, row.matched), hint: 'Matches that no other source had. Without this source, they would be missed.' },
          { key: 'first', label: 'Here first', numeric: true, sort: (row) => row.first, cell: (row) => number(row.first), hint: 'Matches that others had too, later' },
          { key: 'late', label: 'Here later', numeric: true, sort: (row) => row.late, cell: (row) => (row.hoursLate === null ? number(row.late) : `${number(row.late)}, ${wait(row.hoursLate)} later`), hint: 'Matches that another one had first, and how much later this one had them, for the job in the middle' },
          { key: 'applied', label: 'Applied', numeric: true, sort: (row) => row.applied, cell: (row) => number(row.applied) },
          { key: 'rejected', label: 'Rejected', numeric: true, sort: (row) => row.rejected, cell: (row) => number(row.rejected) },
          { key: 'answered', label: 'Answered', numeric: true, sort: (row) => row.answered, cell: (row) => number(row.answered) },
        ],
        empty: 'Nothing with these filters.',
      }),
      note('A job that several of them had counts for each one, so the rows add up to more than the total. The services only look for titles that fit, so a bigger part of what they find matches. For a fair comparison, pick dates from when all of them were on. The same job under another title or company name counts as two.')
    );
  }

  function list(rows: Entry[]) {
    const known = rows.filter((entry) => entry.job);
    const missed = sum(rows) - known.length;
    const by = ({ job }: Entry) => names.get(job!.applied_by ?? job!.rejected_by ?? '') ?? '';
    return card(
      `${COUNTS[count]}: ${number(known.length)} ${jobsWord(known.length)}`,
      null,
      table<Entry>({
        label: `${COUNTS[count]} jobs`,
        ...sorted('jobs', { key: 'day', descending: true }),
        rows: known,
        limit: 50,
        expanded: expanded.has('jobs'),
        onExpand: set(() => void expanded.add('jobs')),
        columns: [
          { key: 'day', label: 'Date', sort: (entry) => entry.day, cell: (entry) => shortDay(entry.day) },
          { key: 'title', label: 'Job', sort: ({ job }) => job!.title, cell: ({ job }) => (job!.url ? el('a', { href: job!.url, target: '_blank', rel: 'noopener noreferrer' }, job!.title) : job!.title) },
          { key: 'company', label: 'Company', sort: ({ job }) => job!.company, cell: ({ job }) => job!.company },
          { key: 'source', label: 'Found on', sort: ({ values }) => values.source!.join(', '), cell: ({ values }) => values.source!.join(', ') },
          { key: 'outcome', label: 'Now', sort: ({ outcome }) => OUTCOMES[outcome], cell: ({ job, outcome }) => el('span', { class: 'kind-tag' }, el('span', { class: `key key-box kind-${outcomeOf(job!)}` }), OUTCOMES[outcome]) },
          { key: 'person', label: 'Who', sort: by, cell: by },
        ],
        empty: 'Nothing with these filters.',
      }),
      missed ? note(`${number(missed)} more didn’t match. The Jobs page has them, under "Didn't match".`) : null
    );
  }

  const refresh = () =>
    void load().then(
      (data) => {
        if (closing.signal.aborted) return;
        names = data.names;
        entries = entriesOf(data.jobs, data.misses, (user) => names.get(user) || 'Someone who left', TZ);
        status.textContent = '';
        app.classList.remove('waiting');
        draw();
      },
      (problem: Error) => void (status.textContent = `${problem.message}${app.classList.contains('waiting') ? '' : ' Showing what was read before.'}`)
    );

  let typing: ReturnType<typeof setTimeout> | undefined;
  search.addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(set(() => void (filters = { ...filters, search: search.value })), 150);
  });
  // A click on something that was just redrawn isn't on the page anymore, so it can't say where it was.
  document.addEventListener('click', (event) => {
    const target = event.composedPath()[0] as Element;
    if (menus.open && target.isConnected && !target.closest('details.menu')) set(() => (menus.open = null))();
  }, { signal: closing.signal });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menus.open) set(() => (menus.open = null))();
  }, { signal: closing.signal });

  shadow.append(root, tip);
  refresh();
  return {
    refresh,
    close() {
      closing.abort();
      clearTimeout(typing);
      hideTip();
      root.remove();
      tip.remove();
    },
  };
}
