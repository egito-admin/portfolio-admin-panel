/** Going to a part of a write-up, and finding and replacing in the Visual editor. */
import { EditorState } from '@tiptap/pm/state';
import { describe, expect, test } from 'vitest';
import { outlineOf } from '../src/content/body.ts';
import { fromVisual, toVisual, visualDoc } from '../src/content/visual.ts';
import { findPlaces, partsOf, replacePlaces } from '../src/content/visualFind.ts';

const BODY = `### The project

A **shiny** button. The button (big) shines.

<Work section="developer">

- One button
- Two Buttons

#### Moon *landing*

Text

</Work>

### Outcome
`;
const NAMES: Record<string, string> = { developer: 'What I built' };
const nameOf = (id: string) => NAMES[id] ?? id;
const visual = toVisual(BODY)!;
const doc = visualDoc(visual.doc);

const PARTS = [
  ['The project', 1],
  ['What I built', 1],
  ['Moon landing', 2],
  ['Outcome', 1],
];

describe('the list of parts', () => {
  test('has the sections by name and the headings, with their lines', () => {
    const parts = outlineOf(BODY, nameOf);
    expect(parts.map(({ label, level }) => [label, level])).toEqual(PARTS);
    expect(parts.map(({ line }) => line)).toEqual([1, 5, 10, 16]);
  });

  test('is the same in Visual', () => {
    const parts = partsOf(doc, nameOf);
    expect(parts.map(({ label, level }) => [label, level])).toEqual(PARTS);
    expect(doc.nodeAt(parts[2]!.pos)!.textContent).toBe('Moon landing');
  });
});

describe('find and replace in Visual', () => {
  const found = (words: string, matchCase = false) => findPlaces(doc, words, matchCase).map(({ from, to }) => doc.textBetween(from, to));

  test('finds words in any case, across bold, and takes signs as they are', () => {
    expect(found('button')).toEqual(['button', 'button', 'button', 'Button']);
    expect(found('button', true)).toHaveLength(3);
    expect(found('shiny button')).toEqual(['shiny button']);
    expect(found('(big)')).toEqual(['(big)']);
    expect(found('.*')).toEqual([]);
    expect(found('')).toEqual([]);
  });

  test('replaces every place and keeps the rest of the file', () => {
    const replaced = (words: string, text: string) => fromVisual(replacePlaces(EditorState.create({ doc }).tr, findPlaces(doc, words, false), text).doc, visual.tail);
    expect(replaced('button', 'switch')).toBe(BODY.replace(/button/gi, 'switch'));
    expect(replaced(' (big)', '')).toBe(BODY.replace(' (big)', ''));
    expect(replaced('shiny', 'bright')).toBe(BODY.replace('shiny', 'bright'));
  });
});
