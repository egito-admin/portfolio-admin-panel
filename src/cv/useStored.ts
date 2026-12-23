/** A choice about how the page looks, kept in this browser. */
import { useState } from 'react';

export function useStored<Value>(name: string, initial: Value): [Value, (value: Value) => void] {
  const key = `cv-${name}`;
  const [value, setValue] = useState<Value>(() => {
    const kept = localStorage.getItem(key);
    return kept === null ? initial : (JSON.parse(kept) as Value);
  });
  return [value, (next) => (localStorage.setItem(key, JSON.stringify(next)), setValue(next))];
}
