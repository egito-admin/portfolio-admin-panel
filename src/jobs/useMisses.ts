/** The jobs that didn't match, found by their words and their reason, read again when the jobs change. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNews } from '../news.ts';
import { findMisses } from './api.ts';
import type { Miss, Reason } from './stats.ts';

/** How long to wait for the next letter before looking. */
const TYPING = 300;

export interface Misses {
  /** How many for each reason, whether they're listed or not. */
  counts: Partial<Record<Reason, number>>;
  /** Null when only the counts were asked for. */
  list: Miss[] | null;
}

/** With `many` at 0 it only counts. */
export function useMisses(words: string, reason: Reason | null, many: number) {
  const [found, setFound] = useState<Misses | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState(words);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(words), TYPING);
    return () => clearTimeout(timer);
  }, [words]);
  // An answer that comes in after a newer question was asked is an old one.
  const turn = useRef(0);
  const read = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const { counts, misses } = await findMisses(settled, reason, many);
      if (mine !== turn.current) return;
      setFound({ counts, list: many ? misses : null });
      setError(null);
    } catch (failure) {
      if (mine === turn.current) setError((failure as Error).message);
    }
  }, [settled, reason, many]);
  useEffect(() => void read(), [read]);
  useNews('jobs', () => void read());
  return { found, error, read };
}
