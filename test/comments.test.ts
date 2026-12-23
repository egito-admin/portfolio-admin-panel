import { EditorState } from '@codemirror/state';
import { EditorView, type DecorationSet } from '@codemirror/view';
import { expect, test } from 'vitest';
import { paintOf } from '../src/content/colors.ts';
import { comments, setActiveMark, setDraft, setDraftColor, setMarks, signsOf } from '../src/cv/comments.ts';

const TEXT = 'One line with words\nAnother line\nThe last one';
const start = () => EditorState.create({ doc: TEXT, extensions: comments(() => {}, () => {}, () => false) });
const drawn = (state: EditorState) => {
  const found: { words: string; class: string; style: string }[] = [];
  for (const set of state.facet(EditorView.decorations)) (set as DecorationSet).between(0, state.doc.length, (from, to, { spec }) => void (from < to && found.push({ words: state.sliceDoc(from, to), class: spec.class, style: spec.attributes.style })));
  return found;
};
const ana = { user: 'ana', name: 'Ana', color: '#ffffff' };
const bo = { user: 'bo', name: 'Bo', color: '#000000' };
const MARKS = [
  { id: 'a', from: 9, to: 13, color: 'green' as const, people: [ana, bo] },
  { id: 'b', from: 0, to: 3, color: null, people: [ana] },
  { id: 'c', from: 20, to: 27, color: 'red' as const, people: [bo] },
  { id: 'gone', from: 33, to: 33, color: 'blue' as const, people: [ana] },
];

test("a comment's words have its color, and the usual yellow without one", () => {
  const state = start().update({ effects: [setMarks.of(MARKS), setActiveMark.of('c')] }).state;
  expect(drawn(state)).toEqual([
    { words: 'One', class: 'cv-comment', style: '' },
    { words: 'with', class: 'cv-comment colored', style: `--note: ${paintOf('green')}` },
    { words: 'Another', class: 'cv-comment colored active', style: `--note: ${paintOf('red')}` },
  ]);
});

test('the words of a comment being written take the color as it is picked', () => {
  const state = start().update({ effects: setDraft.of({ from: 0, to: 3 }) }).state;
  expect(drawn(state)[0]!.style).toBe('');
  expect(drawn(state.update({ effects: setDraftColor.of('teal') }).state)).toEqual([{ words: 'One', class: 'cv-comment colored active', style: `--note: ${paintOf('teal')}` }]);
});

test('a line has a circle for each person in its comments, for the first one they are in, and it moves with the text', () => {
  const circles = (state: EditorState) => [...signsOf(state)].map(([at, found]) => [at, found.map(({ user, id }) => `${user} ${id}`)]);
  const state = start().update({ effects: setMarks.of(MARKS) }).state;
  expect(circles(state)).toEqual([[0, ['ana b', 'bo a']], [20, ['bo c']]]);
  expect(circles(state.update({ changes: { from: 0, insert: 'New\n' } }).state)).toEqual([[4, ['ana b', 'bo a']], [24, ['bo c']]]);
  expect(signsOf(state).get(0)!.map(({ color }) => color)).toEqual(['#ffffff', '#000000']);
});
