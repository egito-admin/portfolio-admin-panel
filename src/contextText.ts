/**
 * One context file being written in, and how it's saved: a moment after typing stops, on top
 * of the version it was typed over. When someone saved in between, their text is read, what
 * was typed here is redone on top of it (merge.ts), and that's saved.
 *
 * It has nothing of React in it. useContextFile.ts shows what it says.
 */
import type { ContextFile, Proposal } from './contextApi.ts';
import { mergeText } from './content/merge.ts';

/** The change that waits, as far as the text goes. */
export type Waiting = Pick<Proposal, 'id' | 'revision' | 'content' | 'author' | 'through_app'>;
/** A file as it was published, and the change that waits. Both null for a file that isn't there. */
export interface Standing {
  file: ContextFile | null;
  waiting: Waiting | null;
}

export interface ContextStore {
  read: (path: string) => Promise<Standing>;
  /** Saves over the version and the revision it was typed on. `isLate` when those aren't the newest. */
  save: (path: string, base: number, content: string, seen: number) => Promise<{ isLate: true } | { isLate: false; waiting: Waiting | null }>;
}

/** Someone else's edits that came in next to the ones made here. */
export interface Met {
  by: Waiting | null;
  both: string[];
}

/** How long after the last letter it's saved, and with someone else here, how long after the first one that isn't. */
const STILL = 700;
const TOGETHER = 300;
const TRIES = 6;

/** What a file says: the change that waits, or what was published. One being deleted still says what it said. */
export const textIn = ({ file, waiting }: Standing) => waiting?.content ?? file?.content ?? '';
/** What everyone calls a version of it. */
export const versionOf = ({ file, waiting }: Standing) => `${file?.version ?? 0} ${waiting ? `${waiting.id} ${waiting.revision}` : ''}`;

export class ContextText {
  readonly path: string;
  /** Null until it's read. */
  standing: Standing | null = null;
  /** As it's on the screen. */
  text = '';
  /** The text both sides had last. What's typed since is the difference. */
  shared = '';
  error: string | null = null;
  met: Met | null = null;
  isSaving = false;
  /** With someone else here, their edits come in all the time, and that's no news. */
  isTogether = false;
  private readonly store: ContextStore;
  private readonly tell: () => void;
  /** Reads and saves go one at a time, so none is about a version that's gone. */
  private last: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private since: number | null = null;

  constructor(path: string, store: ContextStore, tell: () => void) {
    this.path = path;
    this.store = store;
    this.tell = tell;
  }

  get isSaved() {
    return this.text === this.shared;
  }

  type(text: string) {
    this.text = text;
    clearTimeout(this.timer);
    if (this.isSaved) this.since = null;
    else {
      this.since ??= Date.now();
      this.timer = setTimeout(() => void this.flush().catch(() => {}), this.isTogether ? Math.max(0, this.since + TOGETHER - Date.now()) : STILL);
    }
    this.tell();
  }

  /** Reads what's there now, and puts what was typed here on top of it. */
  read(): Promise<void> {
    return this.next(async () => {
      this.takeIn(await this.store.read(this.path));
      // A failed read has nothing to do with whether the text is saved.
      if (this.isSaved) this.error = null;
    });
  }

  /** Saves what's typed now, instead of a moment after typing stops. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    return this.next(() => this.save());
  }

  /** Someone read the notice about the others' edits. */
  dismiss() {
    this.met = null;
    this.tell();
  }

  /** Goes back to a text, over whatever is typed. */
  async replace(text: string): Promise<void> {
    this.type(text);
    await this.flush();
  }

  private next(job: () => Promise<void>): Promise<void> {
    const run = this.last.then(job).finally(() => this.tell());
    this.last = run.catch(() => {});
    return run;
  }

  private async save(): Promise<void> {
    if (this.isSaved) return;
    this.isSaving = true;
    this.tell();
    try {
      for (let tries = 1; !this.isSaved; ) {
        const { file, waiting } = this.standing!;
        const content = this.text;
        const saved = await this.store.save(this.path, file?.version ?? 0, content, waiting?.revision ?? 0);
        if (!saved.isLate) {
          this.standing = { file, waiting: saved.waiting };
          this.shared = content;
        } else if (++tries > TRIES) throw new Error('Others keep saving this at the same time. It will be tried again with your next edit.');
        else this.takeIn(await this.store.read(this.path));
      }
      this.error = null;
      this.since = null;
    } catch (failure) {
      this.error = (failure as Error).message;
      throw failure;
    } finally {
      this.isSaving = false;
    }
  }

  private takeIn(standing: Standing) {
    const isFirst = this.standing === null;
    this.standing = standing;
    const theirs = textIn(standing);
    if (theirs === this.shared && !isFirst) return;
    if (this.isSaved) this.text = theirs;
    else {
      const merged = mergeText(this.shared, this.text, theirs);
      this.text = merged.text;
      if (merged.both.length || !this.isTogether) this.met = { by: standing.waiting, both: [...new Set([...(this.met?.both ?? []), ...merged.both])] };
    }
    this.shared = theirs;
  }
}
