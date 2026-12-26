import { describe, expect, it } from 'vitest';
import { mergeOrder, mockState, staleCovers } from '../src/content/mockState.ts';

const page = (frontmatter: string) => `---\n${frontmatter}\n---\n\nBody.\n`;

describe('mock state', () => {
  const state = mockState({
    themeJson: JSON.stringify({ colors: { bg: { value: '#101010' } } }),
    siteJson: JSON.stringify({ title: 'Roger Egito', skills: 'Game Designer', email: 'a@b.c', location: { region: 'RJ', country: 'Brazil' }, timezone: 'UTC-03:00', bio: 'not shown', about: { first: 'One.\n\nTwo.', second: 'Three.' } }),
    pages: {
      'blinc-requiem': page('title: "BLINC:<br>Requiem"\nblurb: A visual novel.'),
      destrua: page('title: DESTRUA\ndescription: "First paragraph &amp; more.<br><br>Second."'),
    },
    order: ['destrua', 'blinc-requiem'],
    covers: { destrua: 'https://example.com/cover.webp' },
    can: { games: true, site: false },
  });

  it('turns titles into plain lines, and falls back to the description for the card line', () => {
    expect(state.games['blinc-requiem']).toEqual({ title: 'BLINC:\nRequiem', blurb: 'A visual novel.', cover: undefined });
    expect(state.games.destrua).toEqual({ title: 'DESTRUA', blurb: 'First paragraph & more.', cover: 'https://example.com/cover.webp' });
  });

  it('writes the site text the way the hero shows it, and only the fields it shows', () => {
    expect(state.site).toEqual({ title: 'Roger Egito', skills: 'Game Designer', email: 'a@b.c', location: 'RJ, Brazil | UTC-03:00', 'about.first': 'One.\n\nTwo.', 'about.second': 'Three.' });
    expect(state.theme).toEqual({ '--color-bg': '#101010' });
  });
});

describe('order from the mock', () => {
  it('takes the page order and keeps games the page lacked at the end', () => {
    expect(mergeOrder(['b', 'a'], ['a', 'b', 'c'])).toEqual(['b', 'a', 'c']);
    expect(mergeOrder(['x', 'b', 'a'], ['a', 'b'])).toEqual(['b', 'a']);
  });
});

describe('covers the page in the frame has old or none of', () => {
  it('takes a replaced cover, another picture, one only on the draft, a page only there and a new game, and leaves the rest built', () => {
    const own = (slug: string) => `src/content/games/${slug}.webp`;
    const order = ['hotel-77', 'destrua', 'cursed-blight', 'new-one', 'covid-35', 'prison-break', 'no-cover', 'same'];
    expect(
      staleCovers(order, {
        now: (slug) => (slug === 'no-cover' ? null : slug === 'prison-break' ? 'src/content/games/prison-break/cell.webp' : own(slug)),
        built: (slug) => (slug === 'new-one' ? null : own(slug)),
        replaced: (path) => path === own('hotel-77'),
        unpublished: [own('destrua'), 'src/content/games/covid-35.mdx', 'src/content/games/same/shot.webp'],
      }),
    ).toEqual(['hotel-77', 'destrua', 'new-one', 'covid-35', 'prison-break']);
  });
});
