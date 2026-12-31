/** Which answers wait for a person. Every question here is made up. */
import { expect, test } from 'vitest';
import { needsYou, type Answer } from '../src/jobs/answers.ts';

const answer = (over: Partial<Answer>): Answer => ({ id: '1', question: 'When can you start?', answer: '', needs_input: null, max_length: null, is_required: false, version: 1, text_version: 1, ...over });

test.each<[string, Partial<Answer>, boolean]>([
  ['one that Claude asks about', { answer: 'Soon', needs_input: 'Which day?' }, true],
  ['an empty one the form requires', { answer: ' ', is_required: true }, true],
  ['an empty one it does not', {}, false],
  ['one with an answer', { answer: 'In March', is_required: true }, false],
])('%s', (_, over, needs) => {
  expect(needsYou(answer(over))).toBe(needs);
});
