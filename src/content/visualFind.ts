/**
 * Find and replace, and the list of parts, for the Visual editor. The search goes through
 * the words as they're read, so bold in the middle of them doesn't hide them. What a
 * picture's settings say isn't searched.
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

export interface Place {
  from: number;
  to: number;
}

export function findPlaces(doc: PMNode, words: string, matchCase: boolean): Place[] {
  if (!words) return [];
  const pattern = new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu');
  const places: Place[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    // One character for anything that isn't text, so an index in the text is a place in the block.
    const text = node.textBetween(0, node.content.size, undefined, '\ufffc');
    for (const match of text.matchAll(pattern)) places.push({ from: pos + 1 + match.index, to: pos + 1 + match.index + match[0].length });
    return false;
  });
  return places;
}

/** Writes over every place, last to first, so the ones before keep theirs. Bold stays bold. */
export function replacePlaces(tr: Transaction, places: Place[], text: string): Transaction {
  for (const { from, to } of [...places].reverse()) {
    if (text) tr.insertText(text, from, to);
    else tr.delete(from, to);
  }
  return tr;
}

const key = new PluginKey<DecorationSet>('found');

/** Marks what was found, the current one stronger. They're drawn over the text, never in it. */
export const markFound = (view: EditorView, places: Place[], current: number) => view.dispatch(view.state.tr.setMeta(key, { places, current }));

export const FoundMarks = Extension.create({
  name: 'foundMarks',
  addProseMirrorPlugins: () => [
    new Plugin({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, marks) => {
          const next = tr.getMeta(key) as { places: Place[]; current: number } | undefined;
          if (next) return DecorationSet.create(tr.doc, next.places.map(({ from, to }, index) => Decoration.inline(from, to, { class: index === next.current ? 'found on' : 'found' })));
          return marks.map(tr.mapping, tr.doc);
        },
      },
      props: { decorations: (state) => key.getState(state) },
    }),
  ],
});

/** The sections and the headings, in order. `sectionName` gives a section the name it has on the page. */
export function partsOf(doc: PMNode, sectionName: (id: string) => string): { label: string; level: number; pos: number }[] {
  const parts: { label: string; level: number; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'work') parts.push({ label: sectionName(String(node.attrs.section)), level: 1, pos });
    if (node.type.name === 'heading' && node.textContent.trim()) parts.push({ label: node.textContent.trim(), level: Number(node.attrs.level) >= 4 ? 2 : 1, pos });
    return !node.isTextblock;
  });
  return parts;
}
