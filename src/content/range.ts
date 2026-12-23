/** Where some words are after an edit. Typing at either end isn't part of them. The database moves comments by the same rule (cv_move). */
export function moveRange<Range extends { from: number; to: number }>(range: Range, changes: { mapPos: (position: number, side: number) => number }): Range {
  const from = changes.mapPos(range.from, 1);
  return { ...range, from, to: Math.max(from, changes.mapPos(range.to, -1)) };
}
