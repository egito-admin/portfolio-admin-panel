/**
 * A card from Going live, compared with the site as visitors see it: the live version on
 * the left, the draft on the right. It's the comparison screen of the review board, drawn
 * with the same pieces, for work that's already on the draft, code included.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { draftStatus, loadPending, type Version } from '../api.ts';
import { REPO } from '../config.ts';
import { groupPaths, kindOf } from '../content/groups.ts';
import { versionSide } from '../content/history.ts';
import { pageTitle } from '../content/mdx.ts';
import { pagePath } from '../content/paths.ts';
import { useNews } from '../news.ts';
import { useWorkspace } from '../workspace.tsx';
import { backTo } from './back.ts';
import { ChangeList, ChangeListButton, CodeDrawer, Comparison } from './ChangeList.tsx';
import { Label } from './ChangesPage.tsx';
import { GameCompare, isSettingsView, LIVE_SIDES, needsDiff, SettingsCompare, useFileFocus } from './Compare.tsx';
import { DiffLegend, FileDiffs } from './History.tsx';
import type { PreviewMode } from './Preview.tsx';
import { useNarrow } from './useNarrow.ts';

const GITHUB = `https://github.com/${REPO}/compare/main...draft`;

export function LiveComparePage({ id, file }: { id: string; file: string | null }) {
  const ws = useWorkspace();
  const narrow = useNarrow();
  const [mode, setMode] = useState<PreviewMode>(narrow ? 'phone' : 'desktop');
  const [code, setCode] = useState(file !== null && needsDiff(file));
  const [card, setCard] = useState<{ label: string; version: Version } | 'gone' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const titleOf = (slug: string) => pageTitle(ws.branchText(pagePath(slug))) ?? slug;
    try {
      const status = await draftStatus();
      const group = groupPaths(status.files.map((entry) => entry.path), titleOf).find((candidate) => candidate.id === id);
      setCard(group ? { label: group.label, version: await loadPending(group.paths) } : 'gone');
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  // Again only when something was committed or went live, since the card is what's on the draft.
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useNews('site', load);

  const version = card && card !== 'gone' ? card.version : null;
  const sides = useMemo(() => version && ([versionSide(version, 'before', ws.branch), versionSide(version, 'after', ws.branch)] as const), [version, ws.branch]);
  const body = useFileFocus(file, version !== null);

  if (card === 'gone') {
    return (
      <div className="page">
        <p className="empty">
          This card isn't waiting to go live anymore. <a href="#/changes">Back to the board</a>
        </p>
      </div>
    );
  }

  const kind = kindOf(id);
  const slug = kind === 'game' ? id.slice(5) : null;
  const settings = id.startsWith('file:') && isSettingsView(id.slice(5));
  const drawn = slug !== null || settings;

  let main: ReactNode;
  if (error) main = <p className="error">{error}</p>;
  else if (!version || !sides) main = <p className="hint compare-loading">Loading…</p>;
  else if (slug) {
    main = (
      <GameCompare
        slug={slug}
        mode={mode}
        before={sides[0]}
        after={sides[1]}
        replaced={version.files.filter((entry) => entry.before === null && entry.after === null).map((entry) => entry.path)}
        labels={LIVE_SIDES}
        missing={["This game is new, so the site doesn't have it yet.", 'Going live deletes the game.']}
      />
    );
  } else if (settings) main = <SettingsCompare paths={version.files.map((entry) => entry.path)} before={sides[0]} after={sides[1]} labels={LIVE_SIDES} />;
  else {
    main = (
      <div className="compare-files">
        <DiffLegend labels={LIVE_SIDES} />
        <FileDiffs files={version.files} version={version} labels={LIVE_SIDES} commitUrl={GITHUB} />
      </div>
    );
  }

  return (
    <Comparison>
      <header className="compare-bar">
        <a className="compare-back" {...backTo('/changes')} aria-label="Back to the board">
          ←
        </a>
        {card && <Label kind={kind} title={card.label} />}
        <strong className="compare-title">{card?.label}</strong>
        <span className="compare-state live">Going live</span>
        <span className="compare-spacer" />
        {slug && (
          <div className="preview-modes compare-modes" role="radiogroup" aria-label="Page width">
            {(['desktop', 'phone'] as const).map((option) => (
              <button key={option} type="button" role="radio" aria-checked={mode === option} className={mode === option ? 'on' : ''} onClick={() => setMode(option)}>
                {option === 'desktop' ? 'Desktop' : 'Phone'}
              </button>
            ))}
          </div>
        )}
        <ChangeListButton />
        {drawn && (
          <button type="button" className={`small ${code ? 'on' : ''}`} aria-pressed={code} onClick={() => setCode(!code)}>
            Code
          </button>
        )}
        <a className="bar-link" href={GITHUB} target="_blank" rel="noreferrer">
          On GitHub ↗
        </a>
      </header>
      <div className="compare-body" ref={body}>
        <ChangeList />
        {code && drawn && version && (
          <CodeDrawer onClose={() => setCode(false)}>
            <DiffLegend labels={LIVE_SIDES} />
            <FileDiffs files={version.files} version={version} labels={LIVE_SIDES} commitUrl={GITHUB} />
          </CodeDrawer>
        )}
        <div className="compare-main">{main}</div>
      </div>
    </Comparison>
  );
}
