/** A game's page open in several places at once (useCursors.ts). A cursor is a place in its write-up. */
import { useCallback, useMemo } from 'react';
import { splitBody, splitMdx } from '../content/mdx.ts';
import { pagePath } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { useCursors, type Caret } from './useCursors.ts';

interface Options {
  slug: string;
  /** The write-up as it's on the screen. */
  body: string;
  /** The whole page as it's on the screen. */
  text: string;
  isVisual: boolean;
  caret: () => Caret | null;
  withClaude: boolean;
}

export function usePostLive({ slug, body, text, isVisual, caret, withClaude }: Options) {
  const { sharedOf, changeOf, readAgain } = useWorkspace();
  const path = pagePath(slug);
  const { text: page, version } = sharedOf(path);
  const shared = useMemo(() => ({ body: splitBody(splitMdx(page ?? '').body).text, version }), [page, version]);
  const read = useCallback(() => readAgain(path), [readAgain, path]);
  return useCursors({ topic: `post:${slug}`, body, shared, isSaved: text === page, isClaudes: changeOf(path)?.throughClaude === true, readAgain: read, isVisual, caret, withClaude });
}
