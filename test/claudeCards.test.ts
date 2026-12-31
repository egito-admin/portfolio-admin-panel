/** Which card on the board Claude's news goes on, and when it needs a card of its own. */
import { describe, expect, test } from 'vitest';
import { isHeld, type Action, type ClaudeRequest, type Standing } from '../src/content/claude.ts';
import { isAsking, isTouched, placeNews } from '../src/content/claudeCards.ts';

const AT = '2026-12-24T12:00:00Z';
const request = (change: Partial<ClaudeRequest> = {}): ClaudeRequest => ({
  id: 'r1', documentId: 'cv-a', game: null, jobId: null, answerId: null, contextPath: null, addsJob: false, instructions: 'Shorter', askedBy: 'ana', askedAt: AT, startedAt: AT, heardAt: AT, finishedAt: AT, summary: 'Done', outcome: 'done', reply: null, repliedAt: null,
  saves: 1, stoppedAt: null, settledAt: null, dismissedAt: null, name: 'A', leftToDo: null, fromChat: false, chatUrl: null, holds: [], proposed: [], done: [], ...change,
});
const action = (change: Partial<Action> = {}): Action => ({
  id: 1, action: 'edit', kind: 'cv', item: 'cv-a', name: 'A', affects: [], madeAt: AT, settledAt: null, revertedAt: null, revertedBy: null, isGone: false, isText: true, purpose: null, forJob: false, before: null, after: null, ...change,
});
const created = action({ id: 2, action: 'create', item: 'cv-new', isText: false });
const place = (one: ClaudeRequest, cards: string[] = [], standing: Standing = 'done') =>
  Object.fromEntries([...placeNews([one], [{ request: one, standing }], new Set(cards))].map(([id, news]) => [id, [news.answers.length, news.undecided.map((done) => done.id)]]));

describe("Claude's news on the board", () => {
  test('goes on the card of what it was asked about', () => {
    expect(place(request({ done: [action()] }), ['edit:cv-a', 'edit:other'])).toEqual({ 'edit:cv-a': [1, []] });
    expect(place(request({ documentId: null, game: 'snake' }), ['game:snake'])).toEqual({ 'game:snake': [1, []] });
  });

  test('goes on a card it changed when what it was asked about has none', () => {
    expect(place(request({ done: [action({ kind: 'post', item: 'pong' })] }), ['game:pong'])).toEqual({ 'game:pong': [1, []] });
  });

  test("goes on the card of a setting, a picture or a proposal it made", () => {
    const chat = { documentId: null, fromChat: true };
    expect(place(request({ ...chat, done: [action({ kind: 'site', item: 'info' })] }), ['file:src/config/site.json'])).toEqual({ 'file:src/config/site.json': [1, []] });
    expect(place(request({ ...chat, done: [action({ kind: 'media', item: 'snake/boss.webp', action: 'create', isText: false })] }), ['game:snake'])).toEqual({ 'game:snake': [1, []] });
    expect(place(request({ ...chat, done: [action({ kind: 'media', item: 'shared/boss.webp', action: 'create', isText: false })] }), ['shared'])).toEqual({ shared: [1, []] });
    const proposed = [{ id: 'p1', path: 'a.md', status: 'pending' as const, what: 'edit' as const, updatedAt: AT }];
    expect(place(request({ ...chat, proposed }), ['context:p1'])).toEqual({ 'context:p1': [1, []] });
    // Once it's decided there's nothing left to do about it.
    expect(place(request({ ...chat, proposed: [{ ...proposed[0]!, status: 'approved' }] }))).toEqual({});
  });

  test('gets a card of its own for what no review covers, with the answer on it', () => {
    expect(place(request({ done: [created] }))).toEqual({ 'edit:cv-new': [1, [2]] });
    // The answer goes on the card there is, and only what was created gets a new one.
    expect(place(request({ done: [action(), created] }), ['edit:cv-a'])).toEqual({ 'edit:cv-a': [1, []], 'edit:cv-new': [0, [2]] });
  });

  test('puts a rename on the card of the same thing, instead of making a second one', () => {
    expect(place(request({ done: [action(), action({ id: 3, action: 'rename', isText: false })] }), ['edit:cv-a'])).toEqual({ 'edit:cv-a': [1, [3]] });
  });

  test('keeps a question on the board with no card for it, and lets a finished edit go once it was reviewed', () => {
    const settled = [action({ settledAt: AT })];
    expect(place(request({ outcome: 'question', done: settled }))).toEqual({ 'edit:cv-a': [1, []] });
    expect(place(request({ done: settled }))).toEqual({});
    expect(place(request({ outcome: 'partly', done: settled }))).toEqual({ 'edit:cv-a': [1, []] });
    expect(place(request({ done: [] }))).toEqual({ 'edit:cv-a': [1, []] });
    expect(place(request({ documentId: null, done: [] }))).toEqual({ 'claude:r1': [1, []] });
  });

  test('says nothing while Claude works or before the request is sent, but keeps what waits for a decision', () => {
    expect(place(request({ finishedAt: null, done: [created] }), [], 'working')).toEqual({ 'edit:cv-new': [0, [2]] });
    expect(place(request({ finishedAt: null, startedAt: null }), ['edit:cv-a'], 'waiting')).toEqual({});
  });

  test("leaves a request that waits for a yes to its own card, until there's an answer to read", () => {
    const hold = { id: 1, what: 'delete' as const, kind: 'cv' as const, item: 'cv-a', name: 'A', affects: [], decidedAt: null };
    const held = request({ documentId: null, fromChat: true, finishedAt: null, holds: [hold] });
    expect(isHeld(held)).toBe(true);
    expect(place(held, [], 'quiet')).toEqual({});
    expect(place({ ...held, finishedAt: AT, done: [] })).toEqual({ 'claude:r1': [1, []] });
    expect(place({ ...held, holds: [{ ...hold, decidedAt: AT }] }, [], 'quiet')).toEqual({ 'claude:r1': [1, []] });
    expect(isHeld({ ...held, stoppedAt: AT })).toBe(false);
  });

  test('has the questions first, and stops asking once they are answered', () => {
    const [done, question] = [request(), request({ id: 'r2', outcome: 'question' })];
    const news = placeNews([done, question], [{ request: done, standing: 'done' }, { request: question, standing: 'done' }], new Set(['edit:cv-a'])).get('edit:cv-a')!;
    expect(news.answers.map((one) => one.request.id)).toEqual(['r2', 'r1']);
    expect(isAsking(news)).toBe(true);
    expect(isAsking({ ...news, answers: [{ request: { ...question, repliedAt: AT }, standing: 'waiting' }] })).toBe(false);
  });

  test('says that Claude changed a card only when it did, and it was not reverted', () => {
    expect([request({ done: [action()] }), request(), request({ done: [action({ revertedAt: AT })] })].map((one) => isTouched(one, 'edit:cv-a'))).toEqual([true, false, false]);
  });
});
