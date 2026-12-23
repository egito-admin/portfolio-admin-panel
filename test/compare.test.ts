import { describe, expect, it } from 'vitest';
import { changedMedia, orderChanges, outlineCss, phraseChanges, settingsChanges, textChanges, unshownChanges, type Span } from '../src/content/compare.ts';

/** The marked text of each unit, to read the results at a glance. */
const marked = (units: string[], spans: Span[][]) => units.map((text, index) => spans[index].map(([start, end]) => text.slice(start, end)));

describe('marking a page drawn before and after', () => {
  it('leaves matching paragraphs alone, even when only their spacing differs', () => {
    const result = textChanges(['One paragraph.', 'Two  paragraphs\n'], ['One paragraph.', 'Two paragraphs']);
    expect(result).toEqual({ before: [[], []], after: [[], []] });
  });

  it('marks the words that changed inside an edited paragraph, without the spaces around them', () => {
    const before = ['I built the networking for the game.'];
    const after = ['I built the online networking for the whole game.'];
    const result = textChanges(before, after);
    expect(marked(before, result.before)).toEqual([[]]);
    expect(marked(after, result.after)).toEqual([['online', 'whole']]);
  });

  it('marks words gone on the before side and words new on the after side', () => {
    const before = ['Students play in teams of four.'];
    const after = ['Students play in teams of six.'];
    const result = textChanges(before, after);
    expect(marked(before, result.before)).toEqual([['four']]);
    expect(marked(after, result.after)).toEqual([['six']]);
  });

  it('marks an added or removed paragraph whole, keeping the ones around it matched', () => {
    const before = ['Intro.', 'Old middle.', 'End.'];
    const after = ['Intro.', 'End.', 'A new closing line.'];
    const result = textChanges(before, after);
    expect(marked(before, result.before)).toEqual([[], ['Old middle.'], []]);
    expect(marked(after, result.after)).toEqual([[], [], ['A new closing line.']]);
  });

  it('marks a rewritten paragraph whole rather than scattering marks between a few kept words', () => {
    const before = ['The team met every week to plan the next build.'];
    const after = ['Players govern a nation and vote on the policies.'];
    const result = textChanges(before, after);
    expect(marked(before, result.before)).toEqual([[before[0]]]);
    expect(marked(after, result.after)).toEqual([[after[0]]]);
  });

});

describe("what the page doesn't show, and which pictures changed", () => {
  it('lists the unshown fields that differ, by their labels in the editor', () => {
    expect(unshownChanges({ blurb: 'Old line', sole: ['dev'], title: 'A' }, { blurb: 'New line', sole: ['dev'], title: 'B' })).toEqual([{ label: 'Card line', before: 'Old line', after: 'New line' }]);
  });

  it('outlines pictures only one side uses, and replaced ones on both sides', () => {
    expect(changedMedia(['a.webp', 'b.webp', 'c.webp'], ['b.webp', 'c.webp', 'd.webp'], ['c.webp'])).toEqual({ before: ['a.webp', 'c.webp'], after: ['c.webp', 'd.webp'] });
  });

  it('builds the outline rule from the paths, quoted', () => {
    expect(outlineCss([], 'red')).toBe('');
    expect(outlineCss(['src/content/games/a b.webp'], 'red')).toBe('[data-path="src/content/games/a b.webp"] { outline: 4px solid red; outline-offset: -4px; }');
  });
});

describe('settings and the game order', () => {
  const theme = (bg: string) => JSON.stringify({ colors: { bg: { label: 'Page background', value: bg }, text: { label: 'Text', value: '#fff' } } });

  it('lists changed colors by their labels, then changed site fields by name', () => {
    const site = (region: string, skills: string[]) => JSON.stringify({ title: 'Roger', location: { region }, specialties: skills });
    expect(settingsChanges([theme('#151515'), theme('#202020')], [site('RJ', ['Unity']), site('SP', ['Unity', 'C#'])])).toEqual([
      { label: 'Page background', before: '#151515', after: '#202020', color: true },
      { label: 'Location region', before: 'RJ', after: 'SP' },
      { label: 'Specialties', before: 'Unity', after: 'Unity, C#' },
    ]);
  });

  it('reads a missing or broken file as empty', () => {
    expect(settingsChanges([undefined, '{'], [undefined, undefined])).toEqual([]);
  });

  it('tells added, removed and moved games apart', () => {
    expect(orderChanges(['a', 'b', 'c', 'd'], ['b', 'a', 'c', 'e'])).toEqual({ added: ['e'], removed: ['d'], moved: ['a'] });
  });
});

describe('phraseChanges', () => {
  const marked = (lines: string[], spans: Span[][]) => lines.map((line, index) => spans[index].map(([from, to]) => line.slice(from, to)));

  it("doesn't mark what only moved, wherever its lines break", () => {
    const before = ['Red Game', 'Built the combat and the', 'enemy AI.', 'Blue Game', 'Wrote every line of dialogue.'];
    const after = ['Blue Game', 'Wrote every line', 'of dialogue.', 'Red Game', 'Built the combat and the enemy AI.'];
    const result = phraseChanges(before, after);
    expect([...result.before, ...result.after].flat()).toEqual([]);
  });

  it('marks an edited word alone, and a different sentence whole, with the little words both have', () => {
    const before = ['In it I designed five bosses for a space game.', 'Led a team in Unity on a tight schedule.'];
    const after = ['In it I designed six bosses for a space game.', 'Wrote a story in Ink about old friends.'];
    const result = phraseChanges(before, after);
    expect(marked(before, result.before)).toEqual([['five'], ['Led a team in Unity on a tight schedule.']]);
    expect(marked(after, result.after)).toEqual([['six'], ['Wrote a story in Ink about old friends.']]);
  });

  it('tells C# from C++, and leaves bullets alone', () => {
    const result = phraseChanges(['• Tools: Unity and C#'], ['◦ Tools: Unity and C++']);
    expect(marked(['• Tools: Unity and C#'], result.before)).toEqual([['#']]);
    expect(marked(['◦ Tools: Unity and C++'], result.after)).toEqual([['++']]);
  });
});
