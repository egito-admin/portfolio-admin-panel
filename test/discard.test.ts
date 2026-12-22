import { describe, expect, it } from 'vitest';
import type { Change } from '../src/api.ts';
import { heroWithoutChanges, isDeletion, orderWithoutMoves, putBack, strandedBy } from '../src/content/discard.ts';
import { groupChanges } from '../src/content/groups.ts';
import { writeTags } from '../src/content/tags.ts';

describe('discarding a card', () => {
  const branch = ['a', 'b', 'c', 'd'];

  it('puts a deleted game back where it was, among the games still listed', () => {
    expect(putBack(['a', 'c', 'd'], branch, 'b')).toEqual(branch);
    expect(putBack(['b', 'c', 'd'], branch, 'a')).toEqual(branch);
    expect(putBack(['d', 'a', 'c'], branch, 'b')).toEqual(['d', 'a', 'b', 'c']);
    expect(putBack(['a'], branch, 'x')).toEqual(['a']);
    expect(putBack(branch, branch, 'b')).toEqual(branch);
  });

  it("undoes the order's moves, and leaves added and deleted games to their own cards", () => {
    expect(orderWithoutMoves(['d', 'a', 'b', 'c'], branch)).toEqual(branch);
    expect(orderWithoutMoves(['new', 'd', 'a', 'c'], branch)).toEqual(['new', 'a', 'c', 'd']);
    expect(orderWithoutMoves(['new', ...branch], branch)).toEqual(['new', ...branch]);
  });

  it('never gives the hero a game being deleted', () => {
    expect(heroWithoutChanges(['a', 'b'], (slug) => slug !== 'b')).toEqual(['a']);
  });

  const change = (path: string, content: string | null = '', kind: Change['kind'] = 'text', baseSha: string | null = 'x'): Change => ({ path, kind, content, baseSha, updatedBy: null, updatedAt: '', readyAt: null, readyBy: null, approvedAt: null, approvedBy: null, reviewNote: null, notedBy: null, notedAt: null });
  const page = (tags: string, body = '') => `---\ntitle: "A"\ntags: [${tags}]\n---\n${body}\n`;
  const A = 'src/content/games/a.mdx';
  const TAGS = 'src/config/tags.json';
  const tag = (label: string) => ({ category: 'genre', label });
  const stranded = (id: string, changes: Change[], files: Record<string, string>) => {
    const text = (path: string) => {
      const saved = changes.find((item) => item.path === path);
      return saved ? (saved.kind === 'delete' ? undefined : (saved.content ?? undefined)) : files[path];
    };
    return strandedBy(groupChanges(changes, (slug) => slug).find((group) => group.id === id)!, changes, text, (path) => files[path]);
  };

  it('names the games left with a tag the site lacks', () => {
    const files = { [A]: page('horror'), [TAGS]: writeTags({ horror: tag('Horror') }) };
    const added = [change(TAGS, writeTags({ horror: tag('Horror'), rogue: tag('Rogue') })), change(A, page('horror, rogue'))];
    expect(stranded(`file:${TAGS}`, added, files)).toEqual(['a']);
    expect(stranded('game:a', added, files)).toEqual([]);
    const dropped = [change(TAGS, writeTags({ rogue: tag('Rogue') })), change(A, page('rogue'))];
    expect(stranded('game:a', dropped, files)).toEqual(['a']);
  });

  it('names the games using a new shared picture', () => {
    const changes = [change('src/content/games/shared/logo.webp', null, 'file', null), change(A, page('horror', '<Media image="shared/logo.webp" alt="x" />'))];
    expect(stranded('shared', changes, { [A]: page('horror') })).toEqual(['a']);
    expect(stranded('game:a', changes, { [A]: page('horror') })).toEqual([]);
  });

  it('tells a deletion from an edit', () => {
    const [deleted] = groupChanges([change(A, null, 'delete')], (slug) => slug);
    const [edited] = groupChanges([change(A, page(''))], (slug) => slug);
    expect([isDeletion(deleted), isDeletion(edited)]).toEqual([true, false]);
  });
});
