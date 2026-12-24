/**
 * The same place in the file's text and in the Visual document, for showing someone's cursor
 * to a person who writes in the other view. Both have the same letters (anchors.ts), so a
 * place is how many come before it, and how far it is from the nearest one on its line.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import { lettersOfDoc, lettersOfSource, type Letters } from './anchors.ts';

interface Spot {
  /** The letter it's measured from, by its number. */
  letter: number;
  isAfter: boolean;
  /** The spaces and signs between the two. */
  gap: number;
}

/** `sameLine` tells whether two places are on the same line, or in the same block. */
function spotAt({ from, to }: Letters, place: number, sameLine: (a: number, b: number) => boolean): Spot {
  let next = 1;
  while (next < to.length - 1 && to[next] <= place) next++;
  if (next > 1 && sameLine(to[next - 1], place)) return { letter: next - 1, isAfter: true, gap: place - to[next - 1] };
  if (sameLine(place, from[next])) return { letter: next, isAfter: false, gap: Math.max(0, from[next] - place) };
  return { letter: next - 1, isAfter: true, gap: 0 };
}

function placeAt({ from, to }: Letters, { letter, isAfter, gap }: Spot, sameLine: (a: number, b: number) => boolean): number {
  const near = Math.min(letter, to.length - 1);
  const start = isAfter ? to[near] : from[near];
  // The other view can have fewer signs there, and none of the letters around it is passed.
  const room = isAfter ? (from[near + 1] ?? start) - start : start - (to[near - 1] ?? start);
  for (let away = Math.min(gap, Math.max(0, room)); away > 0; away--) {
    const place = isAfter ? start + away : start - away;
    if (sameLine(Math.min(start, place), Math.max(start, place))) return place;
  }
  return start;
}

const inSource = (source: string) => (a: number, b: number) => !source.slice(a, b).includes('\n');
const inDoc = (doc: PMNode) => (a: number, b: number) => {
  const $a = doc.resolve(a);
  return $a.parent.isTextblock && $a.sameParent(doc.resolve(b));
};

/** A place in the document, as one in the text it was read from. */
export const docToSource = (doc: PMNode, source: string, place: number): number => placeAt(lettersOfSource(source), spotAt(lettersOfDoc(doc), place, inDoc(doc)), inSource(source));

/** And back. Always a place where a cursor can be. */
export function sourceToDoc(source: string, doc: PMNode, place: number): number {
  const at = placeAt(lettersOfDoc(doc), spotAt(lettersOfSource(source), place, inSource(source)), inDoc(doc));
  const $at = doc.resolve(Math.min(at, doc.content.size));
  return $at.parent.isTextblock ? $at.pos : Selection.near($at).from;
}
