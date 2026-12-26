/**
 * What an open panel does for Claude, since the connector can't: it makes the PDFs that Claude asked to put
 * on the site, and a small copy of each picture that's too big for Claude to look at. It also
 * deletes the clips that were attached to a request nobody sent. A PDF is a change in review like one a person puts there.
 */
import { useCallback, useEffect, useRef } from 'react';
import { dropOldClips, imageFile } from './attachments.ts';
import { checkPdfFree, keepView, loadViews, takePdf, tellPdf } from './claude.ts';
import { toCopy } from './content/views.ts';
import { keepPdf, loadCv, loadRules, presentSource } from './cv/api.ts';
import { approversOf, blocks, checkCv, sayCheck, warns } from './cv/checks.ts';
import { readPage } from './cv/page.ts';
import { pinned } from './cv/site.ts';
import { buildPdf, drawCv } from './cv/typst.ts';
import { useNews } from './news.ts';
import { useUploadSizes } from './ui/useUploadSizes.ts';
import { useWorkspace } from './workspace.tsx';

/** How long the panel is open before it makes copies, so opening it stays quick. */
const SETTLED = 5_000;

type PutPdf = ReturnType<typeof useWorkspace>['putPdfOnSite'];

/** Makes one, with the checks a person's goes through, and puts it in review. */
async function makePdf({ id, documentId, path }: NonNullable<Awaited<ReturnType<typeof takePdf>>>, put: PutPdf): Promise<void> {
  const cv = await loadCv(documentId);
  if (!cv) throw new Error('The CV was deleted.');
  const layout = cv.layoutId ? await loadCv(cv.layoutId) : null;
  const [source, rules] = await Promise.all([presentSource(cv, layout ?? undefined), loadRules()]);
  const { svg, problems } = await drawCv(source);
  const checks = checkCv({ content: cv.content, problems, page: svg === undefined ? null : readPage(svg), rules, purpose: cv.purpose });
  const stopped = blocks(checks);
  if (stopped.length) throw new Error(stopped.map(sayCheck).join('\n'));
  await pinned(cv, layout);
  const { pdf } = await buildPdf(source);
  const layoutVersion = layout?.version ?? null;
  await keepPdf(cv.id, `${cv.version}-${layoutVersion ?? 0}`, pdf);
  const approvers = approversOf(cv.content, rules);
  const notes = [...warns(checks).map(sayCheck), ...(approvers.length ? [`${approvers.join(' and ')} have to approve this text in writing first.`] : [])].join('\n');
  // Asked right before, since the upload goes over what's there.
  await checkPdfFree(id);
  await put(path, pdf, (base) => tellPdf(id, { version: cv.version, layoutVersion, base, notes }));
}

/** Once, for the whole panel, for whoever may see the CVs. */
export function useClaudeErrands(isOn: boolean) {
  const { content, changes, urlOf, putPdfOnSite } = useWorkspace();
  const sizes = useUploadSizes();
  const latest = useRef({ changes, sizes, urlOf, putPdfOnSite });
  latest.current = { changes, sizes, urlOf, putPdfOnSite };

  const isMaking = useRef(false);
  const isLoaded = content !== null;
  const makePdfs = useCallback(async () => {
    // Without the draft's files there's nothing to say which PDF this one replaces.
    if (!isOn || !isLoaded || isMaking.current) return;
    isMaking.current = true;
    try {
      for (let wanted = await takePdf(); wanted; wanted = await takePdf()) {
        const { id } = wanted;
        await makePdf(wanted, latest.current.putPdfOnSite).catch((failure: Error) => tellPdf(id, { problem: failure.message }));
      }
    } catch {
      // It stays asked for, and the next look finds it.
    } finally {
      isMaking.current = false;
    }
  }, [isOn, isLoaded]);
  useEffect(() => void makePdfs(), [makePdfs]);
  useNews('claude', () => void makePdfs());

  useEffect(() => {
    if (isOn) void dropOldClips().catch(() => {});
  }, [isOn]);

  // A copy is made again only when its picture changes.
  const uploads = changes.filter(({ kind }) => kind === 'file').map(({ path, updatedAt }) => `${path} ${updatedAt} ${sizes.get(path) ?? ''}`).join();
  useEffect(() => {
    if (!isOn || !content) return;
    let isCurrent = true;
    const copy = async () => {
      const { changes, sizes, urlOf } = latest.current;
      for (const one of toCopy(content.media, changes, sizes, await loadViews())) {
        if (!isCurrent) return;
        const url = await urlOf(one.path);
        const response = url && (await fetch(url).catch(() => null));
        // Claude is told that there's no copy yet, and the next time the panel opens it tries again.
        if (response && response.ok) await keepView(one.path, one, await imageFile(one.path, await response.blob())).catch(() => {});
      }
    };
    const timer = setTimeout(() => void copy().catch(() => {}), SETTLED);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [isOn, content, uploads]);
}
