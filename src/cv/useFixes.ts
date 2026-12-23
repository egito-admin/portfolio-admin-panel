/** The fixes that work for the errors on the screen, by the error's place in the list. */
import { useEffect, useState } from 'react';
import type { Source } from './files.ts';
import { applyFix, guess, helped, type Fix } from './fixes.ts';
import type { Named } from './language.ts';
import { drawCv, type SourceProblem } from './typst.ts';

/** Trying a fix draws the page again, so it waits until nobody is typing, and only for the first errors. */
const PAUSE = 700;
const FIRST = 3;
const NONE: Map<number, Fix[]> = new Map();

export function useFixes({ source, text, problems, names, isLayout }: { source: Source | null; text: string; problems: SourceProblem[]; names: Named[]; isLayout: boolean }) {
  const [found, setFound] = useState<{ text: string; fixes: Map<number, Fix[]> } | null>(null);
  useEffect(() => {
    if (!source) return;
    let latest = true;
    const timer = setTimeout(async () => {
      const fixes = new Map<number, Fix[]>();
      for (const [index, problem] of problems.entries()) {
        if (index >= FIRST || problem.severity !== 'error') continue;
        const working: Fix[] = [];
        for (const fix of guess(text, problem, names)) {
          const fixed = applyFix(text, fix);
          const after = await drawCv(isLayout ? { ...source, layout: fixed } : { ...source, content: fixed }).catch(() => null);
          if (!latest) return;
          if (after && helped(problem, problems, after.problems) && !working.some((other) => other.label === fix.label)) working.push(fix);
        }
        if (working.length) fixes.set(index, working.slice(0, 2));
      }
      if (fixes.size) setFound({ text, fixes });
    }, PAUSE);
    return () => {
      latest = false;
      clearTimeout(timer);
    };
  }, [source, text, problems, names, isLayout]);
  // Their places are only right in the text they were made for.
  return found?.text === text ? found.fixes : NONE;
}
