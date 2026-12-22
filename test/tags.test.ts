import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Change } from '../src/api.ts';
import { groupChanges, withRequired, type TagSides } from '../src/content/groups.ts';
import { readFields, setField, splitMdx } from '../src/content/mdx.ts';
import { findGlyphs, glyph, glyphs } from '../src/content/fontAwesome.ts';
import type { Schema } from '../src/content/schema.ts';
import {
  cardLabel, dropTag, emptyRolePages, logoName, missingSections, newTagProblem, pageTags, putTag, readTags, retag, settled, tagChanges, tagIdFrom, tagProblems, tagUses, unsole, withTags, writeTags, type Tags,
} from '../src/content/tags.ts';

const tags: Tags = {
  'game designer': { category: 'role', label: 'Game Designer', soleLabel: 'Designer' },
  programmer: { category: 'role', label: 'Programmer' },
  'level design': { category: 'design', label: 'Level Design' },
  horror: { category: 'genre', label: 'Horror', note: 'Scary "ones".' },
  steam: { category: 'platform', label: 'Steam', icon: 'steam' },
};
const isRole = (id: string) => tags[id]?.category === 'role';
const page = (front: string, body = '\nText.\n') => `---\ntitle: "A: game" # a comment\n${front}team: "4"\n---\n${body}`;

describe('tags.json', () => {
  it('writes one tag per line, and reads it back', () => {
    const text = writeTags(tags);
    expect(text.split('\n')[1]).toBe('  "game designer": { "category": "role", "label": "Game Designer", "soleLabel": "Designer" },');
    expect(readTags(text)).toEqual(tags);
    expect(writeTags({ horror: { category: 'genre', label: 'Horror', icon: '', note: undefined } })).toBe('{\n  "horror": { "category": "genre", "label": "Horror" }\n}\n');
  });

  it("is null when it's missing or broken", () => {
    expect(readTags(undefined)).toBeNull();
    expect(readTags('{')).toBeNull();
    expect(readTags('[]')).toBeNull();
  });

  it('puts a new or moved tag after its category, and leaves an edited one in place', () => {
    expect(Object.keys(putTag(tags, 'writer x', { category: 'role', label: 'X' }))).toEqual(['game designer', 'programmer', 'writer x', 'level design', 'horror', 'steam']);
    expect(Object.keys(putTag(tags, 'horror', { category: 'role', label: 'Horror' }))).toEqual(['game designer', 'programmer', 'horror', 'level design', 'steam']);
    expect(Object.keys(putTag(tags, 'horror', { category: 'genre', label: 'Scary' }))).toEqual(Object.keys(tags));
    expect(Object.keys(putTag(tags, 'song', { category: 'audio', label: 'Song' })).at(-1)).toBe('song');
    expect(Object.keys(dropTag(tags, 'horror'))).not.toContain('horror');
  });
});

describe('a new tag', () => {
  it('gets an id from its name', () => {
    expect(tagIdFrom('Roguelike')).toBe('roguelike');
    expect(tagIdFrom('  Ação & Aventura ')).toBe('acao & aventura');
    expect(tagIdFrom('C#')).toBe('c#');
    expect(tagIdFrom('UI/UX, "Design"')).toBe('ui/ux design');
    expect(tagIdFrom('Top #1')).toBe('top 1');
    expect(tagIdFrom('!!!')).toBe('');
  });

  it("can't take a name in use or one of the site's filters", () => {
    expect(newTagProblem(tags, 'Roguelike', ['released'])).toBeNull();
    expect(newTagProblem(tags, ' horror', [])).toMatch(/already a tag called Horror/);
    expect(newTagProblem(tags, 'Released', ['released'])).toMatch(/already has a filter/);
    expect(newTagProblem({ horror: { category: 'genre', label: 'Scary' } }, 'Horror', [])).toMatch(/too close to Scary/);
    expect(newTagProblem(tags, '?', [])).toMatch(/letters or numbers/);
  });

  it('is written so it reads back as text, numbers and dates included', () => {
    for (const id of ['2048', '1e5', '2024-05-01', 'c#', 'no', 'null', '2d art', '0x10', 'top 10']) {
      const front = setField('title: "A"\n', 'tags', ['horror', id]);
      expect(readFields(front).tags, front).toEqual(['horror', id]);
    }
    expect(setField('title: "A"\n', 'tags', ['2d art', 'ui/ux design', '2048'])).toContain('tags: [2d art, ui/ux design, "2048"]');
  });

  it('names its logo file after its id', () => {
    expect(logoName('ui/ux design')).toBe('ui-ux-design.webp');
  });
});

describe('games', () => {
  const pages = new Map([
    ['a', page('tags: [horror, steam]\n')],
    ['b', page('tags: [horror]\n')],
    ['c', page('')],
  ]);

  it('are counted for each tag', () => {
    expect(tagUses(pages)).toEqual(new Map([['horror', ['a', 'b']], ['steam', ['a']]]));
  });

  it('lose, gain and swap a tag with the rest of the page as it was', () => {
    const text = page('tags: [horror, steam]\n');
    expect(retag(text, { off: 'horror' }, isRole)).toBe(page('tags: [steam]\n'));
    expect(retag(text, { on: 'programmer' }, isRole)).toBe(page('tags: [horror, steam, programmer]\n'));
    expect(retag(text, { off: 'horror', on: 'level design' }, isRole)).toBe(page('tags: [level design, steam]\n'));
    expect(retag(text, { off: 'horror', on: 'steam' }, isRole)).toBe(page('tags: [steam]\n'));
    expect(retag(text, { on: 'steam' }, isRole)).toBe(text);
    expect(retag(text, { off: 'programmer' }, isRole)).toBe(text);
    expect(pageTags(retag(page(''), { on: 'horror' }, isRole)).tags).toEqual(['horror']);
  });

  it('go back to the text on the branch once a change is undone', () => {
    const branch = page('tags: [horror,\n  steam]\n');
    expect(settled(retag(retag(branch, { off: 'horror' }, isRole), { on: 'horror' }, isRole), branch)).toBe(branch);
    const other = page('tags: [horror, steam]\n', '\nEdited.\n');
    expect(settled(other, branch)).toBe(other);
    expect(settled(other, undefined)).toBe(other);
  });

  it('keep "Sole" only for a role that takes its place', () => {
    const text = page('tags: [programmer, horror]\nsole: [programmer]\n');
    expect(pageTags(retag(text, { off: 'programmer' }, isRole))).toEqual({ tags: ['horror'], sole: [] });
    expect(pageTags(retag(text, { off: 'programmer', on: 'game designer' }, isRole))).toEqual({ tags: ['game designer', 'horror'], sole: ['game designer'] });
    expect(pageTags(retag(text, { off: 'programmer', on: 'steam' }, isRole))).toEqual({ tags: ['steam', 'horror'], sole: [] });
    expect(unsole(text, 'programmer')).toBe(page('tags: [programmer, horror]\n'));
    expect(unsole(text, 'horror')).toBe(text);
  });

  it('are refused by the site for a tag it lacks, or a sole that is no role of theirs', () => {
    expect(tagProblems(page('tags: [horror, gone]\n'), tags)).toEqual(['gone']);
    expect(tagProblems(page('tags: [horror]\nsole: [horror]\n'), tags)).toEqual(['horror']);
    expect(tagProblems(page('tags: [horror]\nsole: [programmer]\n'), tags)).toEqual(['programmer']);
    expect(tagProblems(page('tags: [programmer]\nsole: [programmer]\n'), tags)).toEqual([]);
  });
});

const schema = {
  version: 1,
  categories: [{ id: 'role', label: 'Role', plural: 'Roles' }, { id: 'design', label: 'Design', plural: 'Design', dropsWord: true }],
  tags: [{ id: 'steam', label: 'Steam', category: 'platform', locked: ['Store links.'] }, { id: 'old', label: 'Old', category: 'genre' }],
  stores: [{ field: 'urlSteam', label: 'Steam', tag: 'steam' }],
  workSections: [{ id: 'designer', label: 'Game Design Work' }],
  roles: [{ id: 'designer', label: 'Designer', tags: ['game designer'] }],
} as unknown as Schema;

describe('the site', () => {
  it('needs a section on every game a role page lists', () => {
    expect(missingSections(['game designer'], 'Text', schema)).toEqual([{ role: 'designer', section: 'Game Design Work' }]);
    expect(missingSections(['game designer'], '<Work section="designer">\n\n</Work>', schema)).toEqual([]);
    expect(missingSections(['horror'], 'Text', schema)).toEqual([]);
  });

  it('needs at least one game on every role page', () => {
    expect(emptyRolePages([page('tags: [horror]\n')], schema)).toEqual(['designer']);
    expect(emptyRolePages([page('tags: [horror]\n'), page('tags: [game designer]\n')], schema)).toEqual([]);
  });

  it('shows the saved tags, and keeps why one is locked', () => {
    const next = withTags(schema, { ...tags, steam: { category: 'platform', label: 'Steam Store' } });
    expect(next.tags.map((tag) => tag.id)).toEqual(['game designer', 'horror', 'level design', 'programmer', 'steam']);
    expect(next.tags.at(-1)).toEqual({ id: 'steam', label: 'Steam Store', category: 'platform', locked: ['Store links.'] });
    expect(next.stores[0].label).toBe('Steam Store');
  });

  it("drops the category's word on a card, at either end only", () => {
    const design = schema.categories[1];
    expect(cardLabel('Level Design', design)).toBe('Level');
    expect(cardLabel('Design', design)).toBe('Design');
    expect(cardLabel('Game Design Direction', design)).toBe('Game Design Direction');
    expect(cardLabel('Game Designer', schema.categories[0])).toBe('Game Designer');
  });
});

it('lists what changed between two versions', () => {
  const after = { ...dropTag(tags, 'horror'), steam: { ...tags.steam, label: 'Steam Store' }, roguelike: { category: 'genre', label: 'Roguelike' } };
  expect(tagChanges(tags, after).map((change) => [change.id, Boolean(change.before), Boolean(change.after)])).toEqual([['horror', true, false], ['roguelike', false, true], ['steam', true, true]]);
  expect(tagChanges(tags, { ...tags })).toEqual([]);
});

describe('the icon list', () => {
  it('has every name once, each one the site can look up', async () => {
    // How the site turns a name into a drawing (src/lib/icons.ts there).
    const sets = (await Promise.all([import('@fortawesome/free-solid-svg-icons'), import('@fortawesome/free-brands-svg-icons')])) as unknown as Record<string, { icon: unknown[] } | undefined>[];
    const toExport = (value: string) => 'fa' + value.replace(/(^|-)([a-z0-9])/g, (_match, _sep, char: string) => char.toUpperCase());
    expect(glyphs.length).toBeGreaterThan(1500);
    expect(new Set(glyphs.map((icon) => icon.name)).size).toBe(glyphs.length);
    const wrong = glyphs.filter((icon) => {
      const found = sets.map((set) => set[toExport(icon.name)]).find((entry) => Array.isArray(entry?.icon));
      return !found || [found.icon[4]].flat().join(' ') !== icon.d;
    });
    expect(wrong.map((icon) => icon.name)).toEqual([]);
  });

  it('finds an icon by part of its name, or by an old one', () => {
    expect(findGlyphs('game')[0].name).toMatch(/^game/);
    expect(findGlyphs('gamepad').map((icon) => icon.name)).toContain('gamepad');
    expect(findGlyphs('no-such-icon')).toEqual([]);
    expect(glyph('unity')).toBeDefined();
  });
});

describe('publishing', () => {
  const change = (path: string, content = '', kind: Change['kind'] = 'text'): Change => ({ path, kind, content, baseSha: 'x', updatedBy: null, updatedAt: '', readyAt: null, readyBy: null, approvedAt: null, approvedBy: null, reviewNote: null, notedBy: null, notedAt: null });
  const at = (slug: string) => `src/content/games/${slug}.mdx`;
  const TAGS = 'file:src/config/tags.json';
  const branch: Record<string, string> = { [at('a')]: page('tags: [horror]\n'), [at('b')]: page('tags: [steam]\n') };
  const sides = (after: Tags): TagSides => ({ before: tags, after, branchText: (path) => branch[path] });
  const need = (chosen: string[], changes: Change[], after: Tags) => [...withRequired(new Set(chosen), groupChanges(changes, (slug) => slug), [], [], sides(after)).ids].sort();

  it('puts the tags and their logos on one card', () => {
    const groups = groupChanges([change('src/config/tags.json'), change('src/assets/tags/new.webp', '', 'file')], (slug) => slug);
    expect(groups.map((group) => [group.id, group.label, group.changes.length])).toEqual([[TAGS, 'Tags', 2]]);
  });

  const withNew = putTag(tags, 'roguelike', { category: 'genre', label: 'Roguelike' });
  it('brings the tags with a game that uses a new one, and not the other way around', () => {
    const changes = [change('src/config/tags.json'), change(at('a'), page('tags: [horror, roguelike]\n')), change(at('b'), page('tags: [steam, horror]\n'))];
    expect(need(['game:a'], changes, withNew)).toEqual([TAGS, 'game:a'].sort());
    expect(need([TAGS], changes, withNew)).toEqual([TAGS]);
    expect(need(['game:b'], changes, withNew)).toEqual(['game:b']);
  });

  const without = dropTag(tags, 'horror');
  it('brings the games a deleted tag was taken off with the tags, and not the other way around', () => {
    const changes = [change('src/config/tags.json'), change(at('a'), page('')), change(at('b'), page('tags: [steam]\n', '\nNew text.\n'))];
    expect(need([TAGS], changes, without)).toEqual([TAGS, 'game:a'].sort());
    expect(need(['game:a'], changes, without)).toEqual(['game:a']);
  });

  it('brings a deleted game that had the deleted tag', () => {
    expect(need([TAGS], [change('src/config/tags.json'), change(at('a'), '', 'delete')], without)).toEqual([TAGS, 'game:a'].sort());
  });

  it("brings both when a role moves to another category and a game's Sole goes with it", () => {
    branch[at('c')] = page('tags: [programmer]\nsole: [programmer]\n');
    const moved = putTag(tags, 'programmer', { category: 'genre', label: 'Programmer' });
    expect(need([TAGS], [change('src/config/tags.json'), change(at('c'), page('tags: [programmer]\n'))], moved)).toEqual([TAGS, 'game:c'].sort());
  });
});

// The real files, when a checkout of the portfolio with tags.json sits where PORTFOLIO_GAMES points.
const gamesDir = process.env.PORTFOLIO_GAMES ?? join(import.meta.dirname, '../../roger-egito.github.io/src/content/games');
const real = (path: string) => {
  try {
    return readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  } catch {
    return undefined;
  }
};
const realText = real(join(gamesDir, '../../config/tags.json'));

describe.skipIf(!realText)('the real tags', () => {
  const realTags = readTags(realText)!;
  const roles = (id: string) => realTags[id]?.category === 'role';

  it('come back exactly as written', () => expect(writeTags(realTags)).toBe(realText));

  for (const name of realText ? readdirSync(gamesDir).filter((file) => file.endsWith('.mdx')) : []) {
    it(`leave ${name} as it was when a tag goes off and on`, () => {
      const text = real(join(gamesDir, name))!;
      expect(tagProblems(text, realTags)).toEqual([]);
      const { tags: own, sole } = pageTags(text);
      for (const id of own) {
        const back = retag(retag(text, { off: id }, roles), { on: id }, roles);
        expect(pageTags(back).tags.toSorted()).toEqual(own.toSorted());
        const [before, after] = [splitMdx(text), splitMdx(back)];
        expect(after.body).toBe(before.body);
        const rest = ({ tags: _tags, sole: _sole, ...fields }: Record<string, unknown>) => fields;
        expect(rest(readFields(after.frontmatter))).toEqual(rest(readFields(before.frontmatter)));
        // Everything outside the two lists is the same text, comments included. Lists written over several lines become one.
        const strip = (front: string) => setField(setField(front, 'tags', []), 'sole', []);
        expect(strip(after.frontmatter)).toBe(strip(before.frontmatter));
        expect(pageTags(back).sole).toEqual(sole.filter((other) => other !== id));
      }
    });
  }
});
