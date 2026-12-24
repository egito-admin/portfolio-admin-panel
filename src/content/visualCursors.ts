/** The others' cursors and selections in the Visual editor, like in Code (cursors.ts). */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { caretOf, selectedStyle, type Cursor } from './cursors.ts';

const key = new PluginKey<DecorationSet>('cursors');

/** Shows these cursors, by their places in the document, and no others. */
export const showCursors = (view: EditorView, cursors: Cursor[]) => view.dispatch(view.state.tr.setMeta(key, cursors));

export const VisualCursors = Extension.create({
  name: 'cursors',
  addProseMirrorPlugins: () => [
    new Plugin({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, drawn) => {
          const cursors = tr.getMeta(key) as Cursor[] | undefined;
          if (!cursors) return drawn.map(tr.mapping, tr.doc);
          return DecorationSet.create(
            tr.doc,
            cursors.flatMap((cursor) => {
              const [from, to] = [Math.min(cursor.anchor, cursor.head), Math.max(cursor.anchor, cursor.head)];
              return [
                Decoration.inline(from, to, { style: selectedStyle(cursor) }),
                // The same key leaves the one on the screen as it is.
                Decoration.widget(cursor.head, () => caretOf(cursor), { key: `${cursor.tab} ${cursor.move} ${cursor.name} ${cursor.color}`, side: 1, ignoreSelection: true }),
              ];
            }),
          );
        },
      },
      props: { decorations: (state) => key.getState(state) },
    }),
  ],
});
