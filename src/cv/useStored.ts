/** A choice about how the page looks, kept in this browser. */
import { useState } from 'react';

export function useStored<Value>(name: string, initial: Value): [Value, (value: Value) => void] {
  const key = `cv-${name}`;
  const [value, setValue] = useState<Value>(() => {
    const kept = localStorage.getItem(key);
    if (kept === null) return initial;
    const value = JSON.parse(kept) as Value;
    // A choice added since then starts as it does for everyone.
    return value instanceof Object && !Array.isArray(value) ? { ...initial, ...value } : value;
  });
  return [value, (next) => (localStorage.setItem(key, JSON.stringify(next)), setValue(next))];
}
