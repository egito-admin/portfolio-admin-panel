import { describe, expect, it } from 'vitest';
import { mergeFile, mergeList, mergeText } from '../src/content/merge.ts';
import { TAGS_PATH } from '../src/content/paths.ts';
import { writeTags } from '../src/content/tags.ts';

const page = (fields: string, body: string) => `---\n${fields}---\n${body}`;
const GAME = 'src/content/games/a.mdx';
const FIELDS = 'title: "Night Shift"\ntags: [designer, unity]\nhighlight: "#ff0000"\n';
const BODY = '\n### The project\n\nThe cat sat on the mat. It was a warm day.\n\n- First point\n- Second point\n\nThe end.\n';

describe('two versions of a write-up', () => {
  it('keeps edits to different paragraphs', () => {
    const merged = mergeText(BODY, BODY.replace('The end.', 'The real end.'), BODY.replace('The project', 'The game'));
    expect(merged).toEqual({ text: BODY.replace('The end.', 'The real end.').replace('The project', 'The game'), both: [] });
  });

  it('keeps edits to different words of the same paragraph, in their places', () => {
    const merged = mergeText(BODY, BODY.replace('The cat', 'The dog').replace('warm', 'hot'), BODY.replace('mat', 'red mat').replace('day.', 'evening.'));
    expect(merged).toEqual({ text: BODY.replace('The cat sat on the mat. It was a warm day.', 'The dog sat on the red mat. It was a hot evening.'), both: [] });
  });

  it('keeps edits to two list items next to each other', () => {
    expect(mergeText(BODY, BODY.replace('First', 'My first'), BODY.replace('Second', 'Their second')).text).toBe(BODY.replace('First', 'My first').replace('Second', 'Their second'));
  });

  it('keeps a new paragraph from each, added at the same place', () => {
    const { text } = mergeText(BODY, `${BODY}\nMine.\n`, `${BODY}\nTheirs.\n`);
    expect(text).toBe(`${BODY}\nTheirs.\n\nMine.\n`);
  });

  it('keeps a sentence from each at the end of the same paragraph', () => {
    expect(mergeText(BODY, BODY.replace('The end.', 'The end. Mine.'), BODY.replace('The end.', 'The end. Theirs.')).text).toBe(BODY.replace('The end.', 'The end. Theirs. Mine.'));
  });

  it('keeps both versions of the same words, and says where', () => {
    const merged = mergeText(BODY, BODY.replace('The cat', 'The dog'), BODY.replace('The cat', 'The bird'));
    expect(merged.text).toBe(BODY.replace('The cat sat on the mat. It was a warm day.', 'The bird sat on the mat. It was a warm day.\n\nThe dog sat on the mat. It was a warm day.'));
    expect(merged.both).toEqual(['the text at “The dog sat on the mat. It was a warm…”']);
  });

  it('keeps a paragraph one was editing while the other deleted it', () => {
    const deleted = BODY.replace('The end.\n', '');
    const edited = BODY.replace('The end.', 'The real end.');
    expect(mergeText(BODY, deleted, edited).text).toContain('The real end.');
    expect(mergeText(BODY, edited, deleted).text).toContain('The real end.');
  });

  it('merges a picture tag by its attributes, and never leaves half a pair of tags twice', () => {
    const tag = (alt: string, side: string) => `Before.\n\n<Media image="a.webp" alt="${alt}" side="${side}">\n\nText.\n\n</Media>\n`;
    expect(mergeText(tag('Old', 'left'), tag('New', 'left'), tag('Old', 'right'))).toEqual({ text: tag('New', 'right'), both: [] });
    const clash = mergeText(tag('Old', 'left'), tag('Mine', 'left'), tag('Theirs', 'left'));
    expect(clash.text).toBe(tag('Mine', 'left'));
    expect(clash.both).toHaveLength(1);
  });
});

describe('two edits in the same word', () => {
  const both = (base: string, mine: string, theirs: string) => mergeText(`${base}\n`, `${mine}\n`, `${theirs}\n`);
  it('has the letters each one typed, theirs first at the same place', () => {
    expect(both('A moonfarm.', 'A moonyfarm.', 'A moonfarms.')).toEqual({ text: 'A moonyfarms.\n', both: [] });
    expect(both('A moonfarm.', 'A moonXfarm.', 'A moonYfarm.')).toEqual({ text: 'A moonYXfarm.\n', both: [] });
    expect(both('go', 'g🌙o', 'g🌙🌙o')).toEqual({ text: 'g🌙🌙🌙o\n', both: [] });
  });
  it('loses the letters either one took out', () => {
    expect(both('A moonfarm.', 'A moonfm.', 'A moofarm.')).toEqual({ text: 'A moofm.\n', both: [] });
    expect(both('A moonfarm.', 'A moonfm.', 'A moonm.')).toEqual({ text: 'A moonm.\n', both: [] });
    expect(both('A moonfarm.', 'A Xmoonfarm.', 'A barnfarm.')).toEqual({ text: 'A Xbarnfarm.\n', both: [] });
    expect(both('A moonfarm.', 'A barnfarm.', 'A Xmoonfarm.')).toEqual({ text: 'A Xbarnfarm.\n', both: [] });
  });
  it('still keeps a paragraph twice when both rewrote the same letters', () => {
    expect(both('A cat.', 'A dog.', 'A fly.').both).toHaveLength(1);
  });
});

describe('two versions of a game', () => {
  const base = page(FIELDS, BODY);
  it('merges its fields one by one', () => {
    const mine = page(FIELDS.replace('[designer, unity]', '[designer, unity, writer]').replace('#ff0000', '#00ff00'), BODY);
    const theirs = page(FIELDS.replace('[designer, unity]', '[designer, naninovel]').replace('Night Shift', 'Night Shift 2'), BODY.replace('The end.', 'Fin.'));
    expect(mergeFile(GAME, base, mine, theirs)).toEqual({
      text: page('title: "Night Shift 2"\ntags: [designer, naninovel, writer]\nhighlight: "#00ff00"\n', BODY.replace('The end.', 'Fin.')),
      both: [],
    });
  });

  it('keeps mine when both set a field to different things, and names it', () => {
    const merged = mergeFile(GAME, base, base.replace('#ff0000', '#00ff00'), base.replace('#ff0000', '#0000ff'));
    expect(merged).toEqual({ text: base.replace('#ff0000', '#00ff00'), both: ['the highlight'] });
  });

  it("gives back the only version that changed, to the letter", () => {
    const other = base.replace('tags: [designer, unity]', "tags:   ['designer']  # mine");
    expect(mergeFile(GAME, base, other, base).text).toBe(other);
    expect(mergeFile(GAME, base, base, other).text).toBe(other);
    expect(mergeFile(GAME, base, other, other)).toEqual({ text: other, both: [] });
  });
});

describe('two versions of the settings', () => {
  it('merges the order: my moves, their new game, and without the one they deleted', () => {
    expect(mergeList(['a', 'b', 'c'], ['c', 'a', 'b'], ['a', 'new', 'c'])).toEqual(['c', 'a', 'new']);
    const json = (list: string[]) => `${JSON.stringify(list, null, 2)}\n`;
    expect(mergeFile('x/order.json', json(['a', 'b', 'c']), json(['new', 'a', 'b', 'c']), json(['c', 'b', 'a']))).toEqual({ text: json(['new', 'c', 'b', 'a']), both: [] });
    expect(mergeFile('x/order.json', json(['a', 'b', 'c']), json(['b', 'a', 'c']), json(['c', 'b', 'a']))).toEqual({ text: json(['b', 'a', 'c']), both: ['the order'] });
  });

  it('puts a saved change on top of texts the site moved into the same file since', () => {
    const json = (site: object) => `${JSON.stringify(site, null, 2)}\n`;
    const base = json({ title: 'Roger', skills: 'Designer' });
    const moved = { title: 'Roger', about: { first: 'One.\n\nTwo.', second: 'Three.' }, skills: 'Designer' };
    expect(mergeFile('site.json', base, json({ title: 'Roger', skills: 'Developer' }), json(moved)).text).toBe(json({ ...moved, skills: 'Developer' }));
    const mine = { ...moved, about: { ...moved.about, first: 'One.\n\nTwo and a half.' } };
    const theirs = { ...moved, about: { first: 'The one.\n\nTwo.', second: 'Four.' } };
    expect(mergeFile('site.json', json(moved), json(mine), json(theirs))).toEqual({ text: json({ ...moved, about: { first: 'The one.\n\nTwo and a half.', second: 'Four.' } }), both: [] });
  });

  it('merges tags and colors setting by setting', () => {
    const tags = { a: { category: 'role', label: 'A' }, b: { category: 'role', label: 'B' } };
    const merged = mergeFile(TAGS_PATH, writeTags(tags), writeTags({ ...tags, a: { category: 'role', label: 'A2' } }), writeTags({ ...tags, c: { category: 'role', label: 'C' } }));
    expect(merged).toEqual({ text: writeTags({ a: { category: 'role', label: 'A2' }, b: tags.b, c: { category: 'role', label: 'C' } }), both: [] });
    const theme = (bg: string, text: string) => JSON.stringify({ colors: { bg, text } }, null, 2);
    expect(mergeFile('theme.json', theme('1', '1'), theme('2', '1'), theme('1', '2')).text).toBe(`${theme('2', '2')}\n`);
    expect(mergeFile('theme.json', theme('1', '1'), theme('2', '1'), theme('3', '1'))).toEqual({ text: theme('2', '1'), both: ['the colors.bg'] });
  });
});

/** A small generator with a seed, so a failure can be run again. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

it('never loses a word either of them added, whatever they edit', () => {
  for (let seed = 0; seed < 400; seed++) {
    const next = random(seed);
    const pick = (most: number) => Math.floor(next() * most);
    const base = Array.from({ length: 6 }, (_, paragraph) => Array.from({ length: 8 }, (_, word) => `w${paragraph}x${word}`).join(' ')).join('\n\n');
    const added: string[] = [];
    const edited = (who: string) => {
      const paragraphs = base.split('\n\n').map((text) => text.split(' '));
      for (let edit = 0; edit < 1 + pick(5); edit++) {
        const word = `${who}${edit}`;
        const words = paragraphs[pick(paragraphs.length)];
        const kind = pick(3);
        if (kind === 0) paragraphs.splice(pick(paragraphs.length + 1), 0, [word]);
        else words.splice(pick(words.length), kind - 1, word);
        added.push(word);
      }
      return paragraphs.map((words) => words.join(' ')).join('\n\n');
    };
    const [mine, theirs] = [edited('mine'), edited('theirs')];
    const { text } = mergeText(base, mine, theirs);
    for (const word of added) if (mine.includes(word) || theirs.includes(word)) expect(text, `seed ${seed}`).toMatch(new RegExp(`\\b${word}\\b`));
  }
});
