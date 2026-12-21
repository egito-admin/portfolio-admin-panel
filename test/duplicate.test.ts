import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkBody } from '../src/content/body.ts';
import { duplicatePage, KEPT_FIELDS } from '../src/content/duplicate.ts';
import { parseBody, readFields, splitBody, splitMdx } from '../src/content/mdx.ts';

const SOURCE = `---
title: DESTRUA
img: ./destrua.webp
video: https://www.youtube.com/embed/x
tags: [private, solo developer,
  level design]
startDate: 2015
roles: "Solo developer"
blurb: "Loop."
summary: "A robot."
madeBy: "Ludomancer"
highlight: "#46e9f1"
---

### The project

<Media image="destrua/boot.webp" alt="Boot" side="left">

DESTRUA is a puzzle game.

</Media>

<Work section="designer">

- Designed every level.

<Media image="destrua/combination.webp" alt="Machine" side="right">

#### Teaching the loop

Players discover that items survive.

</Media>

</Work>
`;

describe('duplicating a game', () => {
  const copy = duplicatePage(SOURCE, 'Hotel 78', 'hotel-78');

  it('keeps the tags, roles and who made it, with a new title and cover, and drops the rest', () => {
    expect(readFields(splitMdx(copy).frontmatter)).toEqual({
      title: 'Hotel 78',
      img: './hotel-78.webp',
      tags: ['private', 'solo developer', 'level design'],
      roles: 'Solo developer',
      madeBy: 'Ludomancer',
    });
  });

  it('keeps the sections and headings, and drops the text and pictures', () => {
    expect(splitMdx(copy).body).toBe('\n### The project\n\n<Work section="designer">\n\n#### Teaching the loop\n\n</Work>\n');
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
    it(`${name} gives a page that passes the tag check, with only the kept fields`, () => {
      const copy = duplicatePage(readFileSync(join(gamesDir, name), 'utf8'), 'Copy', 'copy');
      const { frontmatter, body } = splitMdx(copy);
      const fields = Object.keys(readFields(frontmatter));
      expect(fields.every((field) => ['title', 'img', ...KEPT_FIELDS].includes(field))).toBe(true);
      expect(checkBody(splitBody(body).text).filter((problem) => problem.severity === 'error')).toEqual([]);
      expect(parseBody(splitBody(body).text).some((block) => block.kind === 'media')).toBe(false);
    });
  }
});
