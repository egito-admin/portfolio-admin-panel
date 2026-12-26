/**
 * Draws each CV Claude just saved and leaves its page count and errors for it to read, since only
 * a panel can draw one. Claude's save waits a moment for that (career/requests.ts in
 * egito-backend), and says that nothing was checked when no panel is open.
 */
import { useEffect, useRef } from 'react';
import { reportCheck, toCheck, useRequests } from './claude.ts';
import { SILENT } from './content/claude.ts';
import { loadCv, presentSource } from './cv/api.ts';
import { hasPage } from './cv/library.ts';
import { readPage } from './cv/page.ts';
import { drawCv, inFile, typstReady } from './cv/typst.ts';

/** As many problems as Claude can do something about at a time. */
const MOST = 20;

async function draw(id: string) {
  const cv = await loadCv(id);
  if (!cv || !hasPage(cv)) return;
  const layout = cv.layoutId ? await loadCv(cv.layoutId) : null;
  const { svg, problems } = await drawCv(await presentSource(cv, layout ?? undefined));
  const lines = problems.filter(({ severity }) => severity === 'error').map((problem) => `Line ${problem.line}${inFile(problem.file)}: ${problem.message}`.slice(0, 400));
  await reportCheck(cv, layout?.version ?? null, svg === undefined ? null : readPage(svg).pages, lines.slice(0, MOST));
}

/** Once, for the whole panel, for whoever may see the CVs. */
export function useClaudeChecks(isOn: boolean) {
  const requests = useRequests();
  const busy = useRef(false);
  const again = useRef(false);
  const recent = requests.filter(({ heardAt, documentId, done }) => heardAt !== null && Date.now() - Date.parse(heardAt) < SILENT && (documentId !== null || done.some(({ kind }) => kind !== 'post')));
  const saves = recent.map(({ id, saves }) => `${id} ${saves}`).join();
  const open = recent.find(({ documentId }) => documentId)?.documentId ?? null;

  useEffect(() => {
    if (!isOn || !saves) return;
    const work = async () => {
      // Loading the compiler takes longer than Claude waits, so it's ready before the first save.
      if (!typstReady() && open) await draw(open);
      do {
        again.current = false;
        for (const id of await toCheck()) await draw(id);
      } while (again.current);
    };
    if (busy.current) return void (again.current = true);
    busy.current = true;
    // Without the result Claude is told that nothing was checked.
    void work().catch(() => {}).finally(() => (busy.current = false));
  }, [isOn, saves, open]);
}
