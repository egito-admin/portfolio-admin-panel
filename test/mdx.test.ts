import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { attachParagraph, checkBody, contextAt, insertBlock, mediaTag, paragraphAfter, rewriteTag, sourceOffset, workTag, type Insertion } from '../src/content/body.ts';
import { previewDocument } from '../src/content/preview.ts';
import { fromLines, getAttr, joinBody, joinMdx, parseBody, readFields, setField, shownLines, splitBody, splitMdx, titleLines, toLines, withAttr, type MediaBlock } from '../src/content/mdx.ts';

// The real game pages, when a checkout of the portfolio sits next to this repo. Opening
// and saving one untouched has to give back the same file, and every page the site
// builds today has to pass the tag check, or the check would refuse good pages.
const gamesDir = process.env.PORTFOLIO_GAMES ?? join(import.meta.dirname, '../../roger-egito.github.io/src/content/games');
let games: string[] = [];
try {
  games = readdirSync(gamesDir).filter((name) => name.endsWith('.mdx'));
} catch {
  games = [];
}

describe.skipIf(games.length === 0)('every game page', () => {
  for (const name of games) {
    it(name, () => {
      const text = readFileSync(join(gamesDir, name), 'utf8').replace(/\r\n/g, '\n');
      const file = splitMdx(text);
      const body = splitBody(file.body);
      expect(joinMdx({ ...file, body: joinBody(body.lead, body.text) })).toBe(text);
      expect(checkBody(body.text).filter((problem) => problem.severity === 'error')).toEqual([]);
    });
  }
});

const sample = `---
title: Cursed Blight
img: ./cursed-blight.webp
tags: [itch, game designer,
  economy design]
team: "4"
summary: "As sole designer, I made it."
---

### The project

Intro paragraph.

<Work section="designer">

I wrote the GDD.

<Media image="cursed-blight/chest.webp" alt='A chest "with" quotes' caption="A chest" side="right">

**Bold** text beside it.

</Media>

</Work>

<Media video="cursed-blight/clip.mp4" side="center" alt="Footage" />

### Outcome

Done.
`;

const body = splitBody(splitMdx(sample).body).text;
const lineOf = (text: string, needle: string) => text.split('\n').findIndex((line) => line.includes(needle));

describe('preview blocks', () => {
  it('reads text, Work and Media blocks', () => {
    const blocks = parseBody(body);
    expect(blocks.map((block) => block.kind)).toEqual(['text', 'work', 'media', 'text']);
    const work = blocks[1];
    if (work.kind !== 'work') throw new Error('expected work');
    expect(work.section).toBe('designer');
    const media = work.blocks[1] as MediaBlock;
    expect(getAttr(media, 'alt')).toBe('A chest "with" quotes');
    expect(media.markdown).toBe('**Bold** text beside it.');
  });
});

describe('tag check', () => {
  it('passes the sample', () => {
    expect(checkBody(body)).toEqual([]);
  });

  it('finds a section that never closes, and says where it opened', () => {
    const problems = checkBody(body.replace('</Work>', ''));
    expect(problems).toEqual([{ line: lineOf(body, '<Work') + 1, message: expect.stringContaining('never ends'), severity: 'error' }]);
  });

  it('refuses a section inside a picture, and a closing tag with nothing open', () => {
    const broken = '<Media image="a/b.webp" alt="x">\n\n<Work section="designer">\n\n</Work>\n\n</Media>';
    const messages = checkBody(broken).map((problem) => problem.message);
    expect(messages.some((message) => message.includes("can't start inside a picture"))).toBe(true);
    expect(messages.some((message) => message.includes('no section to close'))).toBe(true);
  });

  it('wants empty lines around the text inside a tag', () => {
    const tight = '<Work section="designer">\nText.\n</Work>';
    expect(checkBody(tight).map((problem) => problem.line)).toEqual([1, 3]);
  });

  it('wants tags on their own lines', () => {
    expect(checkBody('Look: <Media image="a/b.webp" alt="x" />')[0].message).toContain('own');
  });

  it('checks sections, files and alt against the site', () => {
    const page = '<Work section="artist">\n\n<Media image="a/missing.webp" />\n\n</Work>';
    const problems = checkBody(page, { sections: ['designer'], mediaExists: () => false });
    expect(problems.map((problem) => problem.severity)).toEqual(['error', 'error', 'warning']);
  });
});

describe('cursor context', () => {
  it('knows the picture and the section around a line', () => {
    const context = contextAt(body, lineOf(body, '**Bold**'));
    expect(context.work?.index).toBe(lineOf(body, '<Work'));
    expect(context.media?.index).toBe(lineOf(body, '<Media image'));
  });

  it("knows a line after a picture's closing tag isn't in it", () => {
    const context = contextAt(body, lineOf(body, '</Media>') + 1);
    expect(context.media).toBeUndefined();
    expect(context.work).toBeDefined();
  });

  it('counts a self-closing picture only on its own line', () => {
    expect(contextAt(body, lineOf(body, 'cursed-blight/clip.mp4')).media?.selfClosing).toBe(true);
    expect(contextAt(body, lineOf(body, '### Outcome')).media).toBeUndefined();
  });

  it('rewrites one tag in place, keeping its quotes and kind', () => {
    const tag = contextAt(body, lineOf(body, '**Bold**')).media!;
    const next = rewriteTag(body, tag, 'Media', withAttr({ kind: 'media', attrs: tag.attrs, markdown: '' }, 'side', 'left').attrs);
    expect(next).toBe(body.replace('side="right">', 'side="left">'));
  });
});

describe('giving a picture text', () => {
  const text = 'Intro.\n\n<Media image="a/b.webp" alt="B" side="left" />\n\nFirst line\nsecond line.\n\nNext paragraph.';
  const tag = contextAt(text, 2).media!;

  it('puts the paragraph after a lone picture beside it', () => {
    const result = attachParagraph(text, tag);
    expect(result).toBe('Intro.\n\n<Media image="a/b.webp" alt="B" side="left">\n\nFirst line\nsecond line.\n\n</Media>\n\nNext paragraph.');
    expect(checkBody(result)).toEqual([]);
  });

  it('has no paragraph to take when a tag comes next', () => {
    const next = '<Media image="a/b.webp" alt="B" />\n\n</Work>';
    expect(paragraphAfter(next, contextAt(next, 0).media!)).toBeNull();
  });
});

describe('from the preview back to the text', () => {
  it('skips Markdown marks to land after the clicked word', () => {
    const at = sourceOffset(body, lineOf(body, '**Bold**') + 1, 'Bold text');
    expect(body.slice(at, at + 7)).toBe(' beside');
  });

  it('skips a heading mark and a link address', () => {
    const text = 'Intro.\n\n### The project\n\nSee [the site](https://example.com) for more.';
    expect(text.slice(sourceOffset(text, 3, 'The pro'))).toBe('ject\n\nSee [the site](https://example.com) for more.');
    expect(text.slice(sourceOffset(text, 5, 'See the site f'))).toBe('or more.');
  });

  it('treats a line break inside a paragraph as the space the preview shows', () => {
    const text = 'One line\nand the next.';
    expect(text.slice(sourceOffset(text, 1, 'One line and'))).toBe(' the next.');
  });
});

describe('preview lines', () => {
  it('marks each paragraph, picture and section with its line in the editor', () => {
    const html = previewDocument(parseBody(body), new Map(), new Map());
    const marked = [...html.matchAll(/<(\w+)[^>]*data-line="(\d+)"/g)].map((match) => [match[1], body.split('\n')[Number(match[2]) - 1]]);
    expect(marked).toEqual([
      ['h3', '### The project'],
      ['p', 'Intro paragraph.'],
      ['details', '<Work section="designer">'],
      ['p', 'I wrote the GDD.'],
      ['div', expect.stringContaining('<Media image="cursed-blight/chest.webp"')],
      ['p', '**Bold** text beside it.'],
      ['div', expect.stringContaining('<Media video=')],
      ['h3', '### Outcome'],
      ['p', 'Done.'],
    ]);
  });
});

describe('adding tags', () => {
  const apply = (text: string, insertion: Insertion) => text.slice(0, insertion.from) + insertion.text + text.slice(insertion.to);
  const picture = [
    { name: 'image', value: 'a/b.webp' },
    { name: 'alt', value: 'B' },
  ];

  it('wraps the selected lines in a picture, as the text beside it', () => {
    const text = 'One.\n\nTwo.\n\nThree.';
    const start = text.indexOf('Two');
    const result = apply(text, insertBlock(text, start + 1, start + 2, mediaTag(picture)));
    expect(result).toBe('One.\n\n<Media image="a/b.webp" alt="B">\n\nTwo.\n\n</Media>\n\nThree.');
    expect(checkBody(result)).toEqual([]);
  });

  it('puts a lone picture after the cursor line, with empty lines around it', () => {
    const text = 'One.\nTwo.';
    const result = apply(text, insertBlock(text, 1, 1, mediaTag([...picture, { name: 'side', value: 'center' }])));
    expect(result).toBe('One.\n\n<Media image="a/b.webp" alt="B" side="center" />\n\nTwo.');
  });

  it('wraps paragraphs in a section', () => {
    const text = 'A.\n\nB.\n';
    const result = apply(text, insertBlock(text, 0, text.length, workTag('designer')));
    expect(result).toBe('<Work section="designer">\n\nA.\n\nB.\n\n</Work>\n');
    expect(checkBody(result)).toEqual([]);
  });
});

describe('titles', () => {
  it('keeps line breaks, decodes entities and drops every other tag', () => {
    expect(titleLines('BLINC:<br>Requiem &amp; more')).toEqual(['BLINC:', 'Requiem & more']);
    expect(titleLines('Hotel <img src=x onerror="alert(1)">77')).toEqual(['Hotel 77']);
    expect(titleLines('A &#x26; B &lt;3')).toEqual(['A & B <3']);
  });
});

describe('front matter', () => {
  const { frontmatter } = splitMdx(sample);

  it('reads fields', () => {
    expect(readFields(frontmatter)).toMatchObject({ title: 'Cursed Blight', team: '4', tags: ['itch', 'game designer', 'economy design'] });
  });

  it('changes only the edited field', () => {
    const next = setField(frontmatter, 'title', 'Cursed Blight: Remake');
    expect(next).toBe(frontmatter.replace('title: Cursed Blight\n', 'title: "Cursed Blight: Remake"\n'));
  });

  it('rewrites a wrapped list on one line, and keeps what follows', () => {
    const next = setField(frontmatter, 'tags', ['itch', 'unity']);
    expect(next).toContain('tags: [itch, unity]\nteam: "4"\n');
    expect(next).not.toContain('economy design');
  });

  it('removes an emptied field and adds a new one at the end', () => {
    const removed = setField(frontmatter, 'team', '');
    expect(removed).not.toContain('team:');
    const added = setField(frontmatter, 'blurb', 'One line.');
    expect(added.endsWith('blurb: "One line."\n')).toBe(true);
  });

  it('quotes a highlight color, so its # is not read as a comment', () => {
    const added = setField(frontmatter, 'highlight', '#a9e57b');
    expect(added.endsWith('highlight: "#a9e57b"\n')).toBe(true);
    expect(readFields(added).highlight).toBe('#a9e57b');
    expect(readFields(setField(added, 'highlight', '#f8d05c')).highlight).toBe('#f8d05c');
    expect(setField(added, 'highlight', '')).toBe(frontmatter);
  });
});

describe('line-break fields as they are typed', () => {
  it('turns lines into <br> and back', () => {
    const file = 'One.<br>Two.<br><br>Three.';
    expect(toLines(file)).toBe('One.\nTwo.\n\nThree.');
    expect(fromLines(toLines(file))).toBe(file);
  });

  it('keeps the space or line break just typed at the end', () => {
    for (const typed of ['A word ', 'A line\n', 'A paragraph\n\n']) expect(shownLines(typed, fromLines(typed))).toBe(typed);
  });

  it("shows the file's text once it changes somewhere else", () => {
    expect(shownLines('Typed ', 'Reverted.<br>Text.')).toBe('Reverted.\nText.');
    expect(shownLines('Typed', undefined)).toBe('');
  });
});
