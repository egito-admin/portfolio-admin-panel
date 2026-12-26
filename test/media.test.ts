import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canPutBack, isHeavy, isUnused, mediaLibrary, sizeLabel, usedByOthers } from '../src/content/media.ts';
import { freeName, GAMES_DIR } from '../src/content/paths.ts';

const at = (path: string) => `${GAMES_DIR}/${path}`;
const page = (slug: string, body = '') => ({ path: at(`${slug}.mdx`), sha: 'a', content: `---\ntitle: ${slug}\nimg: ./${slug}.webp\n---\n\n${body}\n` });
const media = (...paths: string[]) => paths.map((path) => ({ path: at(path), sha: 'a', size: 1000 }));
const text = (slug: string, body: string) => ({ path: at(`${slug}.mdx`), kind: 'text' as const, content: page(slug, body).content });
const change = (path: string, kind: 'file' | 'delete') => ({ path: at(path), kind, content: null });
const byName = (files: ReturnType<typeof mediaLibrary>) => Object.fromEntries(files.map((file) => [file.path.slice(GAMES_DIR.length + 1), file]));

describe('mediaLibrary', () => {
  it('finds covers, hover clips and pictures in sections, and flags the rest', () => {
    const files = byName(
      mediaLibrary(
        {
          files: [page('destrua', '<Work section="designer">\n\n<Media image="destrua/boot.webp" alt="Boot">\n\nText\n\n</Media>\n\n</Work>')],
          media: media('destrua.webp', 'destrua.mp4', 'destrua/boot.webp', 'destrua/old_shot.webp'),
        },
        [],
      ),
    );
    expect(files['destrua.webp'].usedBy).toEqual(['destrua']);
    expect(files['destrua.mp4'].usedBy).toEqual(['destrua']);
    expect(files['destrua/boot.webp'].usedBy).toEqual(['destrua']);
    expect(isUnused(files['destrua/old_shot.webp'])).toBe(true);
  });

  it("doesn't take a file for another whose name ends the same", () => {
    const files = byName(mediaLibrary({ files: [page('a', '<Media image="a/big-map.webp" alt="">\n\n</Media>')], media: media('a/map.webp', 'a/big-map.webp') }, []));
    expect(isUnused(files['a/map.webp'])).toBe(true);
    expect(isUnused(files['a/big-map.webp'])).toBe(false);
  });

  it('follows saved changes: an upload, an edit that starts or stops using a file, a replacement', () => {
    const content = { files: [page('a', '<Media image="a/one.webp" alt="">\n\n</Media>')], media: media('a.webp', 'a/one.webp') };
    const files = byName(mediaLibrary(content, [text('a', '<Media image="a/two.webp" alt="">\n\n</Media>'), change('a/two.webp', 'file'), change('a.webp', 'file')]));
    expect(isUnused(files['a/one.webp'])).toBe(true);
    expect(files['a/two.webp']).toMatchObject({ usedBy: ['a'], waiting: 'added', size: undefined });
    expect(files['a.webp']).toMatchObject({ waiting: 'replaced', size: undefined });
  });

  it('knows which of a game\'s files others use, as a cover or in a write-up', () => {
    const cobra = { path: at('cobra.mdx'), sha: 'a', content: '---\ntitle: Cobra\nimg: ./snake/win.webp\n---\n\nText\n' };
    const content = { files: [page('snake', '<Media image="snake/own.webp" alt="">\n\n</Media>'), cobra, page('pong', '<Media image="snake/map.webp" alt="">\n\n</Media>')], media: media('snake.webp', 'snake/win.webp', 'snake/own.webp', 'snake/map.webp', 'pong.webp') };
    expect(usedByOthers(mediaLibrary(content, []), 'snake')).toEqual([{ path: at('snake/map.webp'), user: 'pong' }, { path: at('snake/win.webp'), user: 'cobra' }]);
    expect(usedByOthers(mediaLibrary(content, []), 'pong')).toEqual([]);
  });

  it("keeps a file another game's committed page still names", () => {
    const content = { files: [page('a', '<Media image="b/map.webp" alt="">\n\n</Media>'), page('b')], media: media('b/map.webp') };
    expect(byName(mediaLibrary(content, [text('a', 'No picture now.')]))['b/map.webp'].usedBy).toEqual(['a']);
  });

  it('lists a deleted file until the commit, and only offers it back when its game stays', () => {
    const content = { files: [page('a'), page('b')], media: media('a/old.webp', 'b/old.webp') };
    const files = byName(mediaLibrary(content, [change('a/old.webp', 'delete'), change('b/old.webp', 'delete'), change('b.mdx', 'delete')]));
    const exists = (path: string) => path !== at('b.mdx');
    expect(files['a/old.webp'].waiting).toBe('deleted');
    expect(isUnused(files['a/old.webp'])).toBe(false);
    expect(canPutBack(files['a/old.webp'], exists)).toBe(true);
    expect(canPutBack(files['b/old.webp'], exists)).toBe(false);
  });

  it('knows which games use a shared file, and always offers a deleted one back', () => {
    const content = { files: [page('a', '<Media image="shared/logo.webp" alt="">\n\n</Media>'), page('b', '<Media image="shared/logo.webp" alt="">\n\n</Media>')], media: media('shared/logo.webp', 'shared/old.webp') };
    const files = byName(mediaLibrary(content, [change('shared/old.webp', 'delete')]));
    expect(files['shared/logo.webp']).toMatchObject({ folder: 'shared', usedBy: ['a', 'b'] });
    expect(canPutBack(files['shared/old.webp'], () => false)).toBe(true);
  });

  it("takes an upload's size from the bucket, over the committed file's", () => {
    const content = { files: [page('a')], media: media('a.webp', 'a.mp4') };
    const files = byName(mediaLibrary(content, [change('a.webp', 'file')], new Map([[at('a.webp'), 700_000]])));
    expect(files['a.webp']).toMatchObject({ waiting: 'replaced', size: 700_000 });
    expect(files['a.mp4'].size).toBe(1000);
  });

  it('flags heavy pictures and clips, each by its own limit', () => {
    expect(isHeavy({ path: 'a.webp', size: 500_000 })).toBe(false);
    expect(isHeavy({ path: 'a.webp', size: 500_001 })).toBe(true);
    expect(isHeavy({ path: 'a.png', size: 500_001 })).toBe(true);
    expect(isHeavy({ path: 'a.mp4', size: 3_000_000 })).toBe(false);
    expect(isHeavy({ path: 'a.mp4', size: 3_000_001 })).toBe(true);
    expect(isHeavy({ path: 'a.mp4', size: undefined })).toBe(false);
    expect(isHeavy({ path: 'public/cv.pdf', size: 9_000_000 })).toBe(false);
  });

  it('writes sizes the way people read them', () => {
    expect([0, 300, 1600, 341282, 3951118].map(sizeLabel)).toEqual(['0 kB', '1 kB', '2 kB', '341 kB', '4.0 MB']);
  });
});

describe('freeName', () => {
  it('numbers a name until nothing has it', () => {
    const taken = new Set(['a/lobby.webp', 'a/lobby-2.webp']);
    expect(freeName('a/lobby.webp', (path) => taken.has(path))).toBe('a/lobby-3.webp');
    expect(freeName('a/lobby.mp4', (path) => taken.has(path))).toBe('a/lobby.mp4');
  });
});

const gamesDir = process.env.PORTFOLIO_GAMES ?? join(import.meta.dirname, '../../roger-egito.github.io/src/content/games');
describe.skipIf(!existsSync(gamesDir))('the real games', () => {
  it('finds every file a page names', () => {
    const names = readdirSync(gamesDir, { recursive: true }).map((name) => String(name).replaceAll('\\', '/'));
    const files = names.filter((name) => name.endsWith('.mdx')).map((name) => ({ path: at(name), sha: 'a', content: readFileSync(join(gamesDir, name), 'utf8') }));
    const library = mediaLibrary({ files, media: media(...names.filter((name) => /\.(webp|mp4)$/.test(name))) }, []);
    const tagged = files.flatMap((file) => [...file.content.matchAll(/<Media (?:image|video)="([^"]+)"/g)].map((match) => at(match[1])));
    const used = new Set(library.filter((file) => file.usedBy.length).map((file) => file.path));
    expect(tagged.filter((path) => !used.has(path))).toEqual([]);
    console.log(`${library.length} files, unused: ${library.filter(isUnused).map((file) => file.path.slice(GAMES_DIR.length + 1)).join(', ') || 'none'}`);
  });
});
