/**
 * Marks a page drawn twice, before and after (Compare.tsx), in the browser: reads each
 * side's text in blocks the way it shows, asks compare.ts what changed, and colors those
 * words with the CSS Custom Highlight API. A highlight colors a range of text without
 * adding anything to the page, so the drawn page and React's own nodes stay as they were.
 * https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API
 */
import { textChanges, type Span } from '../content/compare.ts';

const GONE = 'compare-gone';
const NEW = 'compare-new';

/** The highlights' colors. They go in the write-up's frame and in each shadow root, which style their own text. */
export const MARK_CSS = `
::highlight(${GONE}) { background-color: rgb(255 107 107 / 0.4); color: inherit; }
::highlight(${NEW}) { background-color: rgb(66 190 101 / 0.4); color: inherit; }`;

/** A block of text as it reads on the page: a paragraph, a heading, a list item, a table cell. */
interface Unit {
  nodes: Text[];
  /** The nodes' text, with `gap` between each two. */
  text: string;
  gap: string;
}

const SKIP = 'style, script, noscript, template';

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
 * Colors what each side has that the other doesn't: red on the before side, green on the
 * after side. Each document keeps its own highlights (the write-up's frame has its own),
 * so the ranges are sorted by window. Returns whether anything was marked, and a way to clear.
 */
export function markPages(before: ParentNode[], after: ParentNode[], read = unitsIn, changesOf = textChanges): { marked: boolean; clear: () => void } {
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
  add(a, changes.before, GONE);
  add(b, changes.after, NEW);
  for (const [view, lists] of byWindow) {
    for (const [name, ranges] of Object.entries(lists)) view.CSS.highlights.set(name, new view.Highlight(...ranges));
  }
  return {
    marked: [...changes.before, ...changes.after].some((spans) => spans.length > 0),
    clear: () => {
      for (const view of byWindow.keys()) {
        view.CSS.highlights.delete(GONE);
        view.CSS.highlights.delete(NEW);
      }
    },
  };
}
