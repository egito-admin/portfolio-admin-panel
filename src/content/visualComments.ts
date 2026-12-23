/**
 * The words of the comments, highlighted in the Visual editor like in Code (comments.ts). It's
 * drawn over the text and never becomes part of it. Each comment finds its own words after
 * every change (anchors.ts). What goes in the margins is in VisualMargin.tsx.
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { lettersOfDoc, placeOf, type Anchor, type Range } from './anchors.ts';
import type { NoteColor } from './colors.ts';
import { classOf, inkOf, type Writer } from './comments.ts';

export interface PostMark {
  id: string;
  anchor: Anchor;
  color: NoteColor | null;
  /** Its author, then whoever answered. */
  people: Writer[];
}

/** What's shown of the comments: each one, the one being looked at, and the one being written. */
export interface ShownComments {
  marks: PostMark[];
  active: string | null;
  draft: Anchor | null;
  draftColor: NoteColor | null;
}

type Placed = PostMark & Range;
interface State {
  shown: ShownComments;
  placed: Placed[];
  drawn: DecorationSet;
}

const NONE: ShownComments = { marks: [], active: null, draft: null, draftColor: null };
const key = new PluginKey<State>('comments');

function stateOf(doc: PMNode, shown: ShownComments): State {
  const { marks, active, draft, draftColor } = shown;
  if (!marks.length && !draft) return { shown, placed: [], drawn: DecorationSet.empty };
  const letters = lettersOfDoc(doc);
  const placed = marks
    .flatMap((mark) => {
      const place = placeOf(letters, mark.anchor);
      return place ? [{ ...mark, ...place }] : [];
    })
    .sort((a, b) => a.from - b.from);
  const drawn: Decoration[] = [];
  const draw = ({ from, to }: Range, color: NoteColor | null, on: boolean) => {
    const attrs = { class: classOf(color, on), style: inkOf(color) };
    drawn.push(Decoration.inline(from, to, attrs));
    doc.nodesBetween(from, to, (node, pos) => {
      if (pos >= from && ['media', 'raw'].includes(node.type.name)) drawn.push(Decoration.node(pos, pos + node.nodeSize, attrs));
    });
  };
  for (const mark of placed) draw(mark, mark.color, mark.id === active);
  const draftPlace = draft && placeOf(letters, draft);
  if (draftPlace) draw(draftPlace, draftColor, true);
  return { shown, placed, drawn: DecorationSet.create(doc, drawn) };
}

/** The comments whose words are in the text, and where, from the first. The same list until something changes. */
export const placedIn = (state: EditorState) => key.getState(state)?.placed ?? NOWHERE;
const NOWHERE: Placed[] = [];

/** `pickComment` gets the one whose words were clicked, or null. */
export const VisualComments = (host: { current: { pickComment: (id: string | null) => void } }) =>
  Extension.create({
    name: 'comments',
    addProseMirrorPlugins: () => [
      new Plugin({
        key,
        state: {
          init: (): State => ({ shown: NONE, placed: [], drawn: DecorationSet.empty }),
          apply: (tr, before) => {
            const shown = (tr.getMeta(key) as ShownComments | undefined) ?? before.shown;
            return shown === before.shown && !tr.docChanged ? before : stateOf(tr.doc, shown);
          },
        },
        props: {
          decorations: (state) => key.getState(state)?.drawn,
          handleClick: (view, position) => {
            // The shortest, when one is inside another.
            const under = key.getState(view.state)!.placed.filter(({ from, to }) => from <= position && position <= to);
            host.current.pickComment(under.sort((a, b) => a.to - a.from - (b.to - b.from))[0]?.id ?? null);
            return false;
          },
        },
      }),
    ],
  });

export const showComments = (view: EditorView, shown: ShownComments) => view.dispatch(view.state.tr.setMeta(key, shown));
