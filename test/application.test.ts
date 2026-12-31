import { describe, expect, it } from 'vitest';
import { asRequest } from '../src/claude.ts';
import { changesTo, isAtWork, isUnchecked, lastAsk, stateOf, stepsOn, undecidedIn } from '../src/jobs/application.ts';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const at = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const action = (id: number, item: string, more = {}) => ({ id, action: 'edit', kind: 'answer', item, name: 'Why us?', affects: [], made_at: at(5), settled_at: null, reverted_at: null, is_text: true, is_gone: false, before: null, after: null, ...more });
const request = (id: string, more = {}) => asRequest({ id, job_id: 'j', answer_id: null, instructions: 'Draft it.', asked_by: 'me', asked_at: at(30), started_at: at(29), heard_at: at(5), finished_at: at(5), replied_at: null, outcome: 'done', summary: 'Drafted.', saves: 1, done: [], proposed: [], holds: [], ...more });

describe('an application with Claude', () => {
  it('has the last request about all of it and about each answer, until they are over', () => {
    const requests = [request('b', { answer_id: 'why' }), request('a2'), request('a1')];
    expect(lastAsk(requests, null)?.id).toBe('a2');
    expect(lastAsk(requests, 'why')?.id).toBe('b');
    expect(lastAsk(requests, 'pay')).toBeNull();
    // An older one doesn't come back once the last is closed or was called off.
    expect(lastAsk([request('a2', { dismissed_at: at(1) }), request('a1')], null)).toBeNull();
    expect(lastAsk([request('a2', { stopped_at: at(1) }), request('a1')], null)).toBeNull();
  });

  it('lists what Claude did to one answer in any request, the newest first, while it waits', () => {
    const requests = [
      request('b', { answer_id: 'why', done: [action(5, 'why')] }),
      request('a', { done: [action(1, 'why', { action: 'create', is_text: false }), action(2, 'pay'), action(3, 'why', { reverted_at: at(1) }), action(4, 'why', { settled_at: at(1) })] }),
    ];
    expect(stepsOn(requests, 'why').map(({ action: { id }, request: of }) => [id, of])).toEqual([[5, 'b'], [1, 'a']]);
    expect(undecidedIn({ requests }).map(({ id }) => id)).toEqual([5, 1, 2]);
  });

  it('has the edits by hand between the ones of Claude, by when they were made', () => {
    const edit = (id: number, item: string, minutes: number, more = {}) => ({ id, item, madeBy: 'gaby', madeAt: at(minutes), checkedAt: null, load: async () => ({ before: '', after: '' }), ...more });
    const edits = [edit(3, 'pay', 1), edit(2, 'why', 2, { checkedAt: at(1) }), edit(1, 'why', 8, { madeBy: 'me' })];
    const requests = [request('a', { done: [action(1, 'why', { made_at: at(9) }), action(2, 'why', { made_at: at(5) })] })];
    expect(changesTo({ requests, edits }, 'why').map((change) => ('action' in change ? `claude ${change.action.id}` : `hand ${change.id}`))).toEqual(['hand 2', 'claude 2', 'hand 1', 'claude 1']);
    expect([isUnchecked(edits, 'pay', 'gaby'), isUnchecked(edits, 'why', 'gaby'), isUnchecked(edits, 'why', 'me'), isUnchecked(edits, 'pay', 'me')]).toEqual([true, false, true, false]);
  });

  it('is busy where Claude works: on one answer, or on everything', () => {
    const working = { finished_at: null, outcome: null, heard_at: at(1) };
    const one = [request('b', { ...working, answer_id: 'why' })];
    expect([isAtWork(one, NOW), isAtWork(one, NOW, 'why'), isAtWork(one, NOW, 'pay')]).toEqual([true, true, false]);
    expect(isAtWork([request('a', working)], NOW, 'pay')).toBe(true);
  });

  it('says first what needs the person', () => {
    const asks = [request('c', { answer_id: 'pay', finished_at: null, outcome: null, heard_at: at(1) }), request('b', { answer_id: 'why', outcome: 'question' }), request('a')];
    expect(stateOf({ requests: asks, ready: null }, NOW).label).toBe('Claude needs you');
    expect(stateOf({ requests: asks.toSpliced(1, 1), ready: null }, NOW).label).toBe('Claude is drafting');
    expect(stateOf({ requests: [request('a')], ready: null }, NOW).label).toBe('Claude finished');
    expect(stateOf({ requests: [request('a')], ready: {} as never }, NOW).label).toBe('Ready to approve');
  });
});
