/**
 * Several people saving the same files against a database that takes a save only over the
 * version it names, the way portfolio_changes and changeStore do. However their saves
 * interleave, what anyone typed has to be there at the end.
 */
import { describe, expect, it } from 'vitest';
import type { Change, ChangeKind } from '../src/api.ts';
import { mergeFile } from '../src/content/merge.ts';
import { SavedChanges, type BranchFile, type ChangeStore } from '../src/saving.ts';

const PAGE = 'src/content/games/a.mdx';
const START = '---\ntitle: "A"\n---\n\nFirst.\n\nSecond.\n\nThird.\n';

class Database {
  rows = new Map<string, Change>();
  branch = new Map<string, BranchFile>([[PAGE, { sha: 'one', content: START }]]);
  private clock = 0;
  /** What to do right before the next write arrives. */
  before: (() => void) | null = null;
  pause: () => Promise<void> = async () => {};
  isDown = false;

  put(user: string, path: string, kind: ChangeKind, content: string | null, baseSha: string | null): Change {
    const row: Change = { path, kind, content, baseSha, updatedBy: user, updatedAt: String(++this.clock).padStart(6, '0'), readyAt: null, readyBy: null, approvedAt: null, approvedBy: null, reviewNote: null, notedBy: null, notedAt: null };
    this.rows.set(path, row);
    return row;
  }
  commit() {
    for (const row of this.rows.values()) {
      if (row.kind === 'delete') this.branch.delete(row.path);
      else this.branch.set(row.path, { sha: `sha ${++this.clock}`, content: row.content! });
    }
    this.rows.clear();
  }
  text = (path = PAGE) => this.rows.get(path)?.content ?? this.branch.get(path)?.content;

  store(user: string): ChangeStore {
    const arrive = async () => {
      await this.pause();
      if (this.isDown) throw new Error('No connection');
      this.before?.();
      this.before = null;
    };
    const isThere = (over: Change) => this.rows.get(over.path)?.updatedAt === over.updatedAt;
    return {
      all: async () => (await this.pause(), [...this.rows.values()]),
      one: async (path) => (await this.pause(), this.rows.get(path) ?? null),
      write: async ({ path, kind, content, baseSha }, over) => {
        await arrive();
        const row = (over ? isThere(over) : !this.rows.has(path)) ? this.put(user, path, kind, content, baseSha) : null;
        await this.pause();
        return row;
      },
      upload: async (path, _file, _type, baseSha) => this.put(user, path, 'file', null, baseSha),
      drop: async (change) => {
        await arrive();
        return isThere(change) && this.rows.delete(change.path);
      },
    };
  }

  /** Someone with the panel open. */
  async open(user: string) {
    const saved: SavedChanges = new SavedChanges({ store: this.store(user), readBranch: async () => new Map(this.branch), tell: () => {} });
    saved.me = user;
    await saved.load();
    return saved;
  }
}

const shown = (saved: SavedChanges, path = PAGE) => saved.changes.find((change) => change.path === path)?.content;

describe('saving over someone else', () => {
  it('puts both edits together, and says whose it ran into', async () => {
    const db = new Database();
    const [ana, bia] = [await db.open('ana'), await db.open('bia')];
    expect(await ana.save(PAGE, START.replace('First.', 'First, by Ana.'))).toBeNull();
    expect(await bia.save(PAGE, START.replace('Third.', 'Third, by Bia.'))).toEqual({ by: 'ana', both: [] });
    const both = START.replace('First.', 'First, by Ana.').replace('Third.', 'Third, by Bia.');
    expect(db.text()).toBe(both);
    expect(shown(bia)).toBe(both);
    // Ana goes on from her own version, not knowing.
    expect(await ana.save(PAGE, START.replace('First.', 'First, by Ana!'))).toEqual({ by: 'bia', both: [] });
    expect(db.text()).toBe(both.replace('Ana.', 'Ana!'));
  });

  it('names what both changed', async () => {
    const db = new Database();
    const [ana, bia] = [await db.open('ana'), await db.open('bia')];
    await ana.save(PAGE, START.replace('"A"', '"Ana"'));
    expect(await bia.save(PAGE, START.replace('"A"', '"Bia"'))).toEqual({ by: 'ana', both: ['the title'] });
    expect(db.text()).toContain('"Bia"');
  });

  it('starts from the newest commit when the change was published meanwhile', async () => {
    const db = new Database();
    const [ana, bia] = [await db.open('ana'), await db.open('bia')];
    await ana.save(PAGE, START.replace('First.', 'Ana.'));
    await bia.save(PAGE, START.replace('First.', 'Ana.').replace('Second.', 'Bia.'));
    db.commit();
    await bia.save(PAGE, db.text()!.replace('Third.', 'Bia again.'));
    expect(db.text()).toBe(START.replace('First.', 'Ana.').replace('Second.', 'Bia.').replace('Third.', 'Bia again.'));
    // Built on the commit, so the next one takes it.
    expect(db.rows.get(PAGE)!.baseSha).toBe(db.branch.get(PAGE)!.sha);
  });

  it('is no change once a text is back to what the branch has', async () => {
    const db = new Database();
    const ana = await db.open('ana');
    await ana.save(PAGE, `${START}More.\n`);
    await ana.save(PAGE, START);
    expect(db.rows.size).toBe(0);
    expect(ana.changes).toEqual([]);
  });

  it("doesn't bring back a game someone deleted, or save over one someone just made", async () => {
    const db = new Database();
    const [ana, bia] = [await db.open('ana'), await db.open('bia')];
    await ana.remove(PAGE);
    await expect(bia.save(PAGE, `${START}More.\n`, START)).rejects.toThrow('deleted this');
    await expect(bia.save(PAGE, `${START}More, again.\n`, `${START}More.\n`)).rejects.toThrow('deleted this');
    expect(db.rows.get(PAGE)!.kind).toBe('delete');
    const other = PAGE.replace('a.mdx', 'b.mdx');
    await ana.save(other, 'by Ana');
    await expect(bia.save(other, 'by Bia')).rejects.toThrow('just made');
    expect(db.text(other)).toBe('by Ana');
  });

  it("doesn't throw away or delete a version nobody here has seen", async () => {
    const db = new Database();
    const [ana, bia] = [await db.open('ana'), await db.open('bia')];
    await ana.save(PAGE, START.replace('First.', 'Ana.'));
    await expect(bia.remove(PAGE)).rejects.toThrow("wasn't deleted");
    const seen = bia.changes[0];
    await ana.save(PAGE, START.replace('First.', 'Ana again.'));
    await expect(bia.discard(seen)).rejects.toThrow("wasn't thrown away");
    expect(db.text()).toContain('Ana again.');
    // Now it's been seen.
    await bia.discard(bia.changes[0]);
    expect(db.text()).toBe(START);
    // Ana throws away what's already gone, which is fine.
    await ana.discard(ana.changes[0]);
    expect(ana.changes).toEqual([]);
  });

  it("says so when the role can't change a file, which the database answers like a newer version", async () => {
    const db = new Database();
    const ana = await db.open('ana');
    await ana.save(PAGE, `${START}More.\n`);
    const store = db.store('eva');
    const eva = new SavedChanges({ store: { ...store, write: async () => null }, readBranch: async () => db.branch, tell: () => {} });
    await eva.load();
    await expect(eva.save(PAGE, START.replace('First.', 'Eva.'))).rejects.toThrow("can't change");
  });
});

describe('an edit that could not be saved', () => {
  it('stays on the screen and goes with the next one, on top of what others saved', async () => {
    const db = new Database();
    const [ana, bia] = [await db.open('ana'), await db.open('bia')];
    db.isDown = true;
    await expect(ana.save(PAGE, START.replace('First.', 'Ana.'))).rejects.toThrow('No connection');
    expect(shown(ana)).toContain('Ana.');
    db.isDown = false;
    await bia.save(PAGE, START.replace('Second.', 'Bia.'));
    await ana.look();
    expect(shown(ana)).toBe(START.replace('First.', 'Ana.').replace('Second.', 'Bia.'));
    await ana.save(PAGE, shown(ana)!.replace('Third.', 'Ana too.'));
    expect(db.text()).toBe(START.replace('First.', 'Ana.').replace('Second.', 'Bia.').replace('Third.', 'Ana too.'));
  });
});

/** A small generator with a seed, so a failure can be run again. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('three people in the same game', () => {
  it.concurrent.each(Array.from({ length: 60 }, (_, seed) => seed))('keep everything any of them typed (seed %i)', async (seed) => {
    const next = random(seed);
    const db = new Database();
    db.pause = () => new Promise((resolve) => setTimeout(resolve, next() * 3));
    const typed: string[] = [];
    await Promise.all(
      ['ana', 'bia', 'eva'].map(async (user) => {
        const saved = await db.open(user);
        // An editor: its text, and the version it last sent or took in (GameEditor).
        let [text, seen] = [START, START];
        const takeIn = () => {
          const now = shown(saved) ?? db.branch.get(PAGE)!.content!;
          if (now === seen) return;
          text = mergeFile(PAGE, seen, text, now).text;
          seen = now;
        };
        const waiting: Promise<unknown>[] = [];
        for (let edit = 0; edit < 8; edit++) {
          const word = `${user}${edit}`;
          const words = text.split(/(?<=[.\w])(?=\n\n|\n$)/);
          words.splice(1 + Math.floor(next() * (words.length - 1)), 0, next() < 0.5 ? ` ${word}.` : `\n\n${word}.`);
          text = words.join('');
          typed.push(word);
          if (next() < 0.7) {
            const before = seen;
            seen = text;
            waiting.push(saved.save(PAGE, text, before));
          }
          await db.pause();
          if (next() < 0.3) await saved.look();
          takeIn();
        }
        await Promise.all(waiting);
        takeIn();
        await saved.save(PAGE, text, seen);
      }),
    );
    for (const word of typed) expect(db.text()!.split(new RegExp(`\\b${word}\\b`)).length - 1, `${word} in\n${db.text()}`).toBe(1);
  });
});
