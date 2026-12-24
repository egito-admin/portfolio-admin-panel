import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { Transform } from '@tiptap/pm/transform';
import { describe, expect, it } from 'vitest';
import { splitBody, splitMdx } from '../src/content/mdx.ts';
import { fromVisual, startSection, toVisual, updateDoc, visualDoc, visualSchema } from '../src/content/visual.ts';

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

describe("someone else's edits in the visual document", () => {
  /** The post after the other version came in, with the cursor put before `at`. */
  const takeIn = (before: string, after: string, at: string) => {
    const [old, next] = [toVisual(before)!, toVisual(after)!];
    const doc = visualDoc(old.doc);
    let cursor = -1;
    doc.descendants((node, pos) => {
      if (node.isText && node.text!.includes(at)) cursor = pos + node.text!.indexOf(at);
    });
    const { tr } = EditorState.create({ doc, selection: TextSelection.create(doc, cursor) });
    updateDoc(tr, visualDoc(next.doc));
    const { $from } = tr.selection;
    return { text: fromVisual(tr.doc, next.tail), after: $from.parent.textBetween($from.parentOffset, $from.parent.content.size) };
  };
  const EDITS: [string, (post: string) => string][] = [
    ['a paragraph before and one after', (post) => post.replace('### The project\n', '### The project\n\nA new start.\n').replace('*empty*', '**full**')],
    ['another word of the same paragraph', (post) => post.replace('ends in a puzzle', 'ends in a hard puzzle')],
    ['a word before it in the same paragraph', (post) => post.replace('Each corridor', 'Every single corridor')],
    ['pictures and sections', (post) => post.replace('side="left"', 'side="right"').replace('designer', 'writer').replace('- Designed every level.\n', '')],
    ['a picture taken out', (post) => post.replace(/<Media image="destrua\/boot[\s\S]*?<\/Media>\n\n/, '')],
  ];
  /** What's in the document while someone types in it, which the file may not have or not read back the same. */
  const typed = (body: string, type: (tr: Transaction, end: (text: string) => number) => void) => {
    const state = EditorState.create({ doc: visualDoc(toVisual(body)!.doc) });
    const { tr } = state;
    type(tr, (text) => {
      let at = -1;
      tr.doc.descendants((node, pos) => {
        if (node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text) + text.length;
      });
      return at;
    });
    return state.apply(tr);
  };
  /** Someone's edit of the text as the first person's document has it now. */
  const edited = (state: EditorState, edit: (text: string) => string) => {
    const { tr } = state;
    const next = toVisual(edit(fromVisual(state.doc, '\n')))!;
    updateDoc(tr, visualDoc(next.doc));
    return { doc: tr.doc, cursor: tr.selection.$from, text: fromVisual(tr.doc, next.tail) };
  };
  const BODY = 'One two.\n\nThree four.\n\n- Five\n- Six\n';

  it('leaves the empty line someone is on, and the space they just typed', () => {
    const state = typed(BODY, (tr, end) => {
      tr.split(end('One two.')).insertText(' ', end('Three four.'));
      tr.setSelection(TextSelection.create(tr.doc, end('One two.') + 2));
    });
    const after = edited(state, (text) => text.replace('- Six', '- Six!').replace('One', 'Number one'));
    expect(after.doc.children.map((node) => node.textContent)).toEqual(['Number one two.', '', 'Three four. ', 'FiveSix!']);
    expect(after.cursor.parent.content.size).toBe(0);
    expect(after.text).toBe('Number one two.\n\nThree four. \n\n- Five\n- Six!\n');
  });

  it('keeps a space at the end of the very paragraph or list line someone else is in', () => {
    const state = typed(BODY, (tr, end) => {
      tr.insertText(' ', end('Three four.')).insertText(' ', end('Five'));
      tr.setSelection(TextSelection.create(tr.doc, end('Three four. ')));
    });
    const after = edited(state, (text) => text.replace('Three', 'Exactly three').replace('Five', 'Number five').replace('Six', 'Six!'));
    expect(after.doc.children.map((node) => node.textContent)).toEqual(['One two.', 'Exactly three four. ', 'Number five Six!']);
    expect(after.cursor.parentOffset).toBe('Exactly three four. '.length);
  });

  it('reads signs with a \\ in front of them as text', () => {
    const state = typed(BODY, (tr, end) => tr.insertText(' 2 * 3 <ok> [a]', end('One two.')));
    const written = fromVisual(state.doc, '\n');
    expect(toVisual(written)!.doc.content![0].type).toBe('paragraph');
    const after = edited(state, (text) => text.replace('One', 'Number one'));
    expect(after.doc.child(0).textContent).toBe('Number one two. 2 * 3 <ok> [a]');
    expect(after.text).toBe(written.replace('One', 'Number one'));
  });

  it('splits and joins a paragraph around the cursor in it', () => {
    const place = (text: string) => typed(BODY, (tr, end) => tr.setSelection(TextSelection.create(tr.doc, end(text))));
    const split = edited(place('Three fo'), (text) => text.replace('Three four', 'Three\n\nfour'));
    expect(split.cursor.parent.textContent).toBe('four.');
    expect(split.cursor.parentOffset).toBe(2);
    const joined = edited(place('Three fo'), (text) => text.replace('two.\n\nThree', 'two. Three'));
    expect(joined.cursor.parent.textContent).toBe('One two. Three four.');
    expect(joined.cursor.parentOffset).toBe('One two. Three fo'.length);
    const heading = edited(place('Three fo'), (text) => text.replace('Three', '### Three'));
    expect(heading.cursor.parent.type.name).toBe('heading');
    expect(heading.cursor.parentOffset).toBe('Three fo'.length);
  });

  it('always ends up as the new version, whatever changed', () => {
    const parts = POST.trimEnd().split('\n\n');
    let seed = 7;
    const pick = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    let tried = 0;
    for (let round = 0; round < 600; round++) {
      const next = [...parts];
      for (let edit = 0; edit < 1 + pick(4); edit++) {
        const at = pick(next.length);
        const kind = pick(6);
        if (kind === 0) next.splice(at, 0, 'A new one.');
        if (kind === 1) next.splice(at, 1);
        if (kind === 2) next.splice(at, 0, next.splice(pick(next.length), 1)[0]);
        if (kind === 3) next[at] = next[at].replace(' ', ' new ');
        if (kind === 4) next[at] = next[at].replace(/ (?=\w+\.$)/, '\n\n');
        if (kind === 5) next[at] = next[at].replace(/^(?=[A-Z])/, '- ');
      }
      const text = `${next.join('\n\n')}\n`;
      const visual = toVisual(text);
      if (!visual) continue;
      tried++;
      const { tr } = EditorState.create({ doc: visualDoc(toVisual(POST)!.doc) });
      updateDoc(tr, visualDoc(visual.doc));
      tr.doc.check();
      expect(fromVisual(tr.doc, visual.tail)).toBe(text);
    }
    expect(tried).toBeGreaterThan(100);
  });

  it.each(EDITS)('keeps the cursor in its place: %s', (_, edit) => {
    const { text, after } = takeIn(POST, edit(POST), 'ends in a');
    expect(text).toBe(edit(POST));
    expect(edit(POST)).toContain(after);
    expect(after).toMatch(/^ends in a/);
  });
});
