import { describe, expect, it } from 'vitest';
import { toCopy } from '../src/content/views.ts';

const big = { sha: 's1', size: 200_000 };
const at = '2026-12-26T13:00:00.123456+00:00';

describe('the pictures Claude needs a small copy of', () => {
  it('takes the big ones of the games and the header, and nothing else', () => {
    const media = [
      { path: 'src/content/games/snake/a.webp', ...big },
      { path: 'src/assets/banner.webp', ...big },
      { path: 'src/content/games/snake/small.webp', sha: 's2', size: 50_000 },
      { path: 'src/content/games/snake/a.mp4', ...big },
      { path: 'public/Roger_Egito_CV.pdf', ...big },
    ];
    expect(toCopy(media, [], new Map(), {}).map(({ path }) => path)).toEqual(['src/content/games/snake/a.webp', 'src/assets/banner.webp']);
  });

  it('skips one whose copy is of what is there now', () => {
    const path = 'src/content/games/snake/a.webp';
    expect(toCopy([{ path, ...big }], [], new Map(), { [path]: 's1' })).toEqual([]);
    expect(toCopy([{ path, ...big }], [], new Map(), { [path]: 'older' })).toEqual([{ path, sha: 's1', savedAt: null }]);
  });

  it("copies an upload over the draft's, by when it was saved", () => {
    const path = 'src/content/games/snake/a.webp';
    const changes = [{ path, kind: 'file' as const, updatedAt: at }];
    const sizes = new Map([[path, 200_000]]);
    expect(toCopy([{ path, ...big }], changes, sizes, { [path]: 's1' })).toEqual([{ path, sha: null, savedAt: at }]);
    // The database's own way of writing that time.
    expect(toCopy([{ path, ...big }], changes, sizes, { [path]: '2026-12-26 13:00:00.123456+00' })).toEqual([]);
    expect(toCopy([{ path, ...big }], [{ path, kind: 'delete' as const, updatedAt: at }], sizes, {})).toEqual([]);
  });
});
