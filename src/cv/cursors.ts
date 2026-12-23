/** The others' cursors and selections in the text, each in its own color with a name on it. */
import { StateEffect, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';

export interface Cursor {
  /** The tab it's in. */
  tab: string;
  name: string;
  color: string;
  anchor: number;
  head: number;
  /** Goes up each time that person moves it, which shows the name again for a moment. */
  move: number;
}

/** Bright enough on the editor's dark background, and apart from each other. */
const COLORS = ['#ff9f5a', '#7ee08a', '#e58cff', '#5ad1e8', '#ffd84d', '#ff8fa3'];
/** The same person always gets the same color, on everyone's screen. */
export const colorOf = (user: string) => COLORS[[...user].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0) % COLORS.length]!;

export const setCursor = StateEffect.define<Cursor>({
  map: (cursor, changes) => ({ ...cursor, anchor: changes.mapPos(cursor.anchor), head: changes.mapPos(cursor.head) }),
});
/** Leaves only the cursors of these tabs. */
export const keepCursors = StateEffect.define<Set<string>>();

class Caret extends WidgetType {
  readonly cursor: Cursor;
  constructor(cursor: Cursor) {
    super();
    this.cursor = cursor;
  }
  override eq(other: Caret) {
    return other.cursor.tab === this.cursor.tab && other.cursor.move === this.cursor.move && other.cursor.name === this.cursor.name;
  }
  toDOM() {
    const caret = document.createElement('span');
    caret.className = 'cv-caret';
    caret.style.setProperty('--who', this.cursor.color);
    caret.setAttribute('aria-hidden', 'true');
    const flag = caret.appendChild(document.createElement('span'));
    flag.textContent = this.cursor.name;
    // Zero-width, so the text around the caret doesn't move.
    caret.append('\u2060');
    return caret;
  }
  override ignoreEvent() {
    return true;
  }
}

const field = StateField.define<Map<string, Cursor>>({
  create: () => new Map(),
  update(cursors, transaction) {
    let next = cursors;
    if (transaction.docChanged && cursors.size) {
      next = new Map([...cursors].map(([tab, cursor]) => [tab, { ...cursor, anchor: transaction.changes.mapPos(cursor.anchor), head: transaction.changes.mapPos(cursor.head) }]));
    }
    for (const effect of transaction.effects) {
      if (effect.is(setCursor)) next = new Map(next).set(effect.value.tab, effect.value);
      if (effect.is(keepCursors)) next = new Map([...next].filter(([tab]) => effect.value.has(tab)));
    }
    return next;
  },
  provide: (self) =>
    EditorView.decorations.from(self, (cursors) =>
      Decoration.set(
        [...cursors.values()].flatMap((cursor): Range<Decoration>[] => {
          const [from, to] = [Math.min(cursor.anchor, cursor.head), Math.max(cursor.anchor, cursor.head)];
          return [
            ...(from < to ? [Decoration.mark({ attributes: { style: `background: color-mix(in srgb, ${cursor.color} 28%, transparent)` } }).range(from, to)] : []),
            Decoration.widget({ widget: new Caret(cursor), side: 1 }).range(cursor.head),
          ];
        }),
        true,
      ),
    ),
});

/** Where someone's cursor is now, for going there. */
export const cursorOf = (view: EditorView, tab: string) => view.state.field(field).get(tab)?.head;

export const cursors = field;
