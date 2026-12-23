/** The comments on pieces of the text: highlighted, with a mark in the margin, and moving along with their words. */
import { RangeSet, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, gutter, GutterMarker, showTooltip, ViewPlugin, type Tooltip, type TooltipView } from '@codemirror/view';
import { faCommentMedical } from '@fortawesome/free-solid-svg-icons/faCommentMedical';
import { moveRange } from './live.ts';

export interface Mark {
  id: string;
  from: number;
  to: number;
}

/** Replaces every mark with these. */
export const setMarks = StateEffect.define<Mark[]>({
  map: (marks, changes) => marks.map((mark) => moveRange(mark, changes)),
});
/** The comment being looked at, which stands out from the rest. */
export const setActiveMark = StateEffect.define<string | null>();

/** The words a comment is being written about, before it's added. */
export const setDraft = StateEffect.define<{ from: number; to: number } | null>({
  map: (draft, changes) => draft && moveRange(draft, changes),
});

interface Marks {
  marks: Mark[];
  active: string | null;
  draft: { from: number; to: number } | null;
}

const field = StateField.define<Marks>({
  create: () => ({ marks: [], active: null, draft: null }),
  update(value, transaction) {
    let { marks, active, draft } = value;
    if (transaction.docChanged) {
      marks = marks.map((mark) => moveRange(mark, transaction.changes));
      draft &&= moveRange(draft, transaction.changes);
    }
    for (const effect of transaction.effects) {
      if (effect.is(setMarks)) marks = effect.value;
      if (effect.is(setActiveMark)) active = effect.value;
      if (effect.is(setDraft)) draft = effect.value;
    }
    return marks === value.marks && active === value.active && draft === value.draft ? value : { marks, active, draft };
  },
  provide: (self) =>
    EditorView.decorations.from(self, ({ marks, active, draft }) =>
      Decoration.set(
        [...marks, ...(draft ? [{ ...draft, id: null }] : [])]
          .filter((mark) => mark.from < mark.to)
          .map((mark) => Decoration.mark({ class: mark.id === null || mark.id === active ? 'cv-comment active' : 'cv-comment' }).range(mark.from, mark.to)),
        true,
      ),
    ),
});

const sign = new (class extends GutterMarker {
  override toDOM() {
    const mark = document.createElement('span');
    mark.className = 'cv-comment-sign';
    mark.title = 'A comment';
    mark.textContent = '\u25cf';
    return mark;
  }
})();

/** The comment at a place in the text: the shortest, when one is inside another. */
export const markAt = (view: EditorView, position: number): Mark | undefined =>
  view.state
    .field(field)
    .marks.filter((mark) => mark.from <= position && position <= mark.to && mark.from < mark.to)
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0];

export const draftOf = (view: EditorView) => view.state.field(field).draft;
export const markOf = (view: EditorView, id: string): Mark | undefined => view.state.field(field).marks.find((mark) => mark.id === id);

/** How long a selection stays still before it's offered a comment, so nothing pops up while it's being made. */
const STILL = 300;
const setOffer = StateEffect.define<number>();

const glyph = () => {
  const [width, height, , , path] = faCommentMedical.icon;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('aria-hidden', 'true');
  const shape = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
  shape.setAttribute('d', path as string);
  shape.setAttribute('fill', 'currentColor');
  return svg;
};

/**
 * A faint symbol in the text's right margin, beside the words someone just selected, like
 * Google Docs has. `onSelect` hears about each selection first, and true means a comment
 * about it is already being written.
 */
const offer = (onComment: () => void, onSelect: () => boolean) => {
  const create = (view: EditorView): TooltipView => {
    const dom = document.createElement('div');
    dom.className = 'cv-comment-offer';
    const button = dom.appendChild(document.createElement('button'));
    button.type = 'button';
    button.title = 'Comment on the selected words (Ctrl+Alt+M)';
    button.setAttribute('aria-label', 'Comment on the selected words');
    button.append(glyph());
    // Before the click takes the selection away.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', onComment);
    return {
      dom,
      overlap: true,
      getCoords: (at) => {
        const line = view.coordsAtPos(at) ?? view.dom.getBoundingClientRect();
        const { left } = view.scrollDOM.getBoundingClientRect();
        const top = (line.top + line.bottom - dom.offsetHeight) / 2;
        const right = left + view.scrollDOM.clientWidth;
        return { left: right - dom.offsetWidth, right, top, bottom: top };
      },
    };
  };
  const shown = StateField.define<Tooltip | null>({
    create: () => null,
    update(value, transaction) {
      for (const effect of transaction.effects) if (effect.is(setOffer)) return { pos: effect.value, strictSide: true, create };
      const started = transaction.effects.some((effect) => effect.is(setDraft) && effect.value);
      if (started || transaction.selection || transaction.state.selection.main.empty) return null;
      // Someone else's typing moves the words, and the symbol with them.
      return value && transaction.docChanged ? { ...value, pos: transaction.changes.mapPos(value.pos) } : value;
    },
    provide: (self) => showTooltip.from(self),
  });
  const wait = ViewPlugin.define((view) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return {
      update: ({ selectionSet, transactions }) => {
        if (!selectionSet) return;
        clearTimeout(timer);
        // Not for what the search or a click on a comment selects.
        if (!transactions.some((transaction) => transaction.isUserEvent('select') && !transaction.isUserEvent('select.search'))) return;
        timer = setTimeout(() => {
          const { empty, head } = view.state.selection.main;
          if (!onSelect() && !empty) view.dispatch({ effects: setOffer.of(head) });
        }, STILL);
      },
      destroy: () => clearTimeout(timer),
    };
  });
  return [shown, wait];
};

/** `onOpen` gets the first comment of a line whose mark in the margin was clicked. */
export const comments = (onOpen: (id: string) => void, onComment: () => void, onSelect: () => boolean) => [
  field,
  offer(onComment, onSelect),
  gutter({
    class: 'cv-comment-gutter',
    markers: (view) => {
      const { marks } = view.state.field(field);
      const lines = new Set(marks.filter((mark) => mark.from < mark.to).map((mark) => view.state.doc.lineAt(mark.from).from));
      return RangeSet.of([...lines].sort((a, b) => a - b).map((at) => sign.range(at)));
    },
    initialSpacer: () => sign,
    domEventHandlers: {
      mousedown: (view, line) => {
        const mark = view.state.field(field).marks.find((item) => item.from < item.to && item.from >= line.from && item.from <= line.to);
        if (mark) onOpen(mark.id);
        return mark !== undefined;
      },
    },
  }),
];
