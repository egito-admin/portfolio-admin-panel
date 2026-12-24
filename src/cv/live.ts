/**
 * A CV's text while several people type in it. The database puts everyone's edits in order
 * (cv_push in egito-backend). This side sends what's typed here, takes in what's typed
 * elsewhere, and moves each over the other with CodeMirror's own collab package, so nobody's
 * edit is ever lost or has to be chosen.
 *
 * Whatever announces an edit only makes it show up sooner. Every edit has a number, so one
 * that never arrived is noticed and asked for.
 */
import { collab, getSyncedVersion, receiveUpdates, sendableUpdates } from '@codemirror/collab';
import { ChangeSet, EditorState, Text, Transaction, type Extension } from '@codemirror/state';
import { ViewPlugin } from '@codemirror/view';
import { editsBetween } from '../content/diff.ts';
import { moveRange } from '../content/range.ts';

export interface Update {
  changes: unknown;
  /** The open editor it came from. */
  client: string;
}

/** What an editor hasn't seen: the edits, or the whole text when it was away too long. */
export interface Missed {
  version: number;
  updates?: Update[];
  content?: string;
}

/** What the database says on a CV's channel after an edit (cv_push). */
export interface Announced {
  base: number;
  client: string;
  updates?: unknown[];
}

export interface Transport {
  push: (base: number, updates: unknown[], body: string, client: string, fresh: boolean) => Promise<{ saved: true; version: number } | ({ saved: false } & Missed)>;
  pull: (base: number) => Promise<Missed>;
}

export interface LiveStatus {
  /** The database's version this text has everything of. */
  version: number;
  /** True while something typed here isn't in the database yet. */
  pending: boolean;
  /** Why the last try failed. Typing goes on, and it's tried again. */
  error: string | null;
  /** Goes up when the CV's files may have changed. */
  files: number;
}

/** What holds the text: the editor, or nothing but its state once the editor is closed. */
interface Host {
  state: EditorState;
  dispatch: (transaction: Transaction) => void;
}

/** How long typing gathers before it's sent. */
const GATHER = 300;
/** How many edits to remember, for placing what was said about an earlier version. */
const REMEMBER = 500;

/** Between two tries once the editor is closed, and how many. */
const AGAIN = 5_000;
const TRIES = 60;

/** The name the database gives an edit that only added or removed a file (cv_put_file). */
const FILES = 'files';
/** And the one it gives Claude's (claude_save). */
const CLAUDE = 'claude';

export class LiveText {
  /** For the one editor that shows this text, from its first moment. */
  readonly extension: Extension;
  /** Called when the cursor moved here, or the text around it did. */
  onCursor: () => void = () => {};
  /** Called with what Claude just wrote, as a place in that version. */
  onClaude: (version: number, from: number, to: number) => void = () => {};

  private host: Host;
  private readonly transport: Transport;
  /** Each open editor has its own, so it recognizes its edits when they come back. */
  private readonly client = crypto.randomUUID().slice(0, 13);
  /** The text at the synced version, without what's still on its way out. */
  private synced: Text;
  private readonly seen: { from: number; updates: { changes: ChangeSet }[] };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending: Promise<void> | null = null;
  private current: LiveStatus;
  private files = 0;
  private readonly listeners = new Set<() => void>();

  constructor({ content, version, transport }: { content: string; version: number; transport: Transport }) {
    this.transport = transport;
    this.extension = [
      collab({ startVersion: version, clientID: this.client }),
      ViewPlugin.define((view) => {
        this.host = view;
        return {
          update: (update) => {
            if (update.transactions.some((transaction) => transaction.docChanged && !transaction.annotation(Transaction.remote))) this.changed();
            if (update.docChanged || update.selectionSet) this.onCursor();
          },
          // The editor closed. What was typed last still has to go out.
          destroy: () => (this.host = bare(view.state)),
        };
      }),
    ];
    this.host = bare(EditorState.create({ doc: content, extensions: this.extension }));
    this.synced = this.host.state.doc;
    this.seen = { from: version, updates: [] };
    this.current = { version, pending: false, error: null, files: 0 };
  }

  /** The text the database has, as far as this knows, and its version. */
  get saved(): { content: string; version: number } {
    return { content: this.synced.toString(), version: this.version };
  }

  // ── what React reads ──

  readonly status = () => this.current;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private tell(error: string | null = this.current.error) {
    const next = { version: this.version, pending: sendableUpdates(this.host.state).length > 0, error, files: this.files };
    if (next.version === this.current.version && next.pending === this.current.pending && next.error === this.current.error && next.files === this.current.files) return;
    this.current = next;
    for (const listener of this.listeners) listener();
  }

  get version() {
    return getSyncedVersion(this.host.state);
  }
  get text() {
    return this.host.state.doc.toString();
  }

  // ── out ──

  /** Something was typed: it goes out a moment later, along with what's typed until then. */
  changed() {
    this.timer ??= setTimeout(() => this.flush().catch(() => {}), GATHER);
    // Told after this update is over, since the editor is still in the middle of it.
    queueMicrotask(() => this.tell());
  }

  /** Sends everything typed so far, and answers with the version that has it all. */
  async flush(): Promise<number> {
    await this.send(false);
    return this.version;
  }

  /** Once the editor is closed: sends what's left, trying again for a while if the connection is gone. */
  async finish(): Promise<void> {
    for (let turn = 0; turn < TRIES && this.status().pending; turn++) {
      if (turn) await new Promise((resolve) => setTimeout(resolve, AGAIN));
      await this.flush().catch(() => {});
    }
  }

  /** Turns the text into another one, as an edit like any other that starts a version of its own in the history. */
  async replace(content: string): Promise<void> {
    await this.flush();
    const { state } = this.host;
    this.host.dispatch(state.update({ changes: editsBetween(state.doc.toString(), content), userEvent: 'input.replace' }));
    await this.send(true);
  }

  private async send(fresh: boolean): Promise<void> {
    // One at a time: each names the version the one before it reached.
    while (this.sending) await this.sending.catch(() => {});
    clearTimeout(this.timer);
    this.timer = undefined;
    this.sending = this.sendAll(fresh).finally(() => (this.sending = null));
    await this.sending;
  }

  private async sendAll(fresh: boolean) {
    try {
      for (let updates = sendableUpdates(this.host.state); updates.length; updates = sendableUpdates(this.host.state)) {
        const base = this.version;
        const changes = updates.map((update) => update.changes.toJSON());
        const result = await this.transport.push(base, changes, this.text, this.client, fresh);
        // When someone else was first, their edits come in, mine move over them and go again.
        if (result.saved) this.take(base, changes.map((change) => ({ changes: change, client: this.client })));
        else this.catchUp(base, result);
      }
      this.tell(null);
    } catch (failure) {
      this.tell((failure as Error).message);
      throw failure;
    }
  }

  // ── in ──

  /** Edits that were announced, all from one editor. A large one is announced without its changes. */
  hear({ base, client, updates }: Announced) {
    if (!updates || !this.take(base, updates.map((changes) => ({ changes, client })))) this.pull().catch(() => {});
  }

  /** Asks for whatever this text doesn't have yet. */
  async pull(): Promise<void> {
    const base = this.version;
    this.catchUp(base, await this.transport.pull(base));
  }

  private catchUp(base: number, { version, updates, content }: Missed) {
    if (updates) this.take(base, updates);
    else if (content !== undefined && version > this.version) {
      this.files++;
      // Too far behind to get each edit: what changed goes in as one, and the numbers skipped as empty ones.
      const first = ChangeSet.of(editsBetween(this.synced.toString(), content), this.synced.length);
      const skipped = ChangeSet.empty(first.newLength);
      this.receive([first, ...Array.from({ length: version - this.version - 1 }, () => skipped)].map((changes) => ({ changes, clientID: '' })));
    }
  }

  /** Takes the edits after version `base`, leaving out the ones it has. False when some before them are missing. */
  private take(base: number, updates: Update[]): boolean {
    const known = this.version - base;
    if (known < 0) return false;
    this.receive(updates.slice(known).map(({ changes, client }) => ({ changes: ChangeSet.fromJSON(changes), clientID: client })));
    return true;
  }

  private receive(updates: { changes: ChangeSet; clientID: string }[]) {
    if (!updates.length) return;
    for (const { changes, clientID } of updates) {
      this.synced = changes.apply(this.synced);
      if (clientID === FILES) this.files++;
    }
    this.seen.updates.push(...updates);
    const extra = this.seen.updates.length - REMEMBER;
    if (extra > 0) {
      this.seen.updates.splice(0, extra);
      this.seen.from += extra;
    }
    const before = this.version;
    this.host.dispatch(receiveUpdates(this.host.state, updates));
    this.tell();
    const last = updates.findLastIndex(({ changes, clientID }) => clientID === CLAUDE && !changes.empty);
    if (last < 0) return;
    let wrote = { from: 0, to: 0 };
    updates[last]!.changes.iterChanges((_from, _to, from, to) => (wrote = { from, to }));
    this.onClaude(before + last + 1, wrote.from, wrote.to);
  }

  /**
   * Where a piece of version `version` of the text is on the screen now, or null when that
   * version hasn't arrived here yet or is too old to tell.
   */
  place(version: number, from: number, to: number): { from: number; to: number } | null {
    const start = version - this.seen.from;
    if (start < 0 || version > this.version) return null;
    return [...this.seen.updates.slice(start), ...sendableUpdates(this.host.state)].reduce((range, { changes }) => moveRange(range, changes), { from, to });
  }
}

const bare = (state: EditorState): Host => {
  const host: Host = { state, dispatch: (transaction) => void (host.state = transaction.state) };
  return host;
};

/** An edit made on an old text, redone on the text as it is now: both people's changes stay. */
export function merge(base: string, mine: string, theirs: string): string {
  const doc = Text.of(base.split('\n'));
  const others = ChangeSet.of(editsBetween(base, theirs), doc.length);
  return ChangeSet.of(editsBetween(base, mine), doc.length).map(others).apply(others.apply(doc)).toString();
}
