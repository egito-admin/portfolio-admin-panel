/** One of the site's settings without what Claude changed in it, which has to stay JSON the site can build with. */
import { describe, expect, test } from 'vitest';
import { ORDER_PATH, pagePath, SITE_PATH, TAGS_PATH } from '../src/content/paths.ts';
import { undoFile } from '../src/content/undoFile.ts';

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const read = (text: string) => JSON.parse(text) as unknown;

describe('a setting without what Claude changed', () => {
  const before = { slogan: 'Games that move', about: { first: 'I make games.', second: 'More.' } };
  const claudes = { slogan: 'Games that stay', about: { first: 'I make small games.', second: 'More.' } };

  test('goes back, with what people changed since kept', () => {
    const now = { slogan: 'Games that stay', about: { first: 'I make small games.', second: 'Much more.' } };
    const { text, kept } = undoFile(SITE_PATH, json(now), [{ before: json(before), after: json(claudes) }]);
    expect([read(text), kept]).toEqual([{ ...before, about: { ...before.about, second: 'Much more.' } }, []]);
  });

  test("stays as someone has it where they changed Claude's own words, and says so", () => {
    const now = { ...claudes, slogan: 'Tiny' };
    const { text, kept } = undoFile(SITE_PATH, json(now), [{ before: json(before), after: json({ ...claudes, slogan: 'Loud' }) }]);
    expect(read(text)).toMatchObject({ slogan: 'Tiny', about: { first: 'I make games.' } });
    expect(kept).toEqual([{ claude: 'Loud', now: 'Tiny' }]);
  });

  test('takes out the last tag it added without leaving a comma behind', () => {
    const tags = { unity: { category: 'technology', label: 'Unity' } };
    const { text } = undoFile(TAGS_PATH, json({ ...tags, new: { category: 'genre', label: 'New' }, mine: { category: 'genre', label: 'Mine' } }), [{ before: json(tags), after: json({ ...tags, new: { category: 'genre', label: 'New' } }) }]);
    expect(read(text)).toEqual({ ...tags, mine: { category: 'genre', label: 'Mine' } });
  });

  test('puts the games back in their order, with the ones added since', () => {
    const { text } = undoFile(ORDER_PATH, json(['b', 'a', 'new']), [{ before: json(['a', 'b']), after: json(['b', 'a']) }]);
    expect(read(text)).toEqual(expect.arrayContaining(['a', 'b', 'new']));
    expect((read(text) as string[]).indexOf('a')).toBeLessThan((read(text) as string[]).indexOf('b'));
  });

  test('undoes several edits from the newest', () => {
    const edits = [{ before: json({ a: 'one', b: 'x' }), after: json({ a: 'two', b: 'x' }) }, { before: json({ a: 'two', b: 'x' }), after: json({ a: 'three', b: 'y' }) }];
    expect(read(undoFile(SITE_PATH, json({ a: 'three', b: 'y' }), edits).text)).toEqual({ a: 'one', b: 'x' });
  });

  test('leaves pages to undoClaude', () => {
    expect(undoFile(pagePath('snake'), 'A\nC\n', [{ before: 'A\n', after: 'A\nC\n' }]).text).toBe('A\n');
  });
});
