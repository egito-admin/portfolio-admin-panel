/** Words to avoid: finding them in a text, in a game's fields and in the Visual editor's document. */
import { describe, expect, test } from 'vitest';
import { placesOf, whereIs, wordPattern } from '../src/content/avoid.ts';
import { toVisual, visualDoc } from '../src/content/visual.ts';
import { wordPlaces } from '../src/content/visualWords.ts';

describe('words to avoid', () => {
  // The same cases as the portfolio function's own test, since the two patterns have to agree.
  test('finds a name however it is put together, and not inside another word', () => {
    const has = (word: string, text: string) => wordPattern(word).test(text);
    for (const text of ['moon-farm2.webp', 'Moon_Farm', "Moon Farm's", 'Moon<br />Farm', '*Moon* **Farm**', 'MoonFarm']) expect(has('Moon Farm', text)).toBe(true);
    for (const text of ['Moon Farmer', 'Honeymoon farm', 'Moon. Farm', 'Moon and Farm']) expect(has('Moon Farm', text)).toBe(false);
    expect(has('two-headed', 'a two headed')).toBe(true);
    expect(has("farmer's hat", 'the farmer\u2019s hat')).toBe(true);
    expect(has('Project 7', 'Project 77')).toBe(false);
    expect(has('C++', 'C++ and')).toBe(true);
    expect(has('*', 'a * b')).toBe(false);
  });

  test('says where each one is', () => {
    const text = 'Shiny, then shiny again. Shinyness.';
    expect(placesOf(text, 'shiny').map(({ from, to }) => text.slice(from, to))).toEqual(['Shiny', 'shiny']);
    // The end of one tag doesn't read on into the next.
    expect(whereIs('Moon Farm', { title: 'Moon Farm', tags: ['moon', 'farm'], metrics: [{ label: 'Moon farm', value: 3 }], startDate: 2026 }, 'moon-farm, Moon **Farm**')).toEqual({ fields: ['title', 'metrics'], inBody: 2 });
  });

  test('finds them in Visual through bold text, in a list, in a picture and in a block it shows as source', () => {
    const body = '\nFor **Moon** Farm.\n\n<Work section="designer">\n\n- One\n- At Moon Farm\n\n<Media image="a/b.webp" alt="The moon farm">\n\nBeside Moon Farm\n\n</Media>\n\n</Work>\n\n<b>Moon Farm</b>\n';
    const doc = visualDoc(toVisual(body)!.doc);
    const places = wordPlaces(doc, 'moon farm');
    expect(places.map(({ from, to, block }) => (block ? doc.nodeAt(from)!.type.name : doc.textBetween(from, to)))).toEqual(['Moon Farm', 'Moon Farm', 'media', 'Moon Farm', 'raw']);
    expect(places).toHaveLength(placesOf(body, 'moon farm').length);
  });
});
