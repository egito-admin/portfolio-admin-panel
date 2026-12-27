/**
 * The card of a PDF made from one of the library's CVs, on the comparison screen (Compare.tsx):
 * the page the site has beside the new one, with the words only one of them has marked, and
 * the text's diff in the drawer. Both are drawn from the versions their PDFs were made from.
 */
import { useEffect, useState } from 'react';
import type { Change } from '../api.ts';
import { cvTitle } from '../content/cvs.ts';
import { loadCvs, type CvDocument } from '../cv/api.ts';
import { siteIsBehind } from '../cv/library.ts';
import { asMade, onSite } from '../cv/site.ts';
import { useWorkspace } from '../workspace.tsx';
import { CodeDrawer } from './ChangeList.tsx';
import { CvPages, CvTextDiff, PAIR_HINT, type Side } from './CvCompare.tsx';
import { DiffView } from './DiffView.tsx';

interface Sides {
  /** Null when the site's PDF can't be drawn: nobody made it here, or its version is gone. */
  left: Side | null;
  right: Side;
  name: string;
  /** The CV was edited after this PDF was made. */
  older: boolean;
  /** The site has another of the library's CVs there. */
  replaced: CvDocument | null;
}

/** Null when the CV was deleted since. */
async function loadSides({ path, cv: made }: Change, labels: [string, string]): Promise<Sides | null> {
  const documents = await loadCvs();
  const cv = documents.find((item) => item.id === made!.id);
  if (!cv) return null;
  const has = onSite(documents, path);
  const had = has && (await asMade(has, { version: has.siteVersion!, layoutId: has.siteLayoutId, layoutVersion: has.siteLayoutVersion }).catch(() => null));
  const layout = documents.find((item) => item.id === cv.layoutId);
  return {
    left: had ? { key: `${has.id} ${has.siteVersion}`, label: labels[0], ...had } : null,
    right: { key: `${cv.id} ${made!.version} ${made!.layoutVersion}`, label: labels[1], ...(await asMade(cv, made!)) },
    name: cv.name,
    older: siteIsBehind({ ...cv, sitePath: path, siteVersion: made!.version, siteLayoutId: made!.layoutId, siteLayoutVersion: made!.layoutVersion }, layout),
    replaced: has && has.id !== cv.id ? has : null,
  };
}

export function CvCard({ change, code, onCloseCode, labels }: { change: Change; code: boolean; onCloseCode: () => void; labels: [string, string] }) {
  const { branch, urlOf } = useWorkspace();
  const [sides, setSides] = useState<Sides | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [pdfs, setPdfs] = useState<(string | null)[]>([null, null]);
  // Read again for each version of the change, which is what gets approved.
  useEffect(() => {
    let here = true;
    loadSides(change, labels).then(
      (next) => here && (setSides(next), setError(null)),
      (failure: Error) => here && setError(failure.message),
    );
    Promise.all([branch.urlOf(change.path), urlOf(change.path)]).then((urls) => here && setPdfs(urls));
    return () => {
      here = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [change.path, change.updatedAt, branch, urlOf]);

  const link = (url: string | null, words: string) =>
    url && (
      <a href={url} target="_blank" rel="noreferrer">
        {words}
      </a>
    );
  if (error || sides === null) {
    return (
      <div className="compare-main">
        <p className={error ? 'error' : 'hint'}>{error ?? 'The CV this PDF was made from was deleted since, so only the files can be compared.'}</p>
        <DiffView change={change} />
      </div>
    );
  }
  if (!sides) return <p className="hint compare-loading">Loading…</p>;
  const { left, right, name, older, replaced } = sides;
  return (
    <>
      {code && (
        <CodeDrawer onClose={onCloseCode}>
          <CvTextDiff left={left} right={right} labels={labels} />
        </CodeDrawer>
      )}
      <div className="compare-main">
        <CvPages
          left={left}
          right={right}
          labels={labels}
          apart={replaced !== null}
          hint={
            <>
              The {cvTitle(change.path)} becomes a PDF of {replaced ? `${name}, in place of ${replaced.name}` : name}. {older && `${name} was edited after this PDF was made, and those edits aren't in it. `}
              {replaced && `${PAIR_HINT} `}
              {link(pdfs[1], 'Open the new PDF')}
            </>
          }
          empty={pdfs[0] ? <span>The PDF on the site wasn't made here, so it can't be compared. {link(pdfs[0], 'Open it')}</span> : "The site doesn't have this CV yet."}
        />
      </div>
    </>
  );
}
