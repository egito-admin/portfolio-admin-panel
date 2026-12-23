/** Finding a comment's words again: in the other view, after edits around them, and after edits to them. */
import { getSchema } from '@tiptap/core';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { aboutDoc, aboutSource, lettersOfDoc, lettersOfSource, placeOf } from '../src/content/anchors.ts';
import { splitBody, splitMdx } from '../src/content/mdx.ts';
import { toVisual, visualExtensions } from '../src/content/visual.ts';

const schema = getSchema(visualExtensions);
const docOf = (body: string) => schema.nodeFromJSON(toVisual(body)!.doc);

const BODY = `<Work section="design">

I designed the **Moon Farm** loop, where cows [glow at night](https://example.com/cows).

<Media image="moon-farm/barn.webp" alt="A barn" caption="The barn at night">

The barn opens when every cow is fed.

</Media>

- Feed the cows
- Feed the chickens

</Work>
`;

/** Comments on some words of the text, and says where they are in another one. */
const comment = (body: string, words: string) => {
  const from = body.indexOf(words);
  return aboutSource(body, { from, to: from + words.length })!;
};
const found = (body: string, about: { anchor: Parameters<typeof placeOf>[1] }) => {
  const place = placeOf(lettersOfSource(body), about.anchor);
  return place && body.slice(place.from, place.to);
};

test('a comment made in Code is found in Visual, and the other way around', () => {
  const doc = docOf(BODY);
  const about = comment(BODY, '**Moon Farm** loop, where cows [glow');
  expect(about.quote).toBe('Moon Farm loop, where cows glow');
  const place = placeOf(lettersOfDoc(doc), about.anchor)!;
  expect(doc.textBetween(place.from, place.to)).toBe('Moon Farm loop, where cows glow');
  const back = aboutDoc(doc, place)!;
  expect(back).toEqual(about);
  expect(found(BODY, back)).toBe('Moon Farm** loop, where cows [glow');
});

test('a picture can be commented on by itself, in both', () => {
  const doc = docOf(BODY);
  const tag = BODY.split('\n').find((line) => line.startsWith('<Media'))!;
  const about = comment(BODY, tag);
  expect(about.quote).toBe('Picture: The barn at night');
  const place = placeOf(lettersOfDoc(doc), about.anchor)!;
  expect(doc.nodeAt(place.from)!.type.name).toBe('media');
  expect(aboutDoc(doc, place)).toEqual(about);
  // Also after its caption is changed and it's moved.
  const moved = `${tag.replace('The barn at night', 'Night')}\n\n</Media>\n\nOther words.\n`;
  expect(found(moved, about)).toBe(moved.split('\n')[0]);
});

test('edits around the words, and to the words, keep the comment on them', () => {
  const about = comment(BODY, 'opens when every cow is fed');
  expect(found(BODY.replace('I designed', 'With two others, I designed').replace('Feed the cows', 'Feed them'), about)).toBe('opens when every cow is fed');
  expect(found(BODY.replace('every cow', 'each cow'), about)).toBe('opens when each cow is fed');
  expect(found(BODY.replace('opens when every cow is fed', 'closes at dawn'), about)).toBe('closes at dawn');
});

test('words that were deleted are gone, and do not jump to others', () => {
  const about = comment(BODY, 'Feed the cows');
  expect(found(BODY.replace('- Feed the cows\n', ''), about)).toBeNull();
  expect(found(BODY.replace(' opens when every cow is fed', ''), comment(BODY, 'opens when every cow is fed'))).toBeNull();
  expect(found('Something else entirely.\n', about)).toBeNull();
  expect(found('', about)).toBeNull();
});

test('of words that are there more than once, the ones that were commented on', () => {
  const text = 'The cow ate. The cow slept. The cow left.\n';
  const from = text.indexOf('cow', 10);
  const about = aboutSource(text, { from, to: from + 3 })!;
  expect(placeOf(lettersOfSource(text), about.anchor)).toEqual({ from, to: from + 3 });
  const longer = `Hello there. ${text}`;
  expect(placeOf(lettersOfSource(longer), about.anchor)).toEqual({ from: from + 13, to: from + 16 });
});

test('a selection with no words in it is about nothing', () => {
  expect(aboutSource(BODY, { from: 0, to: 5 })).toBeNull();
  expect(aboutSource('a ... b', { from: 1, to: 6 })).toBeNull();
});

const gamesDir = process.env.PORTFOLIO_GAMES ?? join(import.meta.dirname, '../../roger-egito.github.io/src/content/games');
describe.skipIf(!existsSync(gamesDir))('every write-up on the site', () => {
  test.each(existsSync(gamesDir) ? readdirSync(gamesDir).filter((name) => name.endsWith('.mdx')) : [])('%s reads the same in Code and Visual', (name) => {
    const { text: body } = splitBody(splitMdx(readFileSync(join(gamesDir, name), 'utf8').replace(/\r\n/g, '\n')).body);
    const visual = toVisual(body);
    if (!visual) return;
    expect(lettersOfDoc(schema.nodeFromJSON(visual.doc)).text).toBe(lettersOfSource(body).text);
  });
});
