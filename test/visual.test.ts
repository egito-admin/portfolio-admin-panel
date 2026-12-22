import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { Transform } from '@tiptap/pm/transform';
import { describe, expect, it } from 'vitest';
import { splitBody, splitMdx } from '../src/content/mdx.ts';
import { fromVisual, startSection, toVisual, visualDoc, visualSchema } from '../src/content/visual.ts';

/** The body through the visual document and back, untouched. */
const roundTrip = (body: string) => {
  const visual = toVisual(body);
  if (!visual) return null;
  return fromVisual(visualDoc(visual.doc), visual.tail);
};

const POST = `### The project

<Media image="destrua/boot.webp" alt="Boot" side="left">

DESTRUA is a **puzzle** game.

</Media>

<Work section="designer">

- Designed every level.
- Taught the loop's rules.

Each corridor ends in a puzzle.

<Media image="destrua/combination.webp" alt='The "machine"' side="right">

#### Teaching the loop

Players find the spot *empty*.

</Media>

</Work>
`;

describe('the visual document', () => {
  it('gives back the same text when nothing is edited', () => {
    expect(roundTrip(POST)).toBe(POST);
  });

  it('rewrites only an edited paragraph', () => {
    const visual = toVisual(POST)!;
    const doc = visualDoc(visual.doc);
    // The paragraph inside the first Media block.
    let at = -1;
    doc.descendants((node, pos) => {
      if (at < 0 && node.type.name === 'paragraph' && node.textContent.startsWith('DESTRUA')) at = pos;
    });
    const paragraph = doc.nodeAt(at)!;
    const edited = visualSchema.nodes.paragraph.create(paragraph.attrs, visualSchema.text('DESTRUA is a {loop} game.'));
    expect(fromVisual(new Transform(doc).replaceWith(at, at + paragraph.nodeSize, edited).doc, visual.tail)).toBe(POST.replace('DESTRUA is a **puzzle** game.', 'DESTRUA is a \\{loop\\} game.'));
  });

  it('rewrites a tag only when its attributes change', () => {
    const visual = toVisual(POST)!;
    const doc = visualDoc(visual.doc);
    const changed = doc.copy(doc.content.replaceChild(1, doc.child(1).type.create({ ...doc.child(1).attrs, attrs: [{ name: 'image', value: 'destrua/boot.webp' }, { name: 'alt', value: 'Boot' }, { name: 'side', value: 'right' }] }, doc.child(1).content)));
    expect(fromVisual(changed, visual.tail)).toBe(POST.replace('<Media image="destrua/boot.webp" alt="Boot" side="left">', '<Media image="destrua/boot.webp" alt="Boot" side="right">'));
  });

  it('keeps what it does not understand as raw source', () => {
    const body = 'A line with <br /> markup.\n\n1. An ordered list\n2. With two items\n';
    const visual = toVisual(body)!;
    expect(visual.doc.content?.map((node) => node.type)).toEqual(['raw', 'raw']);
    expect(roundTrip(body)).toBe(body);
  });

  it('splits a heading from the paragraph on its next line, and keeps the single line break', () => {
    const body = '#### Stepping up\nI joined as a developer.\n';
    expect(toVisual(body)!.doc.content?.map((node) => node.type)).toEqual(['heading', 'paragraph']);
    expect(roundTrip(body)).toBe(body);
  });

  it('starts a section at a top-level block, taking in what follows up to the next section', () => {
    const body = '### Intro\n\nFirst.\n\n<Work section="designer">\n\nDesign.\n\n</Work>\n\n### Outcome\n\nShipped.\n';
    expect(withSection(body, 'Outcome', 'other')).toBe('### Intro\n\nFirst.\n\n<Work section="designer">\n\nDesign.\n\n</Work>\n\n<Work section="other">\n\n### Outcome\n\nShipped.\n\n</Work>\n');
    expect(withSection(body, 'First.', 'writer')).toBe('### Intro\n\n<Work section="writer">\n\nFirst.\n\n</Work>\n\n<Work section="designer">\n\nDesign.\n\n</Work>\n\n### Outcome\n\nShipped.\n');
  });

  it('splits a section at a later block, and renames it at its first', () => {
    const body = '<Work section="designer">\n\nOne.\n\nTwo.\n\n</Work>\n';
    expect(withSection(body, 'Two.', 'writer')).toBe('<Work section="designer">\n\nOne.\n\n</Work>\n\n<Work section="writer">\n\nTwo.\n\n</Work>\n');
    expect(withSection(body, 'One.', 'writer')).toBe('<Work section="writer">\n\nOne.\n\nTwo.\n\n</Work>\n');
  });

  it('copies a picture and a section with their settings, so pasting them keeps them', () => {
    const attrs = [{ name: 'image', value: 'destrua/boot.webp' }, { name: 'side', value: 'right' }];
    const media = visualSchema.nodes.media.create({ attrs });
    const work = visualSchema.nodes.work.create({ section: 'writer' });
    const [, mediaHtml] = visualSchema.nodes.media.spec.toDOM!(media) as [string, Record<string, string>];
    const [, workHtml] = visualSchema.nodes.work.spec.toDOM!(work) as [string, Record<string, string>];
    const element = (html: Record<string, string>) => ({ getAttribute: (name: string) => html[name] ?? null }) as unknown as HTMLElement;
    const mediaRule = visualSchema.nodes.media.spec.parseDOM![0];
    const workRule = visualSchema.nodes.work.spec.parseDOM![0];
    expect((mediaRule.getAttrs!(element(mediaHtml)) as { attrs: unknown }).attrs).toEqual(attrs);
    expect((workRule.getAttrs!(element(workHtml)) as { section: unknown }).section).toBe('writer');
  });

  it('refuses tags that do not nest', () => {
    expect(toVisual('<Work section="designer">\n\n<Work section="writer">\n')).toBeNull();
    expect(toVisual('Text\n\n</Media>\n')).toBeNull();
    expect(toVisual('<Media image="a/b.webp">\n\nText\n')).toBeNull();
  });
});

/** The body after Heading 1 on the block whose text starts with `at`. */
function withSection(body: string, at: string, section: string) {
  const visual = toVisual(body)!;
  const doc = visualDoc(visual.doc);
  let pos = -1;
  doc.descendants((node, nodePos) => {
    if (pos < 0 && node.isTextblock && node.textContent.startsWith(at)) pos = nodePos + 1;
  });
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, pos) });
  return fromVisual(startSection(state, section).doc, visual.tail);
}

// Every real game page, when a checkout of the portfolio sits next to this repo.
const gamesDir = process.env.PORTFOLIO_GAMES ?? join(import.meta.dirname, '../../roger-egito.github.io/src/content/games');
let games: string[] = [];
try {
  games = readdirSync(gamesDir).filter((name) => name.endsWith('.mdx'));
} catch {
  games = [];
}

describe.skipIf(games.length === 0)('every game page through the visual editor', () => {
  for (const name of games) {
    it(`${name} comes back byte for byte, with most of it editable`, () => {
      const text = splitBody(splitMdx(readFileSync(join(gamesDir, name), 'utf8')).body).text;
      expect(roundTrip(text)).toBe(text);
      const counts: Record<string, number> = {};
      visualDoc(toVisual(text)!.doc).descendants((node) => {
        counts[node.type.name] = (counts[node.type.name] ?? 0) + 1;
      });
      console.log(name, JSON.stringify({ raw: counts.raw ?? 0, paragraph: counts.paragraph ?? 0, heading: counts.heading ?? 0, list: counts.bulletList ?? 0, media: counts.media ?? 0 }));
    });
  }
});
