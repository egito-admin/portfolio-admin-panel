/**
 * For a text box someone else can be writing in too: when their edit comes in, the cursor stays
 * where it was in the text. The browser would take it to the end.
 */
import { ChangeSet } from '@codemirror/state';
import { useLayoutEffect, useRef } from 'react';
import { editsBetween } from '../content/diff.ts';

export function useKeptCaret<Box extends HTMLInputElement | HTMLTextAreaElement>(value: string) {
  const ref = useRef<Box>(null);
  const box = ref.current;
  // Read before the new value goes in. What was typed here is in the box already.
  const isTyping = box !== null && box.value !== value && (box.getRootNode() as Document | ShadowRoot).activeElement === box;
  const before = isTyping ? { text: box.value, from: box.selectionStart ?? 0, to: box.selectionEnd ?? 0 } : null;
  useLayoutEffect(() => {
    if (!before) return;
    const edits = ChangeSet.of(editsBetween(before.text, value), before.text.length);
    ref.current?.setSelectionRange(edits.mapPos(before.from), edits.mapPos(before.to));
  });
  return ref;
}
