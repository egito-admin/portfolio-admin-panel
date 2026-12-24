/**
 * The saved changes, shared by everyone in the panel, and how one more goes in without
 * erasing someone else's. Each save names the version it was built on, and the database
 * takes it only while that's still the current one. When someone saved in between, their
 * version is read, the edit made here is redone on top of it (merge.ts), and that's saved.
 *
 * It has nothing of React in it. The workspace shows what `changes` and `branch` say.
 */
import type { Change, ChangeKind } from './api.ts';
import { saverOf } from './content/claude.ts';
import { mergeFile } from './content/merge.ts';

export interface ChangeStore {
  all: () => Promise<Change[]>;
  one: (path: string) => Promise<Change | null>;
  /** Saves over one version of a change, or as the first one (null). Answers null when that isn't what's there anymore. */
  write: (next: { path: string; kind: ChangeKind; content: string | null; baseSha: string | null }, over: Change | null) => Promise<Change | null>;
  upload: (path: string, file: Blob, contentType: string, baseSha: string | null) => Promise<Change>;
  /** Throws one version of a change away. False when that isn't what's there anymore. */
  drop: (change: Change) => Promise<boolean>;
}

/** A file on the branch. Pictures and clips have no text. */
export interface BranchFile {
  sha: string;
  content?: string;
}

/** An edit as the database announces it, so it can be made here without reading the whole text again. */
export interface Heard {
  /** The version it was made to. */
  was: string;
  /** Places count whole characters, as Postgres does. */
  edit: { from: number; to: number; insert: string };
  /** The change as it is now, all but its text. */
  row: Change;
}

const afterEdit = (text: string, { from, to, insert }: Heard['edit']) => {
  const letters = [...text];
  return letters.slice(0, from).join('') + insert + letters.slice(to).join('');
};

/** Someone else's edits that a save ran into, now together with the ones made here. */
export interface Met {
  by: string | null;
  /** What both people changed, to look at (merge.ts). */
  both: string[];
}

/** How many times in a row someone else can be first before a save gives up for now. */
const TRIES = 20;
/** The longest wait before the second of them, in ms. It grows with each one, so two people saving at the same pace don't keep meeting. */
const APART = 20;

const GONE = 'Someone deleted this while you were editing it. Copy your text from here if you still need it.';
const inUse = (path: string) => `Someone else just made ${path}. Look at theirs first.`;
const newer = (path: string, what: string) => `Someone changed ${path} a moment ago, so it wasn't ${what}. Look at the new version first.`;

interface Job {
  /** The newest text to save, which can change while an older one is on its way. */
  wanted: string;
  run: Promise<Met | null>;
}

export class SavedChanges {
  /** Who's signed in, for showing an edit as theirs before the database answers. */
  me: string | null = null;

  private readonly store: ChangeStore;
  /** Reads the branch again. It ends in `take`. */
  private readonly readBranch: () => Promise<Map<string, BranchFile>>;
  private readonly tell: () => void;
  private branch = new Map<string, BranchFile>();
  /** The changes as the database last had them. */
  private rows = new Map<string, Change>();
  /** Edits shown already and not in the database yet. One whose save failed stays here, and goes with the next. */
  private readonly unsaved = new Map<string, Change>();
  private readonly jobs = new Map<string, Job>();
  /** Counts the answers to writes, to tell when a list was read before one of them. */
  private turn = 0;
  private readonly touched = new Map<string, number>();
  /** The paths someone else saved that weren't read yet, with the version when it's known. */
  private readonly heard = new Map<string, string | undefined>();
  private readonly hearing = new Set<string>();
  /** The newest version of a change that announced edits led to, until `rows` has it. */
  private readonly news = new Map<string, Change>();

  constructor({ store, readBranch, tell }: { store: ChangeStore; readBranch: () => Promise<Map<string, BranchFile>>; tell: () => void }) {
    this.store = store;
    this.readBranch = readBranch;
    this.tell = tell;
  }

  /** Every change as the screen should show it. */
  get changes(): Change[] {
    return [...new Map([...this.rows, ...this.unsaved]).values()];
  }

  /** A file's text in the database, or on the branch when it has no change. */
  private savedText(path: string): string | undefined {
    const row = this.rows.get(path);
    return row ? (row.kind === 'text' ? (row.content ?? '') : undefined) : this.branch.get(path)?.content;
  }
  /** A file as everyone has it, and which version that is: empty when it's the branch's. */
  shared(path: string): { version: string; text: string | undefined } {
    return { version: this.rows.get(path)?.updatedAt ?? '', text: this.savedText(path) };
  }
  private shownText(path: string): string | undefined {
    return this.unsaved.get(path)?.content ?? this.savedText(path);
  }

  // ── reading ──

  /** Reads everything again: the changes, then the branch, so a change that was committed is found in one of them. */
  async load(): Promise<void> {
    const since = this.turn;
    const list = await this.store.all();
    this.take(list, since, await this.readBranch());
  }

  /** Reads the changes again, and the branch too when one is gone, since it was committed or thrown away. */
  async look(): Promise<void> {
    const since = this.turn;
    const list = await this.store.all();
    const there = new Set(list.map((change) => change.path));
    const gone = [...this.rows.keys()].some((path) => !there.has(path) && this.isOlder(path, since));
    this.take(list, since, gone ? await this.readBranch() : this.branch);
  }

  /**
   * Someone saved this path, as version `at` when that's known. This panel hears about its own
   * saves too. An edit that was announced whole is taken in right away. Anything else is read,
   * once for several in a row.
   */
  async hear(path: string, at?: string, heard?: Heard): Promise<void> {
    if (heard && this.follow(path, heard)) {
      if (!this.jobs.has(path) && this.takeNews(path)) this.tell();
      return;
    }
    this.heard.set(path, at);
    if (this.hearing.has(path)) return;
    this.hearing.add(path);
    try {
      while (this.heard.has(path)) {
        await this.settle(path);
        const version = this.heard.get(path);
        this.heard.delete(path);
        if (version !== undefined && this.rows.get(path)?.updatedAt === version) continue;
        const since = this.turn;
        const row = await this.store.one(path);
        if (row?.updatedAt === this.rows.get(path)?.updatedAt) continue;
        const branch = await this.branchUnder(path, row);
        // Saved from here while it was read. That save has the newest version, or finds it.
        if (!this.isOlder(path, since)) this.heard.set(path, version);
        else {
          this.takeOne(path, row, branch);
          this.tell();
        }
      }
    } finally {
      this.hearing.delete(path);
    }
  }

  /** Makes an announced edit to the version it's about. False when that version isn't here. */
  private follow(path: string, { was, edit, row }: Heard): boolean {
    const known = this.newer(path) ?? this.rows.get(path);
    if (known?.updatedAt === row.updatedAt) return true;
    if (known?.updatedAt !== was || known.content === null || row.baseSha !== (this.branch.get(path)?.sha ?? null)) return false;
    this.news.set(path, { ...row, content: afterEdit(known.content, edit) });
    return true;
  }

  /** What was announced past the version in `rows`. Versions are the database's times, all written alike, so they compare as text. */
  private newer(path: string): Change | undefined {
    const [row, next] = [this.rows.get(path), this.news.get(path)];
    if (row && next && next.updatedAt > row.updatedAt) return next;
    this.news.delete(path);
    return undefined;
  }

  private takeNews(path: string): boolean {
    const next = this.newer(path);
    if (next) this.takeOne(path, next, this.branch);
    return next !== undefined;
  }

  /** Whether nothing was written to this path since then, so a list read then is right about it. */
  private isOlder(path: string, since: number) {
    return !this.jobs.has(path) && (this.touched.get(path) ?? 0) <= since;
  }

  private take(list: Change[], since: number, branch: Map<string, BranchFile>) {
    const rows = new Map(list.filter((change) => this.isOlder(change.path, since)).map((change) => [change.path, change]));
    for (const [path, row] of this.rows) if (!this.isOlder(path, since)) rows.set(path, row);
    this.renew(() => {
      this.rows = rows;
      this.branch = branch;
    });
    this.tell();
  }

  /** Takes in newer versions. An edit whose save failed was made on the version before, so it's redone on the new one. */
  private renew(change: () => void) {
    const waiting = [...this.unsaved.keys()].filter((path) => !this.jobs.has(path)).map((path) => [path, this.savedText(path)] as const);
    change();
    for (const [path, base] of waiting) {
      const now = this.savedText(path);
      if (base !== undefined && now !== undefined && now !== base) this.show(path, mergeFile(path, base, this.unsaved.get(path)!.content!, now).text);
    }
  }

  /** Takes in what someone else did to one path. It's read, unless it was announced already. */
  private async catchUp(path: string): Promise<void> {
    if (this.takeNews(path)) return;
    const known = this.rows.get(path);
    const row = await this.store.one(path);
    if (row && known && row.updatedAt === known.updatedAt) throw new Error(`Your role can't change ${path}.`);
    this.takeOne(path, row, await this.branchUnder(path, row));
  }

  /** The branch as this version of a change needs it: read again when it was committed, thrown away or built on another commit. */
  private async branchUnder(path: string, row: Change | null) {
    return !row || row.baseSha !== (this.branch.get(path)?.sha ?? null) ? this.readBranch() : this.branch;
  }

  private takeOne(path: string, row: Change | null, branch: Map<string, BranchFile>) {
    this.renew(() => {
      this.keep(path, row);
      this.branch = branch;
    });
  }

  /** Notes what the database has for a path now. */
  private keep(path: string, row: Change | null) {
    if (row) this.rows.set(path, row);
    else this.rows.delete(path);
    this.touched.set(path, ++this.turn);
  }

  // ── writing ──

  /** Shows a text as saved by this person, ahead of the database answering. An edit takes the ready mark and the approval off. */
  private show(path: string, content: string) {
    const row = this.rows.get(path);
    this.unsaved.set(path, {
      path, kind: 'text', content, baseSha: row ? row.baseSha : (this.branch.get(path)?.sha ?? null),
      updatedBy: this.me, updatedAt: new Date().toISOString(),
      readyAt: null, readyBy: null, approvedAt: null, approvedBy: null,
      reviewNote: row?.reviewNote ?? null, notedBy: row?.notedBy ?? null, notedAt: row?.notedAt ?? null,
    });
  }

  /**
   * Saves a file's text. `seen` is the version it was typed over, when that can be older
   * than the one shown now. Answers with whose edits it ran into, or null.
   */
  async save(path: string, text: string, seen?: string): Promise<Met | null> {
    const shown = this.shownText(path);
    if (seen !== undefined && shown === undefined) throw new Error(GONE);
    const wanted = seen === undefined || shown === undefined ? text : mergeFile(path, seen, text, shown).text;
    let job = this.jobs.get(path);
    if (!job && wanted === this.savedText(path)) {
      if (this.unsaved.delete(path)) this.tell();
      return null;
    }
    this.show(path, wanted);
    if (job) job.wanted = wanted;
    else {
      job = { wanted, run: Promise.resolve(null) };
      this.jobs.set(path, job);
      job.run = this.work(path, job).finally(() => {
        this.jobs.delete(path);
        this.takeNews(path);
        this.tell();
      });
    }
    this.tell();
    return job.run;
  }

  /** Saves until the database has the newest text, putting in whatever others saved meanwhile. */
  private async work(path: string, job: Job): Promise<Met | null> {
    /** Whose edits it ran into, and what both changed. */
    let by: string | null | undefined;
    const both = new Set<string>();
    for (let late = 0; job.wanted !== this.savedText(path); ) {
      if (this.rows.get(path)?.kind === 'delete') return this.giveUp(path, GONE);
      const base = this.savedText(path);
      // Saving over what's known to be old would only be refused.
      if (!this.newer(path)) {
        if (await this.put(path, job.wanted)) {
          late = 0;
          continue;
        }
        if (++late > TRIES) throw new Error('Others keep saving this at the same time. It will be tried again with your next edit.');
        // Before reading theirs, so the next try comes right after it.
        if (late > 1) await new Promise((resolve) => setTimeout(resolve, Math.random() * APART * late));
      }
      await this.catchUp(path);
      const theirs = this.savedText(path);
      if (theirs === undefined) {
        // Nothing there on either side: whoever made it first threw it away before this could be saved.
        if (base === undefined && !this.rows.has(path)) continue;
        return this.giveUp(path, GONE);
      }
      if (base === undefined) return this.giveUp(path, inUse(path));
      const merged = mergeFile(path, base, job.wanted, theirs);
      if (theirs !== base) by = saverOf(this.rows.get(path) ?? { updatedBy: null });
      for (const what of merged.both) both.add(what);
      job.wanted = merged.text;
      this.show(path, merged.text);
      this.tell();
    }
    this.unsaved.delete(path);
    return by === undefined ? null : { by, both: [...both] };
  }

  private giveUp(path: string, why: string): never {
    this.unsaved.delete(path);
    throw new Error(why);
  }

  /** One try at saving a text. False when what it was built on isn't there anymore. */
  private async put(path: string, content: string): Promise<boolean> {
    const row = this.rows.get(path) ?? null;
    const file = this.branch.get(path);
    // Back to exactly what the branch has: no longer a change.
    if (row && file?.content === content) {
      if (!(await this.store.drop(row))) return false;
      this.keep(path, null);
      return true;
    }
    const written = await this.store.write({ path, kind: 'text', content, baseSha: row ? row.baseSha : (file?.sha ?? null) }, row);
    if (written) this.keep(path, written);
    return written !== null;
  }

  /** Lets a text on its way finish, so what comes next is about the version that's there. */
  private async settle(path: string) {
    await this.jobs.get(path)?.run.catch(() => {});
  }

  async upload(path: string, file: Blob, contentType: string): Promise<void> {
    this.keep(path, await this.store.upload(path, file, contentType, this.rows.get(path)?.baseSha ?? this.branch.get(path)?.sha ?? null));
    this.tell();
  }

  /** Marks a file as deleted, or drops its change when it was never committed. */
  async remove(path: string): Promise<void> {
    await this.settle(path);
    const row = this.rows.get(path) ?? null;
    const file = this.branch.get(path);
    if (row?.kind === 'delete' || (!row && !file)) return;
    const written = file ? await this.store.write({ path, kind: 'delete', content: null, baseSha: row ? row.baseSha : file.sha }, row) : null;
    if (file ? !written : !(await this.store.drop(row!))) return this.refuse(path, 'deleted');
    this.keep(path, written);
    this.unsaved.delete(path);
    this.tell();
  }

  /** Throws away the change someone is looking at, unless there's a newer one by now. */
  async discard(change: Change): Promise<void> {
    const { path } = change;
    await this.settle(path);
    const row = this.rows.get(path);
    const isShown = this.unsaved.has(path) || (row?.kind === change.kind && row.content === change.content);
    if (row && !isShown) throw new Error(newer(path, 'thrown away'));
    if (row && !(await this.store.drop(row))) return this.refuse(path, 'thrown away');
    this.keep(path, null);
    this.unsaved.delete(path);
    this.tell();
  }

  /** A change that's gone needs no throwing away, and one that's different now needs a look first. */
  private async refuse(path: string, what: 'deleted' | 'thrown away'): Promise<void> {
    await this.catchUp(path);
    this.tell();
    if (this.rows.has(path) || (what === 'deleted' && this.branch.has(path))) throw new Error(newer(path, what));
  }
}
