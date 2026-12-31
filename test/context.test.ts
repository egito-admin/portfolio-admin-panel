import { describe, expect, it, vi } from 'vitest';
import { filesIn, foldersIn, newPath, topFolder, trailTo } from '../src/content/contextFiles.ts';
import { headingsOf, renderMarkdown } from '../src/content/markdown.ts';
import { ContextText, type Standing } from '../src/contextText.ts';

const PATHS = ['_Career/START.md', '_Career/projects/snake.md', '_Career/projects/old/pong.md', '_Career/rules/cv.md'];

describe("the context's folders", () => {
  it('lists what is right inside a folder', () => {
    expect(foldersIn(PATHS, '')).toEqual(['_Career']);
    expect(foldersIn(PATHS, '_Career')).toEqual(['_Career/projects', '_Career/rules']);
    expect(filesIn(PATHS, '_Career/projects')).toEqual(['_Career/projects/snake.md']);
    expect(foldersIn(['_Career/x.md', '_Careers/y/z.md'], '_Career')).toEqual([]);
  });

  it('starts from the folder everything is in', () => {
    expect(topFolder(PATHS)).toBe('_Career');
    expect(topFolder([...PATHS, 'notes.md'])).toBe('');
    expect(topFolder([])).toBe('');
    expect(trailTo('_Career/projects/old', '_Career')).toEqual(['_Career', '_Career/projects', '_Career/projects/old']);
    expect(trailTo('_Career', '_Career')).toEqual(['_Career']);
  });

  it('makes a path only the database takes', () => {
    expect(newPath('_Career/projects', 'new game')).toBe('_Career/projects/new-game.md');
    expect(newPath('', 'a/b.md')).toBe('a/b.md');
    expect([newPath('a', ''), newPath('a', '../b'), newPath('a', 'n\u00e3o'), newPath('a', 'x'.repeat(200))]).toEqual([null, null, null, null]);
  });
});

describe('the lines of a file', () => {
  it('says where each block starts, and only when asked', () => {
    expect(renderMarkdown('# One\n\nTwo\n\n- three', 'a.md', true)).toContain('<p data-line="3">Two</p>');
    expect(renderMarkdown('# One\n\nTwo', 'a.md')).not.toContain('data-line');
    expect(headingsOf('# One\n\ntext\n\n### Two *b*')).toEqual([{ label: 'One', level: 1, line: 1 }, { label: 'Two *b*', level: 3, line: 5 }]);
  });
});

/** The database's side: takes a save only over the newest revision. */
function store(content: string) {
  const now: Standing = { file: { path: 'a.md', content, version: 1, updated_at: '' }, waiting: null };
  const say = (text: string, author: string) => {
    now.waiting = text === now.file!.content ? null : { id: 'one', revision: (now.waiting?.revision ?? 0) + 1, content: text, author, through_app: false };
    return now.waiting;
  };
  return {
    now,
    say,
    read: vi.fn(async () => ({ ...now })),
    save: vi.fn(async (_path: string, base: number, text: string, seen: number) => (base !== now.file!.version || seen !== (now.waiting?.revision ?? 0) ? { isLate: true as const } : { isLate: false as const, waiting: say(text, 'me') })),
  };
}
const TEXT = 'First paragraph.\n\nSecond paragraph.\n';

describe('writing in a context file', () => {
  it('saves over what it read, and takes the change back when the text is the published one', async () => {
    const files = store(TEXT);
    const doc = new ContextText('a.md', files, () => {});
    await doc.read();
    expect([doc.text, doc.isSaved]).toEqual([TEXT, true]);
    doc.type(`${TEXT}More.\n`);
    expect(doc.isSaved).toBe(false);
    await doc.flush();
    expect([files.now.waiting!.content, doc.standing!.waiting!.revision, doc.isSaved]).toEqual([`${TEXT}More.\n`, 1, true]);
    await doc.replace(TEXT);
    expect([files.now.waiting, doc.standing!.waiting]).toEqual([null, null]);
  });

  it("puts what was typed on top of someone else's save, and says so", async () => {
    const files = store(TEXT);
    const doc = new ContextText('a.md', files, () => {});
    await doc.read();
    files.say(TEXT.replace('Second', 'Another'), 'them');
    doc.type(TEXT.replace('First', 'My first'));
    await doc.flush();
    expect(files.now.waiting!.content).toBe('My first paragraph.\n\nAnother paragraph.\n');
    expect([doc.text, doc.met?.by?.author, doc.met?.both, doc.error]).toEqual([files.now.waiting!.content, 'them', [], null]);
    expect(files.save).toHaveBeenCalledTimes(2);
  });

  it('keeps what was typed when it could not be saved', async () => {
    const files = store(TEXT);
    const doc = new ContextText('a.md', files, () => {});
    await doc.read();
    files.save.mockRejectedValueOnce(new Error('offline'));
    doc.type('Mine.\n');
    await expect(doc.flush()).rejects.toThrow('offline');
    expect([doc.text, doc.isSaved, doc.error]).toEqual(['Mine.\n', false, 'offline']);
    await doc.read();
    expect(doc.error).toBe('offline');
    await doc.flush();
    expect([files.now.waiting!.content, doc.error]).toEqual(['Mine.\n', null]);
  });
});
