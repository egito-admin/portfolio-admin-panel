import { describe, expect, it } from 'vitest';
import { docToSource, sourceToDoc } from '../src/content/spots.ts';
import { toVisual, visualDoc } from '../src/content/visual.ts';

const POST = `### The project

A **bold** word, and [a link](https://example.com/page) here.

<Media image="a/b.webp" alt="Boat">

Beside it.

</Media>

<Work section="designer">

- One thing.
- Another *thing*!

</Work>

Costs 3 {coins}.

The end.
`;
const doc = visualDoc(toVisual(POST)!.doc);

/** Where the cursor would be, as the text of its block with a | in it. */
const read = (place: number) => {
  const $at = doc.resolve(place);
  const text = $at.parent.textContent;
  return `${text.slice(0, $at.parentOffset)}|${text.slice($at.parentOffset)}`;
};
const toDoc = (marked: string) => {
  const place = POST.indexOf(marked.replace('|', '')) + marked.indexOf('|');
  return read(sourceToDoc(POST, doc, place));
};

describe('a cursor in the other view', () => {
  it('goes from Code to Visual', () => {
    expect(toDoc('|A **bold**')).toBe('|A bold word, and a link here.');
    expect(toDoc('bo|ld** word')).toBe('A bo|ld word, and a link here.');
    expect(toDoc('word, |and')).toBe('A bold word, |and a link here.');
    expect(toDoc('example|.com')).toBe('A bold word, and a link |here.');
    expect(toDoc('### |The')).toBe('|The project');
    expect(toDoc('- |Another')).toBe('|Another thing!');
    expect(toDoc('*thing*!|')).toBe('Another thing!|');
    expect(toDoc('The end.|')).toBe('The end.|');
  });

  it('goes from Visual to Code and back to the same place', () => {
    const lost: string[] = [];
    doc.descendants((node, pos) => {
      if (!node.isTextblock) return;
      for (let place = pos + 1; place <= pos + 1 + node.content.size; place++) {
        const back = sourceToDoc(POST, doc, docToSource(doc, POST, place));
        if (back !== place) lost.push(`${read(place)} came back as ${read(back)}`);
      }
    });
    expect(lost).toEqual([]);
  });

  it('finds a place for every one in the file', () => {
    for (let place = 0; place <= POST.length; place++) expect(doc.resolve(sourceToDoc(POST, doc, place)).pos).toBeLessThanOrEqual(doc.content.size);
    const empty = visualDoc(toVisual('')!.doc);
    expect(docToSource(empty, '', 0)).toBe(0);
  });
});
