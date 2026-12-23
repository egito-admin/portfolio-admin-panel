/**
 * The words to avoid, marked in the Visual editor. The marks are drawn over the text and
 * never become part of it, so they can't end up in the file.
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { placesOf, type FoundWord } from './avoid.ts';
import type { Attr } from './mdx.ts';

export type MarkedWord = Pick<FoundWord, 'text' | 'company'>;

interface WordPlace {
  from: number;
  to: number;
  /** True when it's in a picture's settings or in a block shown as its source, and the place is the whole block. */
  block: boolean;
}

/** Every place one word has in the write-up, in reading order. */
export function wordPlaces(doc: PMNode, word: string): WordPlace[] {
  const places: WordPlace[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      // One character for anything that isn't text, so an index in the text is a place in the block.
      const text = node.textBetween(0, node.content.size, undefined, '\ufffc');
      for (const { from, to } of placesOf(text, word)) places.push({ from: pos + 1 + from, to: pos + 1 + to, block: false });
      return false;
    }
    const source = node.type.name === 'media' ? (node.attrs.attrs as Attr[]).map((attr) => attr.value).join(' | ') : node.type.name === 'raw' ? String(node.attrs.src) : '';
    if (placesOf(source, word).length) places.push({ from: pos, to: pos + node.nodeSize, block: true });
  });
  return places;
}

const key = new PluginKey<{ words: MarkedWord[]; marks: DecorationSet }>('wordsToAvoid');

function marksOf(doc: PMNode, words: MarkedWord[]): DecorationSet {
  const marks = words.flatMap(({ text, company }) =>
    wordPlaces(doc, text).map(({ from, to, block }) => (block ? Decoration.node : Decoration.inline)(from, to, { class: company === null ? 'avoid private' : 'avoid' })),
  );
  return DecorationSet.create(doc, marks);
}

export const MarkWords = Extension.create({
  name: 'markWords',
  addProseMirrorPlugins: () => [
    new Plugin({
      key,
      state: {
        init: () => ({ words: [] as MarkedWord[], marks: DecorationSet.empty }),
        apply: (tr, before) => {
          const words = (tr.getMeta(key) as MarkedWord[] | undefined) ?? before.words;
          return words === before.words && !tr.docChanged ? before : { words, marks: marksOf(tr.doc, words) };
        },
      },
      props: { decorations: (state) => key.getState(state)?.marks },
    }),
  ],
});

/** Changes which words are marked. */
export const markWords = (view: EditorView, words: MarkedWord[]) => view.dispatch(view.state.tr.setMeta(key, words));
