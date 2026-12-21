import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkBody } from '../src/content/body.ts';
import { duplicatePage } from '../src/content/duplicate.ts';
import { readFields, splitBody, splitMdx } from '../src/content/mdx.ts';

const SOURCE = `---
title: DESTRUA
img: ./destrua.webp
tags: [private, solo developer,
  level design]
summary: "A robot."
highlight: "#46e9f1"
---

### The project

<Media image="destrua/boot.webp" alt="Boot" side="left">

DESTRUA is a puzzle game. Its pictures sit in destrua/ like image="destrua/x.webp" says.

</Media>

<Work section="designer">

<Media image="destrua/combination.webp" alt="Machine" side="right">

#### Teaching the loop

</Media>

<Media video="destrua/loop.mp4" alt="Clip" side="left">

Text.

</Media>

<Media image="shared/logo.webp" alt="Logo" side="right">

More.

</Media>

</Work>
`;

describe('duplicating a game', () => {
  const copy = duplicatePage(SOURCE, 'Hotel 78', 'destrua', 'hotel-78');

  it('keeps every field, with the new title and cover', () => {
    expect(readFields(splitMdx(copy.page).frontmatter)).toEqual({
      title: 'Hotel 78',
      img: './hotel-78.webp',
      tags: ['private', 'solo developer', 'level design'],
      summary: 'A robot.',
      highlight: '#46e9f1',
    });
  });

  it('keeps the write-up, pointing its pictures and clips at the new folder', () => {
    const expected = SOURCE.split('---\n').slice(2).join('---\n')
      .replace('image="destrua/boot.webp"', 'image="hotel-78/boot.webp"')
      .replace('image="destrua/combination.webp"', 'image="hotel-78/combination.webp"')
      .replace('video="destrua/loop.mp4"', 'video="hotel-78/loop.mp4"');
    expect(splitMdx(copy.page).body).toBe(expected);
  });

  it("lists the source folder's files to copy, and leaves files from elsewhere where they are", () => {
    expect(copy.media).toEqual([
      ['destrua/boot.webp', 'hotel-78/boot.webp'],
      ['destrua/combination.webp', 'hotel-78/combination.webp'],
      ['destrua/loop.mp4', 'hotel-78/loop.mp4'],
    ]);
    expect(copy.page).toContain('image="shared/logo.webp"');
  });
});

// Every real game page, when a checkout of the portfolio sits next to this repo.
const gamesDir = process.env.PORTFOLIO_GAMES ?? join(import.meta.dirname, '../../roger-egito.github.io/src/content/games');
let games: string[] = [];
try {
  games = readdirSync(gamesDir).filter((name) => name.endsWith('.mdx'));
} catch {
  games = [];
}

describe.skipIf(games.length === 0)('a copy of every game page', () => {
  for (const name of games) {
    it(`${name} gives a page that passes the tag check, with every picture moved to the new folder`, () => {
      const from = name.replace(/\.mdx$/, '');
      const source = readFileSync(join(gamesDir, name), 'utf8');
      const copy = duplicatePage(source, 'Copy', from, 'copy-of-it');
      const body = splitMdx(copy.page).body;
      expect(checkBody(splitBody(body).text).filter((problem) => problem.severity === 'error')).toEqual([]);
      expect(body).not.toMatch(new RegExp(`(?:image|video)="${from}/`));
      expect(body.replace(/(?:image|video)="copy-of-it\//g, '')).toBe(splitMdx(source).body.replace(new RegExp(`(?:image|video)="${from}/`, 'g'), ''));
      expect(Object.keys(readFields(splitMdx(copy.page).frontmatter))).toEqual(Object.keys(readFields(splitMdx(source).frontmatter)));
    });
  }
});
