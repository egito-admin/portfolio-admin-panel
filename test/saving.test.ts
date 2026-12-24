/**
 * Several people saving the same files against a database that takes a save only over the
 * version it names, the way portfolio_changes and changeStore do. However their saves
 * interleave, what anyone typed has to be there at the end.
 */
import { ChangeSet } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import type { Change, ChangeKind } from '../src/api.ts';
import { editsBetween } from '../src/content/diff.ts';
import { mergeFile } from '../src/content/merge.ts';
import { SavedChanges, type BranchFile, type ChangeStore, type Heard } from '../src/saving.ts';

const PAGE = 'src/content/games/a.mdx';
const START = '---\ntitle: "A"\n---\n\nFirst.\n\nSecond.\n\nThird.\n';

/** The one stretch of characters that turns a text into another (portfolio_edit in egito-backend). */
function editOf(before: string, after: string): Heard['edit'] {
  const [a, b] = [[...before], [...after]];
  let from = 0;
  while (from < Math.min(a.length, b.length) && a[from] === b[from]) from++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - from && a.at(-1 - end) === b.at(-1 - end)) end++;
  return { from, to: a.length - end, insert: b.slice(from, b.length - end).join('') };
}

class Database {
  rows = new Map<string, Change>();
  branch = new Map<string, BranchFile>([[PAGE, { sha: 'one', content: START }]]);
  private clock = 0;
  /** Everyone who's told about each save, a moment after it. */
  readonly listening: SavedChanges[] = [];
  /** What to do right before the next write arrives. */
  before: (() => void) | null = null;
  pause: () => Promise<void> = async () => {};
  isDown = false;
  /** Whether an edit is announced with its letters, as the database does it for all but long ones. */
  tellsEdits = true;
  /** How many times someone read a single file. */
  reads = 0;

  put(user: string, path: string, kind: ChangeKind, content: string | null, baseSha: string | null): Change {
    const row: Change = { path, kind, content, baseSha, updatedBy: user, updatedAt: String(++this.clock).padStart(6, '0'), readyAt: null, readyBy: null, approvedAt: null, approvedBy: null, reviewNote: null, notedBy: null, notedAt: null };
    const old = this.rows.get(path);
    this.rows.set(path, row);
    const heard = this.tellsEdits && old?.kind === 'text' && kind === 'text' ? { was: old.updatedAt, edit: editOf(old.content!, content!), row: { ...row, content: null } } : undefined;
    for (const saved of this.listening) void this.pause().then(() => saved.hear(path, row.updatedAt, heard));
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
      one: async (path) => (this.reads++, await this.pause(), this.rows.get(path) ?? null),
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

describe('hearing about a save', () => {
  const told = async () => {
    const db = new Database();
    const [ana, bia] = [await db.open('ana'), await db.open('bia')];
    db.listening.push(ana, bia);
    return { db, ana, bia, settled: () => new Promise((resolve) => setTimeout(resolve, 20)) };
  };

  it("brings someone else's edit in without a save of one's own", async () => {
    const { ana, bia, settled } = await told();
    await ana.save(PAGE, START.replace('First.', 'Ana.'));
    await settled();
    expect(shown(bia)).toBe(START.replace('First.', 'Ana.'));
    expect(bia.shared(PAGE)).toEqual(ana.shared(PAGE));
  });

  it('makes announced edits without reading the file, and reads it when one is missing', async () => {
    const { db, ana, bia, settled } = await told();
    const texts = ['Ana 🎮 one.', 'Ana 🎮🎮 two.', 'Ana.'].map((line) => START.replace('First.', line));
    await ana.save(PAGE, texts[0]);
    await settled();
    db.reads = 0;
    await ana.save(PAGE, texts[1]);
    await ana.save(PAGE, texts[2]);
    await settled();
    expect(db.reads).toBe(0);
    expect(bia.shared(PAGE)).toEqual(ana.shared(PAGE));
    // Bia misses one, so the next is about a version that isn't there.
    db.listening.splice(0);
    await ana.save(PAGE, texts[0]);
    db.listening.push(ana, bia);
    await ana.save(PAGE, texts[1]);
    await settled();
    expect(db.reads).toBe(1);
    expect(bia.shared(PAGE)).toEqual(ana.shared(PAGE));
  });

  it('puts an announced edit under one that is waiting to be saved again', async () => {
    const { db, ana, bia, settled } = await told();
    await ana.save(PAGE, START.replace('First.', 'Ana.'));
    await settled();
    const store = db.store('eva');
    const eva = new SavedChanges({ store: { ...store, write: async () => Promise.reject(new Error('No connection')) }, readBranch: async () => new Map(db.branch), tell: () => {} });
    await eva.load();
    db.listening.push(eva);
    await expect(eva.save(PAGE, shown(eva)!.replace('Third.', 'Eva.'))).rejects.toThrow('No connection');
    await bia.save(PAGE, shown(bia)!.replace('Second.', 'Bia.'));
    await settled();
    expect(shown(eva)).toBe(START.replace('First.', 'Ana.').replace('Second.', 'Bia.').replace('Third.', 'Eva.'));
  });

  it('reads nothing for a save made here, and goes back to the branch when a change is gone', async () => {
    const { db, ana, bia, settled } = await told();
    let reads = 0;
    const store = db.store('eva');
    const eva = new SavedChanges({ store: { ...store, one: (path) => (reads++, store.one(path)) }, readBranch: async () => new Map(db.branch), tell: () => {} });
    await eva.load();
    db.listening.push(eva);
    await eva.save(PAGE, START.replace('First.', 'Eva.'));
    await settled();
    expect(reads).toBe(0);
    await ana.discard(ana.changes[0]);
    await bia.hear(PAGE);
    expect(bia.changes).toEqual([]);
    expect(bia.shared(PAGE)).toEqual({ version: '', text: START });
  });
});

describe('two people typing at once', () => {
  it.concurrent.each(Array.from({ length: 40 }, (_, seed) => seed))('keep every letter in order, at the same place or not (seed %i)', async (seed) => {
    const next = random(seed);
    const db = new Database();
    db.pause = () => new Promise((resolve) => setTimeout(resolve, next() * 4));
    db.tellsEdits = seed % 3 > 0;
    const at = START.indexOf('Second.') + 3;
    const lines = { ana: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', bia: '0123456789!?+=%&@~^|:,/_$€' };
    const places = { ana: at, bia: [at, at, at + 2, START.indexOf('Third.')][seed % 4] };
    const clashes: string[] = [];
    await Promise.all(
      (['ana', 'bia'] as const).map(async (user) => {
        const saved = await db.open(user);
        // An editor: its text, its cursor, and the version it last sent or took in (GameEditor).
        let [text, seen, cursor] = [START, START, places[user]];
        const takeIn = () => {
          const now = shown(saved) ?? START;
          if (now === seen) return;
          const merged = mergeFile(PAGE, seen, text, now);
          clashes.push(...merged.both);
          cursor = ChangeSet.of(editsBetween(text, merged.text), text.length).mapPos(cursor, -1);
          [text, seen] = [merged.text, now];
        };
        const send = async () => {
          const before = seen;
          seen = text;
          clashes.push(...((await saved.save(PAGE, text, before))?.both ?? []));
        };
        db.listening.push(saved);
        const waiting: Promise<void>[] = [];
        for (const letter of lines[user]) {
          takeIn();
          text = text.slice(0, cursor) + letter + text.slice(cursor);
          cursor++;
          if (next() < 0.5) waiting.push(send());
          await db.pause();
        }
        await Promise.all(waiting);
        takeIn();
        await send();
      }),
    );
    const typed = (line: string) => [...db.text()!].filter((letter) => line.includes(letter) && !START.includes(letter)).join('');
    expect(clashes).toEqual([]);
    for (const line of Object.values(lines)) expect(typed(line), db.text()).toBe([...line].filter((letter) => !START.includes(letter)).join(''));
  });
});

describe('three people in the same game', () => {
  it.concurrent.each(Array.from({ length: 60 }, (_, seed) => seed))('keep everything any of them typed (seed %i)', async (seed) => {
    const next = random(seed);
    const db = new Database();
    db.pause = () => new Promise((resolve) => setTimeout(resolve, next() * 3));
    const typed: string[] = [];
    await Promise.all(
      ['ana', 'bia', 'eva'].map(async (user) => {
        const saved = await db.open(user);
        if (seed % 2) db.listening.push(saved);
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
