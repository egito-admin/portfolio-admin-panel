import { describe, expect, it } from 'vitest';
import type { Member } from '../src/api.ts';
import { inside, middleOf, sideOf } from '../src/content/crop.ts';
import { inSupabase, onGitHub } from '../src/content/storage.ts';

describe('onGitHub', () => {
  it('sorts the files by what they are for, biggest first, and counts each once', () => {
    const groups = onGitHub(
      'abc',
      [
        { path: 'src/content/games/destrua.webp', size: 100 },
        { path: 'src/content/games/destrua/boot.webp', size: 300 },
        { path: 'src/content/games/shared/map.webp', size: 50 },
        { path: 'public/Test_CV.pdf', size: 60 },
        { path: 'src/assets/banner.webp', size: 20 },
        { path: 'src/assets/banner.webp', size: 19 },
        { path: 'src/assets/hero/destrua-720.mp4', size: 900 },
      ],
      () => 'Destrua',
    );
    expect(groups.map(({ label, size, files }) => [label, size, files.map((file) => file.name)])).toEqual([
      ['Hero clips', 900, ['destrua-720.mp4']],
      ['Game posts', 400, ['destrua/boot.webp', 'destrua.webp']],
      ['CVs on the site', 60, ['Test_CV.pdf']],
      ['Shared pictures and clips', 50, ['shared/map.webp']],
      ['Header, link preview and cursors', 20, ['banner.webp']],
    ]);
    expect(groups[1]!.files[0]).toMatchObject({ of: 'Destrua', href: expect.stringContaining('/abc/src/content/games/destrua/boot.webp') });
  });
});

describe('inSupabase', () => {
  const person = { userId: 'u', role: 'owner', email: null, displayName: 'Ana', color: '#ffffff', icon: 'x'.repeat(10) } satisfies Member;
  const stored = {
    files: [
      { bucket: 'portfolio-media', name: 'src/content/games/a/new.webp', size: 5 },
      { bucket: 'portfolio-media', name: 'src/content/games/a/old.webp', size: 4 },
      { bucket: 'cv-files', name: 'cv1/sent.pdf', size: 70 },
      { bucket: 'cv-files', name: 'cv1/files/f1', size: 40 },
      { bucket: 'cv-files', name: 'gone/packages/pkg.tar.gz', size: 30 },
      { bucket: 'alpha', name: 'content.json', size: 20 },
      { bucket: 'something-new', name: 'x.bin', size: 1 },
    ],
    cvs: [{ id: 'cv1', name: 'Main CV', size: 25 }],
    database: 0,
  };
  const groups = inSupabase(stored, [person, { ...person, icon: null }], [{ object: 'cv1/files/f1', path: 'photo.png' }], new Set(['src/content/games/a/new.webp']));
  const files = Object.fromEntries(groups.map((group) => [group.label, group.files]));

  it('leaves nothing out', () => {
    expect(groups.reduce((sum, group) => sum + group.size, 0)).toBe(170 + 25 + 10);
  });
  it('says what each file is and which CV has it', () => {
    expect(files['PDFs kept of the CVs']).toEqual([{ name: 'The PDF that was sent', of: 'Main CV', size: 70, href: '#/cvs/cv1' }]);
    expect(files['Files the CVs use']![0]).toMatchObject({ name: 'photo.png', of: 'Main CV' });
    expect(files['Typst packages kept with sent CVs']![0]).toMatchObject({ of: 'A deleted CV', href: undefined });
    expect(files["Wander's content"]).toHaveLength(1);
    expect(files["People's icons"]).toEqual([{ name: 'Ana', size: 10 }]);
  });
  it('tells an upload waiting for its commit from one left behind', () => {
    expect(files['Uploads waiting to be committed']).toEqual([
      { name: 'a/new.webp', size: 5, href: '#/changes' },
      { name: 'a/old.webp', size: 4, of: 'Left behind, no change uses it' },
    ]);
  });
});

describe("an icon's crop", () => {
  const size = { width: 1600, height: 900 };
  it('starts as the biggest square in the middle, and never leaves the picture', () => {
    expect(middleOf(size)).toEqual({ x: 800, y: 450, zoom: 1 });
    expect(sideOf(size, 1)).toBe(900);
    expect(inside(size, { x: -50, y: 9999, zoom: 1 })).toEqual({ x: 450, y: 450, zoom: 1 });
    expect(inside(size, { x: 0, y: 0, zoom: 2 })).toEqual({ x: 225, y: 225, zoom: 2 });
    expect(inside(size, { x: 800, y: 450, zoom: 99 }).zoom).toBe(8);
  });
});
