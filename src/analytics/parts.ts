/** The pieces that both reports are made of, the visits' and the jobs': cards, menus and the choice of dates. */
import { addDays, type Span } from './explore.ts';
import { day, el, shortDay, type Child } from './dom.ts';

export const card = (title: Child, aside: Child, ...children: Child[]) =>
  el('section', { class: 'card' }, el('header', { class: 'card-head' }, el('h2', {}, title), aside || null), ...children);

export const note = (text: string) => el('p', { class: 'note' }, text);

/** Which menu of a report is open. */
export interface Menus {
  open: string | null;
}

/** A menu that opens under its button and stays open across redraws. */
export function menu(menus: Menus, name: string, summary: Child, panel: () => Child[], className = '') {
  const details = el('details', { class: `menu ${className}`, open: menus.open === name });
  details.append(el('summary', {}, summary), el('div', { class: 'menu-panel' }, ...(menus.open === name ? panel() : [])));
  details.addEventListener('toggle', () => {
    if (details.open) {
      menus.open = name;
      details.querySelector('.menu-panel')!.replaceChildren(...(panel().filter(Boolean) as Node[]));
      details.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (menus.open === name) {
      menus.open = null;
    }
  });
  return details;
}

export interface Period extends Span {
  id: 'all' | 'today' | '7' | '30' | '90';
  label: string;
  /** The chart's button for it. */
  short: string;
}

/**
 * The periods the date menu and the chart both offer. Each one is just the date filter,
 * so picking one filters every number on the page. They count back from today, in the
 * report's zone, since the data runs up to now.
 */
export const periodsUntil = (today: string): Period[] => [
  { id: 'all', label: 'All dates', short: 'All', from: null, to: null },
  { id: 'today', label: 'Today', short: 'Today', from: today, to: today },
  { id: '7', label: 'Last 7 days', short: '7 days', from: addDays(today, -6), to: today },
  { id: '30', label: 'Last 30 days', short: '30 days', from: addDays(today, -29), to: today },
  { id: '90', label: 'Last 90 days', short: '90 days', from: addDays(today, -89), to: today },
];

export const periodIn = (periods: Period[], { from, to }: Span) => periods.find((p) => p.from === from && p.to === to);

/** The date menu. `data` is the first and the last day there's anything on. */
export function datesMenu(menus: Menus, span: Span, data: { first: string | null; last: string | null }, today: string, pick: (span: Span) => void) {
  const { first, last } = data;
  const current = periodIn(periodsUntil(today), span);
  const label = current ? current.label : `${span.from ? shortDay(span.from) : 'Start'} – ${span.to ? shortDay(span.to) : 'end'}`;
  const choose = (from: string | null, to: string | null) => {
    menus.open = null;
    pick({ from, to });
  };

  return menu(menus, 'date', el('span', {}, label, el('span', { class: 'caret', 'aria-hidden': 'true' }, '▾')), () => {
    const rows = periodsUntil(today).map(({ id, label: text, from, to }) => {
      const on = current?.id === id;
      const button = el('button', { type: 'button', class: 'menu-row', 'aria-pressed': String(on) }, el('span', { class: 'menu-check' }, on ? '✓' : ''), text);
      button.addEventListener('click', () => choose(from, to));
      return button;
    });
    const fromInput = el('input', { type: 'date', value: span.from ?? '', min: first ?? undefined, max: last ?? undefined, 'aria-label': 'From' });
    const toInput = el('input', { type: 'date', value: span.to ?? '', min: first ?? undefined, max: last ?? undefined, 'aria-label': 'To' });
    const apply = el('button', { type: 'button', class: 'button primary' }, 'Apply');
    apply.addEventListener('click', () => choose(fromInput.value || null, toInput.value || null));
    return [
      ...rows,
      el('div', { class: 'menu-rule' }),
      el('div', { class: 'menu-custom' }, el('span', { class: 'muted' }, 'Custom range'), el('div', { class: 'menu-dates' }, fromInput, toInput), apply),
      el('p', { class: 'muted small' }, `The data runs from ${first ? day(first) : '?'} to ${last ? day(last) : '?'}.`),
    ];
  }, 'date-menu');
}

/** The reports of the Analytics page, by their address. Each one reads only its own data. */
const REPORTS = { '/analytics': 'Portfolio', '/analytics/jobs': 'Job search' };

/** The links between the reports, for the first row of each one's bar. */
export const reportTabs = (open: keyof typeof REPORTS, ...more: Child[]) =>
  el(
    'div',
    { class: 'reports' },
    el('nav', { class: 'segmented', 'aria-label': 'Reports' }, ...Object.entries(REPORTS).map(([path, name]) => el('a', { href: `#${path}`, ...(path === open && { 'aria-current': 'page' }) }, name))),
    el('span', { class: 'muted small' }, ...more)
  );
