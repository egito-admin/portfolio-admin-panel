/** The comments on pieces of the text: highlighted in their own color, with a circle in the margin for each person in them, and moving along with their words. */
import { RangeSet, StateEffect, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, gutter, GutterMarker, showTooltip, ViewPlugin, type Tooltip, type TooltipView } from '@codemirror/view';
import { faCommentMedical } from '@fortawesome/free-solid-svg-icons/faCommentMedical';
import { paintOf, type NoteColor } from './colors.ts';
import { moveRange } from './range.ts';

/** Someone who wrote in a comment. */
export interface Writer {
  user: string | null;
  name: string;
  /** Their own color, not the comment's. */
  color: string;
}

export interface Mark {
  id: string;
  from: number;
  to: number;
  color: NoteColor | null;
  /** Its author, then whoever answered. */
  people: Writer[];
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
/** The color that comment has so far. */
export const setDraftColor = StateEffect.define<NoteColor | null>();

interface Marks {
  marks: Mark[];
  active: string | null;
  draft: { from: number; to: number } | null;
  draftColor: NoteColor | null;
}

/** For the styles, which have a yellow of their own for a comment without a color. */
export const inkOf = (color: NoteColor | null) => (color ? `--note: ${paintOf(color)}` : '');

export const classOf = (color: NoteColor | null, active: boolean) => `comment${color ? ' colored' : ''}${active ? ' active' : ''}`;

const field = StateField.define<Marks>({
  create: () => ({ marks: [], active: null, draft: null, draftColor: null }),
  update(value, transaction) {
    let { marks, active, draft, draftColor } = value;
    if (transaction.docChanged) {
      marks = marks.map((mark) => moveRange(mark, transaction.changes));
      draft &&= moveRange(draft, transaction.changes);
    }
    for (const effect of transaction.effects) {
      if (effect.is(setMarks)) marks = effect.value;
      if (effect.is(setActiveMark)) active = effect.value;
      if (effect.is(setDraft)) draft = effect.value;
      if (effect.is(setDraftColor)) draftColor = effect.value;
    }
    return marks === value.marks && active === value.active && draft === value.draft && draftColor === value.draftColor ? value : { marks, active, draft, draftColor };
  },
  provide: (self) =>
    EditorView.decorations.from(self, ({ marks, active, draft, draftColor }) =>
      Decoration.set(
        [...marks, ...(draft ? [{ ...draft, id: null, color: draftColor }] : [])]
          .filter((mark) => mark.from < mark.to)
          .map((mark) => Decoration.mark({ class: classOf(mark.color, mark.id === null || mark.id === active), attributes: { style: inkOf(mark.color) } }).range(mark.from, mark.to)),
        true,
      ),
    ),
});

/** A person's circle in a line's margin, and the comment a click on it opens. */
export interface Circle extends Writer {
  id: string;
}

/** One for each person in a line's comments, for the first of those they're in. */
export const circlesOf = (all: Circle[]) => all.filter(({ user }, index) => all.findIndex((circle) => circle.user === user) === index);

export const aboutCircle = ({ name }: Circle) => (name === 'You' ? 'Your comment' : `${name}'s comment`);

class Sign extends GutterMarker {
  circles: Circle[];
  constructor(circles: Circle[]) {
    super();
    this.circles = circles;
  }
  override eq(other: Sign) {
    return JSON.stringify(other.circles) === JSON.stringify(this.circles);
  }
  override toDOM() {
    const sign = document.createElement('span');
    sign.className = 'comment-sign';
    for (const person of this.circles) {
      const circle = sign.appendChild(document.createElement('span'));
      circle.dataset.comment = person.id;
      circle.style.background = person.color;
      circle.title = aboutCircle(person);
    }
    return sign;
  }
}

/** The circles of the comments that begin in each line, by where the line starts. */
export function signsOf(state: EditorState): Map<number, Circle[]> {
  const signs = new Map<number, Circle[]>();
  for (const mark of [...state.field(field).marks].sort((a, b) => a.from - b.from)) {
    if (mark.from === mark.to) continue;
    const line = state.doc.lineAt(mark.from).from;
    signs.set(line, circlesOf([...(signs.get(line) ?? []), ...mark.people.map((person) => ({ ...person, id: mark.id }))]));
  }
  return signs;
}

/** The comment at a place in the text: the shortest, when one is inside another. */
export const markAt = (view: EditorView, position: number): Mark | undefined =>
  view.state
    .field(field)
    .marks.filter((mark) => mark.from <= position && position <= mark.to && mark.from < mark.to)
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0];

export const draftOf = (view: EditorView) => view.state.field(field).draft;
export const markOf = (view: EditorView, id: string): Mark | undefined => view.state.field(field).marks.find((mark) => mark.id === id);

/** How long a selection stays still before it's offered a comment, so nothing pops up while it's being made. */
export const STILL = 300;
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
    dom.className = 'comment-offer';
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

/** `onOpen` gets the comment whose circle in the margin was clicked. */
export const comments = (onOpen: (id: string) => void, onComment: () => void, onSelect: () => boolean) => [
  field,
  offer(onComment, onSelect),
  gutter({
    class: 'comment-gutter',
    markers: (view) => RangeSet.of([...signsOf(view.state)].map(([at, circles]) => new Sign(circles).range(at)), true),
    initialSpacer: () => new Sign([{ id: '', user: null, name: '', color: 'transparent' }]),
    domEventHandlers: {
      mousedown: (_view, _line, event) => {
        const id = (event.target as HTMLElement).dataset.comment;
        if (id) onOpen(id);
        return Boolean(id);
      },
    },
  }),
];
