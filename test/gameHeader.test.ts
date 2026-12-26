import { describe, expect, it } from 'vitest';
import { embedFrom, firstTab, headerModel, yearRange } from '../src/content/gameHeader.ts';
import type { Schema } from '../src/content/schema.ts';

const schema = {
  categories: [
    { id: 'client', label: 'Client', plural: 'Clients' },
    { id: 'role', label: 'Role', plural: 'Roles' },
    { id: 'genre', label: 'Genre', plural: 'Genres' },
    { id: 'technology', label: 'Technology', plural: 'Technologies' },
  ],
  tags: [
    { id: 'ludomancer', label: 'Ludomancer Studio', category: 'client' },
    { id: 'game designer', label: 'Game Designer', category: 'role' },
    { id: 'horror', label: 'Horror', category: 'genre' },
    { id: 'narrative', label: 'Narrative', category: 'genre' },
    { id: 'unity', label: 'Unity', category: 'technology' },
  ],
  stores: [
    { field: 'urlSteam', label: 'Steam' },
    { field: 'urlItchIo', label: 'itch.io' },
  ],
} as unknown as Schema;

describe('game page header', () => {
  const model = headerModel(
    {
      title: 'BLINC:<br>Requiem',
      startDate: 2025,
      endDate: '2026-03-01',
      team: 5,
      tags: ['ludomancer', 'game designer', 'narrative', 'horror', 'unity'],
      video: 'https://www.youtube.com/embed/L2t4TdRyihI',
      description: 'First &amp; second.<br><br>Next paragraph.',
      urlSteam: '<iframe src="https://store.steampowered.com/widget/123/" width="646" height="190"><a href="https://store.steampowered.com/app/123">Steam</a></iframe>',
      urlItchIo: 'https://egito.itch.io/game',
    },
    schema,
  );

  it('builds the facts the way the site does: one summary row, then a row per category, no roles', () => {
    expect(model.summary).toEqual([
      { id: 'date', label: 'Date', value: '2025 – 2026' },
      { id: 'team', label: 'Team', value: '5' },
      { id: 'client', label: 'Client', value: 'Ludomancer Studio' },
      { id: 'technology', label: 'Technology', value: 'Unity' },
    ]);
    expect(model.rows).toEqual([{ id: 'genre', label: 'Genres', value: 'Horror · Narrative' }]);
  });

  it('takes the cover from the img field, whatever the game is called', () => {
    const coverFor = (img?: unknown) => headerModel({ title: 'Snake', img }, null).cover;
    expect(coverFor('./snake.webp')).toBe('src/content/games/snake.webp');
    expect(coverFor('./pong/ball.webp')).toBe('src/content/games/pong/ball.webp');
    expect(coverFor('./shared/logo.webp')).toBe('src/content/games/shared/logo.webp');
    // The site's own pictures, clips and addresses aren't the panel's to show.
    for (const img of [undefined, '', 3, 'snake.webp', './snake.mp4', '../../assets/banner.webp', './../../assets/banner.webp', 'https://x.com/a.webp']) expect(coverFor(img)).toBeNull();
  });

  it('keeps text as plain lines and paragraphs', () => {
    expect(model.title).toEqual(['BLINC:', 'Requiem']);
    expect(model.description).toEqual([['First & second.'], ['Next paragraph.']]);
  });

  it('offers the trailer and the cover, and a store widget and a store link', () => {
    expect(model.tabs).toEqual(['video', 'cover']);
    expect(model.storeEmbeds).toEqual([{ src: 'https://store.steampowered.com/widget/123/', width: 646, height: 190, label: 'Steam' }]);
    expect(model.storeLinks).toEqual([{ url: 'https://egito.itch.io/game', label: 'itch.io' }]);
  });
});

describe('embeds', () => {
  it('reads an itch.io snippet down to its address and size, in the site background', () => {
    const snippet = '<iframe frameborder="0" src="https://itch.io/embed-upload/14968342?color=000000" allowfullscreen="" width="980" height="620"><a href="https://x.itch.io/y">Play</a></iframe>';
    expect(embedFrom(snippet, ['itch.io'], '#151515')).toEqual({ src: 'https://itch.io/embed-upload/14968342?color=151515', width: 980, height: 620 });
  });

  it('refuses any host that is not on the list, and anything but https', () => {
    expect(embedFrom('<iframe src="https://evil.example/x"></iframe>', ['itch.io'])).toBeUndefined();
    expect(embedFrom('<iframe src="javascript:alert(1)"></iframe>', ['itch.io'])).toBeUndefined();
    expect(embedFrom('http://itch.io/embed-upload/1', ['itch.io'])).toBeUndefined();
    expect(embedFrom('https://itch.io.evil.example/x', ['itch.io'])).toBeUndefined();
    expect(headerModel({ video: 'https://evil.example/embed/x' }, null).tabs).toEqual(['cover']);
  });
});

describe('dates and tabs', () => {
  it('writes years the way the site does', () => {
    expect(yearRange(2024, 2024)).toBe('2024');
    expect(yearRange('2023-05-01', undefined)).toBe('2023');
    expect(yearRange(undefined, undefined)).toBeUndefined();
  });

  it('opens on the build on a desktop, never on a phone', () => {
    expect(firstTab(['game', 'video', 'cover'], false)).toBe('game');
    expect(firstTab(['game', 'video', 'cover'], true)).toBe('video');
    expect(firstTab(['game', 'cover'], true)).toBe('cover');
  });
});
