/** Cover letters: their words read by Typst itself, words as Typst code, and what they have to pass. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createTypstCompiler, type TypstCompiler } from '@myriaddreamin/typst.ts/compiler';
import { beforeAll, describe, expect, it } from 'vitest';
import { blocks, checkText, warns, type Rules } from '../src/cv/checks.ts';
import { asTypst, readerFiles, tidy, WORDS } from '../src/cv/plainText.ts';
import { blankFor, PLAIN_LETTER_LAYOUT, saysLetter } from '../src/cv/source.ts';

const LAYOUT = `#let game(name, path) = link("https://example.com/" + path)[*#name*]
#let letter(title: "", body) = {
  set page(width: 10cm)
  [My header with a phone number]
  body
}
`;
const LETTER = `#import "layout.typ": *
#show: letter.with(title: "A title")

Hi team,

I'm *very* glad to write, in C\\# and "quotes". #game("My Game", "games/my-game/") is one.
It's on the same line. // A note to myself

- First, with #link("https://example.com/a")[a link].
- Second, at #link("https://example.com")[example.com].

+ One
+ Two

Write to #link("mailto:me@example.com")[me\\@example.com].

Best, \\
Roger Egito
`.replace(/\\\\/g, '\\');

let compiler: TypstCompiler;
async function wordsOf(content: string, layout: string | null): Promise<string> {
  compiler.resetShadow();
  const files = readerFiles({ content, layout });
  for (const [path, text] of files) compiler.addSource(path, text);
  return compiler.runWithWorld({ mainFilePath: files[0]![0] }, async (world) => {
    const { diagnostics, hasError } = await world.compile({ diagnostics: 'full' });
    if (hasError) throw new Error(JSON.stringify(diagnostics));
    return tidy((await world.query<string[]>({ selector: WORDS, field: 'value' }))[0]!);
  });
}

beforeAll(async () => {
  compiler = createTypstCompiler();
  const wasm = readFileSync(createRequire(import.meta.url).resolve('@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm'));
  await compiler.init({ getModule: () => wasm, beforeBuild: [] });
}, 60_000);

describe('the words of a letter', () => {
  it('are what the page says, without its header, with each link written out', async () => {
    expect(await wordsOf(LETTER, LAYOUT)).toBe(`Hi team,

I'm very glad to write, in C# and "quotes". My Game (https://example.com/games/my-game/) is one. It's on the same line.

- First, with a link (https://example.com/a).
- Second, at example.com.

1. One
2. Two

Write to me@example.com.

Best,
Roger Egito`);
  });

  it('have no tags in their links, which still go to the same page', async () => {
    const links = ['?utm_source=letter', 'developer/?utm_source=letter', '?utm_source=letter#games', '?a=1&utm_source=letter&utm_campaign=x', '?utm_source=letter&a=1#games'];
    expect(await wordsOf(links.map((end) => `#link("https://example.com/${end}")[One]`).join(' '), null)).toBe('One (https://example.com/) One (https://example.com/developer/) One (https://example.com/#games) One (https://example.com/?a=1) One (https://example.com/?a=1#games)');
  });

  it('come from a letter with no layout, or with the plain one', async () => {
    expect(await wordsOf(blankFor('letter', null), null)).toMatch(/^Hi team,\n\n[^]*\n\nBest,\nRoger Egito$/);
    expect(await wordsOf(blankFor('letter', PLAIN_LETTER_LAYOUT), PLAIN_LETTER_LAYOUT)).toBe(await wordsOf(blankFor('letter', null), null));
  });

  it('come back the same from Typst code made of them', async () => {
    const words = 'Hi,\n\nI use C# and *stars*, _lines_, $5, a@b.c, [this] and https://example.com/a_b.\n\n= Not a heading\n\n- One\n- Two\n\nBest,\nRoger';
    expect(await wordsOf(asTypst(words), null)).toBe(words);
  });
});

describe('a letter file', () => {
  it('says what it is when it uses letter()', () => {
    expect([LAYOUT, LETTER, PLAIN_LETTER_LAYOUT, blankFor('letter', LAYOUT)].map(saysLetter)).toEqual([true, true, true, true]);
    expect(saysLetter(blankFor('cv', 'look'))).toBe(false);
    // An older layout for letters can still define cv().
    expect(blankFor('letter', '#let cv(body) = body')).toContain('#show: cv.with(');
  });
});

describe('a letter that is only text', () => {
  const rules: Rules = { never: ['Moon Farm'], companies: [{ id: 'star', name: 'Star Studio', aliases: [], words: ['clone'], approves: false }] };
  const found = (content: string) => {
    const checks = checkText({ content, rules });
    return { block: blocks(checks).map(({ id }) => id), warn: warns(checks).map(({ id }) => id) };
  };

  it('passes with nothing but words', () => {
    expect(found('Hi team,\n\nI made this at Star Studio (https://example.com/a?b=c).\n\n- One\n- Two')).toEqual({ block: [], warn: [] });
  });

  it('is stopped by a private name, a broken link or no words', () => {
    expect(found('I worked on Moon Farm.').block).toEqual(['never']);
    expect(found('See https://nowhere for it.').block).toEqual(['links']);
    expect(found(' \n').block).toEqual(['empty']);
  });

  it('asks for a look at code, long dashes and what it says about a company', () => {
    for (const code of ['I like *this*.', '#link("https://example.com")[it]', 'C\\# too', 'Best, \\', '[it](https://example.com)']) expect(found(code).warn).toContain('code');
    expect(found('One \u2014 two').warn).toEqual(['dashes']);
    expect(found('At Star Studio I made a clone.\nAnother clone.').warn).toEqual(['company star']);
    expect(checkText({ content: 'At Star Studio I made a clone.\nAnother clone.', rules }).find(({ id }) => id === 'company star')!.found).toEqual([{ message: '"clone"', line: 1 }]);
    expect(found('It shipped, and the next one is upcoming.').warn).toEqual(['shipped']);
  });
});
