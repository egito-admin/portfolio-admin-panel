/**
 * Live editing without a browser: several editors typing at once against an authority that
 * keeps the edits in order the way cv_push does (egito-backend tests the real one). However
 * the messages are timed or lost, everyone has to end with the same text and nothing typed
 * may disappear.
 */
import { ChangeSet, Text, type EditorState } from '@codemirror/state';
import { describe, expect, test } from 'vitest';
import { editsBetween } from '../src/content/diff.ts';
import { LiveText, merge, type Missed, type Transport, type Update } from '../src/cv/live.ts';

/** A small generator with a seed, so a failure can be run again. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

class Authority {
  text: Text;
  updates: Update[] = [];
  /** Edits older than this version are forgotten. */
  oldest = 0;
  constructor(text: string) {
    this.text = Text.of(text.split('\n'));
  }
  since(base: number): Missed {
    return base < this.oldest ? { version: this.updates.length, content: this.text.toString() } : { version: this.updates.length, updates: this.updates.slice(base) };
  }
  push(base: number, updates: unknown[], body: string, client: string) {
    if (base !== this.updates.length) return { saved: false as const, ...this.since(base) };
    for (const changes of updates) this.text = ChangeSet.fromJSON(changes).apply(this.text);
    expect(this.text.toString()).toBe(body);
    this.updates.push(...updates.map((changes) => ({ changes, client })));
    return { saved: true as const, version: this.updates.length };
  }
}

const START = 'One line\nanother line\n\nthe last \u{1F600} line';
const open = (authority: Authority, change: Partial<Transport> = {}) =>
  new LiveText({
    content: authority.text.toString(),
    version: authority.updates.length,
    transport: { push: async (base, updates, body, client) => authority.push(base, updates, body, client), pull: async (base) => authority.since(base), ...change },
  });
/** Types without an editor on the screen, which is all a view does to the text. */
const host = (live: LiveText) => (live as unknown as { host: { state: EditorState; dispatch: (transaction: unknown) => void } }).host;
const type = (live: LiveText, from: number, to: number, insert: string) => host(live).dispatch(host(live).state.update({ changes: { from, to, insert } }));

describe('several people typing', () => {
  test.concurrent.each(Array.from({ length: 40 }, (_, seed) => seed))('always end with the same text (seed %i)', async (seed) => {
    const next = random(seed);
    const authority = new Authority(START);
    const pause = () => new Promise<void>((resolve) => setTimeout(resolve, next() * 3));
    const broken = () => next() < 0.15;
    const editors: LiveText[] = Array.from({ length: 3 }, () =>
      open(authority, {
        push: async (base, updates, body, client) => {
          await pause();
          if (broken()) throw new Error('offline');
          const result = authority.push(base, updates, body, client);
          if (result.saved) editors.forEach((editor) => next() < 0.7 && void pause().then(() => editor.hear({ base, client, updates: next() < 0.9 ? updates : undefined })));
          await pause();
          // Saved, but the answer got lost.
          if (broken()) throw new Error('offline');
          return result;
        },
        pull: async (base) => (await pause(), authority.since(base)),
      }),
    );
    const typed: string[] = [];
    for (let round = 0; round < 30; round++) {
      const editor = editors[Math.floor(next() * 3)]!;
      const length = editor.text.length;
      const from = Math.floor(next() * (length + 1));
      if (next() < 0.7) {
        const mark = `<${typed.length}>`;
        typed.push(mark);
        type(editor, from, from, next() < 0.2 ? `\n${mark}` : mark);
      } else {
        // Only from what was there at the start, so every mark has to survive.
        const to = Math.min(length, from + 3);
        if (!/[<>\d]/.test(editor.text.slice(from, to))) type(editor, from, to, '');
      }
      if (next() < 0.5) void editor.flush().catch(() => {});
      if (next() < 0.4) await pause();
    }
    for (let turn = 0; turn < 60 && editors.some((editor) => editor.status().pending || editor.version !== authority.updates.length || editor.text !== authority.text.toString()); turn++) {
      for (const editor of editors) await editor.flush().catch(() => {});
      for (const editor of editors) await editor.pull();
    }
    const text = authority.text.toString();
    expect(editors.map((editor) => editor.text)).toEqual([text, text, text]);
    // A mark can be split by someone typing in the middle of it, so its characters are counted.
    for (const char of '<>') expect(text.split(char).length - 1).toBe(typed.length);
  });

  test('an editor that was away for days keeps what was typed in it', async () => {
    const authority = new Authority('First\nSecond\nThird');
    const [away, here] = [open(authority), open(authority)];
    type(away, 18, 18, ' of mine');
    type(here, 0, 5, 'New first');
    await here.flush();
    type(here, 0, 0, '# ');
    await here.flush();
    authority.oldest = 2;
    await away.flush();
    await here.pull();
    expect(authority.text.toString()).toBe('# New first\nSecond\nThird of mine');
    expect([away.text, here.text]).toEqual([authority.text.toString(), authority.text.toString()]);
    expect(away.version).toBe(authority.updates.length);
  });

  test('says what is still on its way, and why it failed', async () => {
    const authority = new Authority('a');
    let works = false;
    const live = open(authority, { push: async (...edit) => (works ? authority.push(...(edit.slice(0, 4) as [number, unknown[], string, string])) : Promise.reject(new Error('No connection'))) });
    type(live, 1, 1, 'b');
    await expect(live.flush()).rejects.toThrow('No connection');
    expect(live.status()).toMatchObject({ version: 0, pending: true, error: 'No connection' });
    works = true;
    expect(await live.flush()).toBe(1);
    expect(live.status()).toMatchObject({ version: 1, pending: false, error: null });
  });

  test('going back to an old text keeps what others typed after it was chosen', async () => {
    const authority = new Authority('one\ntwo\nthree');
    const [live, other] = [open(authority), open(authority)];
    type(other, 13, 13, '!');
    await other.flush();
    await live.replace('one\n2\nthree');
    expect(authority.text.toString()).toBe('one\n2\nthree!');
  });

  test('places what was said about an earlier version', async () => {
    const authority = new Authority('one two');
    const [live, other] = [open(authority), open(authority)];
    type(other, 0, 0, 'zero ');
    await other.flush();
    expect(live.place(1, 5, 8)).toBeNull();
    await live.pull();
    type(live, 0, 0, '> ');
    // "two", in the text before and after "zero" was added.
    expect(live.place(0, 4, 7)).toEqual({ from: 11, to: 14 });
    expect(live.place(1, 9, 12)).toEqual({ from: 11, to: 14 });
  });

  test('a file edited on a computer keeps what changed here meanwhile', () => {
    expect(merge('one\ntwo\nthree\n', 'one\ntwo!\nthree\n', 'zero\none\ntwo\nthree\n')).toBe('zero\none\ntwo!\nthree\n');
    expect(merge('a', 'a', 'b')).toBe('b');
  });

  test('says when a file was added, whoever added it', async () => {
    const authority = new Authority('a');
    const live = open(authority);
    authority.push(0, [ChangeSet.empty(1).toJSON()], 'a', 'files');
    await live.pull();
    expect(live.status()).toMatchObject({ version: 1, files: 1 });
  });
});

describe('the edits between two texts', () => {
  const apply = (before: string, after: string) => {
    const edits = editsBetween(before, after);
    return { edits, result: ChangeSet.of(edits, before.length).apply(Text.of(before.split('\n'))).toString() };
  };

  test('give the other text, whatever the two are', () => {
    const next = random(7);
    const make = () => Array.from({ length: Math.floor(next() * 8) }, () => 'ab c'.slice(Math.floor(next() * 4))).join('\n');
    for (let round = 0; round < 500; round++) {
      const [before, after] = [make(), make()];
      expect(apply(before, after).result).toBe(after);
    }
  });

  test('are as small as what changed', () => {
    expect(apply('one\ntwo\nthree\n', 'one\ntwelve\nthree\nfour\n').edits).toEqual([
      { from: 6, to: 7, insert: 'elve' },
      { from: 14, to: 14, insert: 'four\n' },
    ]);
    expect(apply('same', 'same').edits).toEqual([]);
    // These two share their first half, and the next two their second.
    expect(apply('a\u{1F600}b', 'a\u{1F601}b').edits).toEqual([{ from: 1, to: 3, insert: '\u{1F601}' }]);
    expect(apply('a\u{1F600}b', 'a\u{1FA00}b').edits).toEqual([{ from: 1, to: 3, insert: '\u{1FA00}' }]);
  });
});
