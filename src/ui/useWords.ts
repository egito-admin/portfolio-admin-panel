/**
 * Asks the portfolio function which words to avoid are in some files, again a moment after
 * they change.
 */
import { useCallback, useEffect, useState } from 'react';
import { findWords, type WordFile, type WordsFound } from '../api.ts';
import { useNews } from '../news.ts';

/** How long typing has to stop for. */
const PAUSE = 600;

export interface WordCheck extends WordsFound {
  /** Why the last look failed, so finding nothing isn't taken for a pass. */
  error: string | null;
  /** Looks again, after the lists changed. */
  again: () => void;
}

export function useWords(files: WordFile[]): WordCheck {
  const asking = JSON.stringify(files);
  const [answer, setAnswer] = useState<WordsFound>({ found: [], listed: true });
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      findWords(JSON.parse(asking) as WordFile[]).then(
        (next) => {
          if (!current) return;
          setAnswer(next);
          setError(null);
        },
        (failure: Error) => current && setError(failure.message),
      );
    }, PAUSE);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [asking, round]);

  const again = useCallback(() => setRound((count) => count + 1), []);
  useNews('words', again);
  return { ...answer, error, again };
}
