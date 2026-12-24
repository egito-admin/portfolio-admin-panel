/**
 * Marks a page drawn twice, before and after (Compare.tsx), in the browser: reads each
 * side's text in blocks the way it shows, asks compare.ts what changed, and colors those
 * words with the CSS Custom Highlight API. A highlight colors a range of text without
 * adding anything to the page, so the drawn page and React's own nodes stay as they were.
 * https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API
 */
import { quoteOf, textChanges, type Edit, type Place, type Span } from '../content/compare.ts';
import { blink, type ListedChange } from './ChangeList.tsx';

const GONE = 'compare-gone';
const NEW = 'compare-new';
/** The one picked in the list of changes, for a moment. */
const PICKED = 'compare-picked';

/** The highlights' colors. They go in the write-up's frame and in each shadow root, which style their own text. */
export const MARK_CSS = `
::highlight(${GONE}) { background-color: rgb(255 107 107 / 0.4); color: inherit; }
::highlight(${NEW}) { background-color: rgb(66 190 101 / 0.4); color: inherit; }
::highlight(${PICKED}) { background-color: rgb(120 169 255 / 0.85); color: #000; }`;

/** A block of text as it reads on the page: a paragraph, a heading, a list item, a table cell. */
interface Unit {
  nodes: Text[];
  /** The nodes' text, with `gap` between each two. */
  text: string;
  gap: string;
  /** The heading it's under, or its own words when it's one. */
  under?: string;
}

/** What isn't the page's own text: code, and the note where a picture is missing. */
const SKIP = 'style, script, noscript, template, .missing';

/** The nearest element that isn't laid out inline: the block a piece of text reads in. */
function blockOf(text: Text): Element | null {
  for (let element = text.parentElement; element; element = element.parentElement) {
    const view = element.ownerDocument.defaultView;
    const display = view?.getComputedStyle(element).display ?? 'block';
    if (display !== 'inline' && display !== 'contents') return element;
  }
  return null;
}

/** The visible text in a part of the page, in blocks, in reading order. */
function unitsIn(part: ParentNode): Unit[] {
  const doc = part.ownerDocument ?? (part as Document);
  const walker = doc.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  const units = new Map<Element, Unit>();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const parent = text.parentElement;
    if (!parent || !text.data.trim() || parent.closest(SKIP) || !parent.checkVisibility()) continue;
    const block = blockOf(text);
    if (!block) continue;
    const unit = units.get(block) ?? { nodes: [], text: '', gap: '' };
    unit.nodes.push(text);
    unit.text += text.data;
    units.set(block, unit);
  }
  let under: string | undefined;
  for (const [block, unit] of units) {
    if (block.closest('h1, h2, h3, h4')) under = unit.text.replace(/\s+/g, ' ').trim();
    unit.under = under;
  }
  return [...units.values()];
}

/**
 * A drawn CV's text, as one block: its lines are only where the words happened to fit, so a
 * word that moved to the next line didn't change.
 */
export function unitOfLines(page: ParentNode): Unit[] {
  const nodes = [...page.querySelectorAll('.tsel')].flatMap((line) => (line.firstChild?.nodeType === Node.TEXT_NODE ? [line.firstChild as Text] : []));
  return nodes.length ? [{ nodes, text: nodes.map((node) => node.data).join(' '), gap: ' ' }] : [];
}

/** The same lines, each on its own, for two different CVs (phraseChanges). */
export const unitPerLine = (page: ParentNode): Unit[] => unitOfLines(page).flatMap(({ nodes }) => nodes.map((node) => ({ nodes: [node], text: node.data, gap: '' })));

/** The ranges for a unit's spans, one per text node they touch, so none runs across another block. */
function rangesFor(unit: Unit, spans: Span[]): Range[] {
  const ranges: Range[] = [];
  for (const [start, end] of spans) {
    let at = 0;
    for (const node of unit.nodes) {
      const from = Math.max(start, at);
      const to = Math.min(end, at + node.data.length);
      if (from < to) {
        const range = node.ownerDocument.createRange();
        range.setStart(node, from - at);
        range.setEnd(node, to - at);
        ranges.push(range);
      }
      at += node.data.length + unit.gap.length;
    }
  }
  return ranges;
}

/**
 * Scrolls the box a drawn page is in (.preview-box) until a part of the page is in its middle. The
 * page can be in a frame of its own, drawn smaller than it is.
 */
function centerOn(node: Node, rect: DOMRect) {
  const frame = node.ownerDocument === document ? null : (node.ownerDocument!.defaultView!.frameElement as HTMLElement);
  const root = node.getRootNode();
  const holder = frame ?? (root instanceof ShadowRoot ? root.host : node.parentElement);
  const box = holder?.closest('.preview-box');
  if (!box) return;
  const outer = frame?.getBoundingClientRect();
  const scale = frame && outer ? outer.width / frame.offsetWidth : 1;
  const middle = (outer?.top ?? 0) + (rect.top + Math.min(rect.height / 2, box.clientHeight / 2 / scale - 16)) * scale;
  box.scrollTo({ top: box.scrollTop + middle - box.getBoundingClientRect().top - box.clientHeight / 2, behavior: 'smooth' });
  // On a phone the sides are one above the other, so the one asked for last is brought in.
  box.closest('.compare-side')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/** Where a change is on a side: its words, or the letters around where they'd be. */
function rangesAt(places: Place[], units: Unit[]): Range[] {
  const words = places.flatMap((place) => rangesFor(units[place.unit], place.spans));
  if (words.length || !places.length) return words;
  const [{ unit, at }] = places;
  return rangesFor(units[unit], [[Math.max(0, at - 2), at + 2]]);
}

let unpick = () => {};
/** Shows a change on both sides, the new one last, and colors its words for a moment. */
function showEdit({ before, after }: Edit, a: Unit[], b: Unit[]) {
  unpick();
  const sides = [{ places: before, units: a }, { places: after, units: b }];
  if (!after.some(({ spans }) => spans.length)) sides.reverse();
  const picked = new Map<Window & typeof globalThis, Range[]>();
  for (const { places, units } of sides) {
    const ranges = rangesAt(places, units);
    if (!ranges.length) continue;
    centerOn(ranges[0].startContainer, ranges[0].getBoundingClientRect());
    if (!places.some(({ spans }) => spans.length)) continue;
    const view = ranges[0].startContainer.ownerDocument!.defaultView as Window & typeof globalThis;
    picked.set(view, [...(picked.get(view) ?? []), ...ranges]);
  }
  for (const [view, ranges] of picked) {
    const highlight = new view.Highlight(...ranges);
    highlight.priority = 1;
    view.CSS.highlights.set(PICKED, highlight);
  }
  const timer = setTimeout(() => unpick(), 2500);
  unpick = () => {
    clearTimeout(timer);
    for (const view of picked.keys()) view.CSS?.highlights.delete(PICKED);
    unpick = () => {};
  };
}

/** Shows a picture or clip of the drawn pages, by its data-path. The cover can be behind the tabs above the write-up. */
export function showMedia(sides: ParentNode[][], path: string) {
  for (const parts of sides) {
    const find = () => parts.flatMap((part) => [...part.querySelectorAll(`[data-path=${JSON.stringify(path)}]`)]).find((element) => element.checkVisibility());
    const show = () => {
      const element = find();
      if (!element) return;
      centerOn(element, element.getBoundingClientRect());
      blink(element);
    };
    if (find()) show();
    else {
      for (const part of parts) part.querySelector<HTMLElement>('[data-tab="cover"]')?.click();
      requestAnimationFrame(() => requestAnimationFrame(show));
    }
  }
}

interface Reading {
  read?: (part: ParentNode) => Unit[];
  changesOf?: typeof textChanges;
  /** False only finds the changes, without coloring them. */
  isColored?: boolean;
}

/**
 * Colors what each side has that the other doesn't: red on the before side, green on the
 * after side. Each document keeps its own highlights (the write-up's frame has its own),
 * so the ranges are sorted by window. Returns the changes for the list, and a way to clear.
 */
export function markPages(before: ParentNode[], after: ParentNode[], { read = unitsIn, changesOf = textChanges, isColored = true }: Reading = {}): { changes: ListedChange[]; clear: () => void } {
  const a = before.flatMap(read);
  const b = after.flatMap(read);
  const changes = changesOf(
    a.map((unit) => unit.text),
    b.map((unit) => unit.text),
  );
  const byWindow = new Map<Window & typeof globalThis, Record<string, Range[]>>();
  const add = (units: Unit[], spans: Span[][], name: string) =>
    units.forEach((unit, index) => {
      const view = unit.nodes[0].ownerDocument.defaultView as (Window & typeof globalThis) | null;
      if (!view) return;
      const lists = byWindow.get(view) ?? { [GONE]: [], [NEW]: [] };
      lists[name].push(...rangesFor(unit, spans[index]));
      byWindow.set(view, lists);
    });
  if (isColored) {
    add(a, changes.before, GONE);
    add(b, changes.after, NEW);
  }
  for (const [view, lists] of byWindow) {
    for (const [name, ranges] of Object.entries(lists)) view.CSS.highlights.set(name, new view.Highlight(...ranges));
  }
  return {
    changes: changes.edits.map((edit) => {
      const on = (places: Place[], units: Unit[]) => (places.some(({ spans }) => spans.length) ? units[places[0].unit].under : undefined);
      const words = (places: Place[], units: Unit[]) => quoteOf(places, units.map(({ text }) => text));
      return { group: on(edit.after, b) ?? on(edit.before, a), before: words(edit.before, a), after: words(edit.after, b), go: () => showEdit(edit, a, b) };
    }),
    clear: () => {
      unpick();
      for (const view of byWindow.keys()) {
        view.CSS.highlights.delete(GONE);
        view.CSS.highlights.delete(NEW);
      }
    },
  };
}
