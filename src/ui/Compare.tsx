/**
 * A card from the review board, compared the way a reviewer judges it: by how the page
 * looks. "Before" is the draft branch's version (what goes live once the draft is
 * published), and "With this change" is the saved one. Words only one side has are colored,
 * red before and green after, and so are pictures (compare.ts and compareMarks.ts). The code
 * diff of the same files opens in a drawer on the left, and the card's review buttons sit
 * in the bar, so looking and deciding happen in one place.
 *
 * A game is drawn as its page, header included. The colors and site info are drawn as two
 * copies of the mock, with a list of what changed, the hero's games as their covers, and
 * the tags as a list of the ones that changed. A PDF of a CV
 * from the library is drawn too (CvCard.tsx), and the edits to a CV's code have a screen of
 * their own (CvEditCard.tsx).
 * Anything else (PDFs uploaded by hand, code) shows its diffs. Opened from one of the card's files, the
 * screen starts at that file wherever a diff is what shows it.
 * The history (History.tsx) draws its versions with the same pieces: GameCompare,
 * SettingsCompare and Column take both sides and their names.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useAuth } from '../auth.tsx';
import { SITE_ORIGIN } from '../config.ts';
import { saverOf } from '../content/claude.ts';
import { changedMedia, orderChanges, outlineCss, settingsChanges, unshownChanges, type SettingChange } from '../content/compare.ts';
import { wordDiff, type Segment } from '../content/diff.ts';
import { headerModel } from '../content/gameHeader.ts';
import { groupChanges, kindOf, listDifference, type Group } from '../content/groups.ts';
import { pageTitle, parseBody, readFields, splitBody, splitMdx } from '../content/mdx.ts';
import { mockState, type MockState } from '../content/mockState.ts';
import { BANNER_PATH, coverPath, GAME_PAGE, GAMES_DIR, HERO_PATH, isTagPath, ORDER_PATH, pagePath, SITE_PATH, TAGS_PATH, THEME_PATH } from '../content/paths.ts';
import { mediaPaths, themeVariableMap, themeVariables } from '../content/preview.ts';
import { canReview, columnOf, sendBackOf } from '../content/review.ts';
import { logoPath, readTags, tagChanges, withTags, type Tag, type TagChange, type Tags } from '../content/tags.ts';
import type { Change } from '../api.ts';
import { useWorkspace, type Source } from '../workspace.tsx';
import { ClaudeAnswers } from './ClaudeAnswer.tsx';
import { CardSteps, EditButton, RefusalBox, useMembers, useStep } from './CardSteps.tsx';
import { ChangeList, ChangeListButton, CodeDrawer, Comparison, showElement, useListed, type ListedChange } from './ChangeList.tsx';
import { CvCard } from './CvCard.tsx';
import { Label } from './ChangesPage.tsx';
import { markPages, MARK_CSS, showMedia } from './compareMarks.ts';
import { DiffView, MediaPair } from './DiffView.tsx';
import { GameFooter, GameHeader, useShadowCss } from './GameHeader.tsx';
import { Preview, type PreviewHandle, type PreviewMode } from './Preview.tsx';
import { TagIcon } from './TagIcon.tsx';
import { useNarrow } from './useNarrow.ts';

const BOARD_SIDES: [string, string] = ['Before', 'With this change'];
export const LIVE_SIDES: [string, string] = ['Live now', 'After going live'];
/** What both sides of a comparison are called, for a card in this column. */
export const sidesOf = (column: keyof typeof COLUMN_NAME) => (column === 'live' ? LIVE_SIDES : BOARD_SIDES);
const GONE_COLOR = '#ff6b6b';
const NEW_COLOR = '#42be65';
export const COLUMN_NAME = { editing: 'Editing', review: 'In review', approved: 'Approved', live: 'Going live' } as const;

/**
 * The draft branch with only one card's changes on top: the "after" side. Drawing from every
 * saved change instead would let another card's edits (new colors, say) show up here as if
 * they were this card's.
 */
function withChanges(branch: Source, changes: Change[], savedUrlOf: Source['urlOf']): Source {
  const byPath = new Map(changes.map((change) => [change.path, change]));
  return {
    textOf: (path) => {
      const change = byPath.get(path);
      if (!change) return branch.textOf(path);
      return change.kind === 'text' ? (change.content ?? '') : change.kind === 'delete' ? undefined : branch.textOf(path);
    },
    urlOf: async (path) => {
      const change = byPath.get(path);
      if (!change) return branch.urlOf(path);
      return change.kind === 'file' ? savedUrlOf(path) : change.kind === 'delete' ? null : branch.urlOf(path);
    },
  };
}

/** Whether a file needs its diff to be seen: anything but a game's page and the settings drawn on the mock. */
export const needsDiff = (path: string) => !GAME_PAGE.test(path) && !isSettingsView(path);

/** Whether two moments of a card say the same. A review step changes nothing to read, and a new picture can have the old one's name. */
const readsSame = (a: Group, b: Group) => {
  const said = ({ changes }: Group) => JSON.stringify(changes.map(({ path, kind, content, updatedAt }) => [path, kind, kind === 'file' ? updatedAt : content]).sort());
  return said(a) === said(b);
};

/** Scrolls to the clicked file's diff once it's on screen, and outlines it (the section with its data-file). */
export function useFileFocus(file: string | null, ready: boolean) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!file || !ready) return;
    const section = [...(box.current?.querySelectorAll<HTMLElement>('[data-file]') ?? [])].find((candidate) => candidate.dataset.file === file);
    section?.classList.add('focused');
    section?.scrollIntoView({ block: 'start' });
  }, [file, ready]);
  return box;
}

export function ComparePage({ id, file }: { id: string; file: string | null }) {
  const ws = useWorkspace();
  const { role } = useAuth();
  const { roles, who } = useMembers();
  const { busy, error, step } = useStep();
  const narrow = useNarrow();
  const [mode, setMode] = useState<PreviewMode>(narrow ? 'phone' : 'desktop');
  const [code, setCode] = useState(file !== null && needsDiff(file));
  const titleOf = (slug: string) => pageTitle(ws.textOf(pagePath(slug)) ?? ws.branchText(pagePath(slug))) ?? slug;
  const newest = groupChanges(ws.changes, titleOf).find((candidate) => candidate.id === id);
  // What's being read stays still while someone else edits it, and only that can be approved
  // (the database compares the versions).
  const [read, setRead] = useState(newest);
  const isRead = !read || !newest || read.id !== newest.id || readsSame(read, newest);
  const group = isRead ? newest : read;
  if (isRead && newest && JSON.stringify(newest) !== JSON.stringify(read)) setRead(newest);
  // Rebuilt only when the card's changes do, so the pages aren't redrawn on every render.
  const changeKey = JSON.stringify(group?.changes.map((change) => [change.path, change.kind, change.updatedAt]) ?? []);
  const after = useMemo(
    () => withChanges(ws.branch, group?.changes ?? [], ws.urlOf),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ws.branch, ws.urlOf, changeKey],
  );

  const body = useFileFocus(file, group !== undefined);

  if (!group) {
    return (
      <div className="page">
        <p className="empty">
          This card isn't on the board anymore. It was published or discarded. <a href="#/changes">Back to the board</a>
        </p>
      </div>
    );
  }

  const kind = kindOf(group.id);
  const column = columnOf(group.changes);
  const sent = sendBackOf(group.changes);
  const slug = kind === 'game' ? group.id.slice(5) : null;
  const path = group.id.startsWith('file:') ? group.id.slice(5) : null;
  const settings = path !== null && isSettingsView(path);
  // Only the Owner and Admins can read the library.
  const cvChange = canReview(role) ? group.changes.find((change) => change.cv) : undefined;

  return (
    <Comparison>
      <header className="compare-bar">
        <a className="compare-back" href="#/changes" aria-label="Back to the board">
          ←
        </a>
        <Label kind={kind} title={group.label} />
        <strong className="compare-title">{group.label}</strong>
        <span className={`compare-state ${column}`}>{COLUMN_NAME[column]}</span>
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
        {(slug || settings || cvChange) && (
          <button type="button" className={`small ${code ? 'on' : ''}`} aria-pressed={code} onClick={() => setCode(!code)}>
            Code
          </button>
        )}
        <EditButton group={group} />
        <div className="compare-steps">
          <CardSteps group={group} roles={roles} busy={busy} step={step} />
        </div>
      </header>
      <RefusalBox error={error} />
      {!isRead && (
        <p className="notice-bar compare-newer" role="status">
          <span>{who(saverOf(newest!.changes.reduce((last, change) => (change.updatedAt > last.updatedAt ? change : last))))} changed this while you were reading it. What you see is the version from before.</span>
          <button type="button" className="small" onClick={() => step(group.id, async () => setRead(newest))}>
            Show the new version
          </button>
        </p>
      )}
      {sent && (
        <p className="board-note compare-note">
          <strong>{who(sent.by)} sent this back</strong>
          <span>{sent.note ? `: ${sent.note}` : '.'}</span>
        </p>
      )}

      {slug && <ClaudeAnswers subject={{ game: slug }} />}
      <div className="compare-body" ref={body}>
        <ChangeList />
        {code && (slug || settings) && (
          <CodeDrawer>
            {group.changes.map((change) => (
              <section key={change.path} data-file={change.path}>
                <h3>
                  <code>{change.path}</code>
                </h3>
                <DiffView change={change} />
              </section>
            ))}
          </CodeDrawer>
        )}
        {cvChange ? (
          <CvCard change={cvChange} code={code} labels={BOARD_SIDES} />
        ) : (
          <div className="compare-main">
            {slug ? (
              <GameCompare
                slug={slug}
                mode={mode}
                before={ws.branch}
                after={after}
                replaced={group.changes.filter((change) => change.kind !== 'text').map((change) => change.path)}
                labels={BOARD_SIDES}
                missing={["This game is new, so the site doesn't have it yet.", 'This change deletes the game.']}
              />
            ) : settings ? (
              <SettingsCompare paths={group.changes.map((change) => change.path)} before={ws.branch} after={after} labels={BOARD_SIDES} />
            ) : (
              <FilesCompare group={group} />
            )}
          </div>
        )}
      </div>
    </Comparison>
  );
}

/** One side, under a heading in the color its marks use. Side by side on a wide screen, stacked on a narrow one. */
export function Column({ which, label, children }: { which: 'gone' | 'new'; label: ReactNode; children: ReactNode }) {
  return (
    <section className={`compare-side ${which}`}>
      <h2>
        <span className="board-dot" />
        {label}
      </h2>
      {children}
    </section>
  );
}

/** The settings that can be drawn. The other ones (the CVs) show their diffs. */
export const isSettingsView = (path: string) => path === HERO_PATH || path === THEME_PATH || path === SITE_PATH || path === ORDER_PATH || path === BANNER_PATH || isTagPath(path);

export interface Drawn {
  blocks: ReturnType<typeof parseBody>;
  fields: Record<string, unknown>;
  theme: string;
  background: string | undefined;
  media: string[];
}

/** A game's page as one version has it, ready to draw: null where that version has no page. */
export function drawnFrom(source: Source, slug: string): Drawn | null {
  const text = source.textOf(pagePath(slug));
  if (text === undefined) return null;
  const file = splitMdx(text);
  const blocks = parseBody(splitBody(file.body).text);
  const themeJson = source.textOf(THEME_PATH);
  return {
    blocks,
    fields: readFields(file.frontmatter),
    theme: themeVariables(themeJson),
    background: themeVariableMap(themeJson)['--color-bg'],
    media: [coverPath(slug), ...mediaPaths(blocks).map((path) => `${GAMES_DIR}/${path}`)],
  };
}

interface GameCompareProps {
  slug: string;
  mode: PreviewMode;
  before: Source;
  after: Source;
  /** Pictures and clips replaced under the same name, which the page alone can't tell apart. */
  replaced: string[];
  labels: [string, string];
  /** What each side says when it has no page for the game. */
  missing: [string, string];
  /** Whether to mark what changed. The history's "Highlight changes" box turns it off. */
  highlight?: boolean;
}

/** A game's page drawn before and after, side by side, scrolling together. */
export function GameCompare({ slug, mode, before: beforeSource, after: afterSource, replaced, labels, missing, highlight = true }: GameCompareProps) {
  const ws = useWorkspace();
  const before = useMemo(() => drawnFrom(beforeSource, slug), [beforeSource, slug]);
  const after = useMemo(() => drawnFrom(afterSource, slug), [afterSource, slug]);
  // Each side names its tags as that version does, and still knows the ones only the other side has.
  const [beforeSchema, afterSchema] = useMemo(() => {
    const [first, second] = [readTags(beforeSource.textOf(TAGS_PATH)), readTags(afterSource.textOf(TAGS_PATH))];
    if (!ws.schema) return [null, null];
    return [withTags(ws.schema, { ...second, ...ws.tags, ...first }), withTags(ws.schema, { ...first, ...ws.tags, ...second })].map((schema) => (schema.tags.length ? schema : ws.schema));
  }, [beforeSource, afterSource, ws.schema, ws.tags]);
  const media = changedMedia(before?.media ?? [], after?.media ?? [], replaced);
  const outlined = highlight ? media : { before: [], after: [] };
  const goneCss = `${MARK_CSS}\n${outlineCss(outlined.before, GONE_COLOR)}`;
  const newCss = `${MARK_CSS}\n${outlineCss(outlined.after, NEW_COLOR)}`;
  const beforeShadow = useShadowCss(`${before?.theme ?? ''}\n${goneCss}`);
  const afterShadow = useShadowCss(`${after?.theme ?? ''}\n${newCss}`);
  const left = useRef<PreviewHandle>(null);
  const right = useRef<PreviewHandle>(null);
  const [drawn, setDrawn] = useState({ left: 0, right: 0 });
  /** What changed in the pages' text. Null until both are drawn. */
  const [edits, setEdits] = useState<ListedChange[] | null>(null);
  const unshown = before && after ? unshownChanges(before.fields, after.fields) : [];
  const unshownBox = useRef<HTMLElement>(null);
  /** While both pages go to a change, neither takes the other along. */
  const going = useRef<ReturnType<typeof setTimeout>>(undefined);
  const goTo = (show: () => void) => () => {
    clearTimeout(going.current);
    going.current = setTimeout(() => (going.current = undefined), 1200);
    show();
  };
  const pages = () => [left.current?.parts() ?? [], right.current?.parts() ?? []];
  useListed([
    ...(edits ?? []).map((edit) => ({ ...edit, go: goTo(edit.go) })),
    ...[...new Set([...media.before, ...media.after])].map((path) => ({
      group: 'Pictures and clips',
      label: path.startsWith(`${GAMES_DIR}/`) ? path.slice(GAMES_DIR.length + 1) : path,
      what: !media.before.includes(path) ? 'Added' : media.after.includes(path) ? 'Replaced' : 'Removed',
      go: goTo(() => showMedia(pages(), path)),
    })),
    ...listedSettings(unshown, unshownBox, 'Not shown on the page'),
  ]);

  // Once both sides are drawn, and again whenever either redraws or the width changes.
  useEffect(() => {
    if ((before && !left.current) || (after && !right.current) || (before && !drawn.left) || (after && !drawn.right)) return;
    let clear = () => {};
    const frame = requestAnimationFrame(() => {
      const result = markPages(left.current?.parts() ?? [], right.current?.parts() ?? [], { isColored: highlight });
      clear = result.clear;
      setEdits(result.changes);
    });
    return () => {
      cancelAnimationFrame(frame);
      clear();
    };
  }, [drawn, mode, before, after, highlight]);

  // The two pages scroll together, by how far down each is, since they differ in length.
  useEffect(() => {
    const boxes = [left.current?.scroller(), right.current?.scroller()];
    if (!boxes[0] || !boxes[1]) return;
    let leader: HTMLElement | null = null;
    const follow = (from: HTMLElement, to: HTMLElement) => () => {
      if (going.current || (leader && leader !== from)) return;
      leader = from;
      const ratio = from.scrollTop / Math.max(1, from.scrollHeight - from.clientHeight);
      to.scrollTop = ratio * (to.scrollHeight - to.clientHeight);
      requestAnimationFrame(() => (leader = null));
    };
    const [a, b] = boxes as HTMLElement[];
    const onA = follow(a, b);
    const onB = follow(b, a);
    a.addEventListener('scroll', onA);
    b.addEventListener('scroll', onB);
    return () => {
      a.removeEventListener('scroll', onA);
      b.removeEventListener('scroll', onB);
    };
  }, [before, after]);

  const side = (version: Drawn | null, source: Source, handle: typeof left, css: string, shadow: string, which: 'left' | 'right') =>
    version ? (
      <Preview
        ref={handle}
        blocks={version.blocks}
        sections={ws.schema?.workSections ?? []}
        highlight={typeof version.fields.highlight === 'string' && /^#[0-9a-f]{6}$/i.test(version.fields.highlight) ? version.fields.highlight : undefined}
        initialMode={mode}
        fixedMode
        source={source}
        extraCss={css}
        onDrawn={() => setDrawn((counts) => ({ ...counts, [which]: counts[which] + 1 }))}
        around={(width) => {
          const model = headerModel(version.fields, which === 'left' ? beforeSchema : afterSchema, version.background);
          return { above: <GameHeader model={model} slug={slug} phone={width === 'phone'} css={shadow} source={source} />, below: <GameFooter model={model} css={shadow} /> };
        }}
      />
    ) : (
      <p className="compare-empty">{missing[which === 'left' ? 0 : 1]}</p>
    );

  return (
    <>
      {edits?.length === 0 && media.before.length + media.after.length === 0 && unshown.length === 0 && <p className="compare-hint">Nothing changed that the page shows. Open Code to see the change itself.</p>}
      <div className="compare-columns">
        <Column which="gone" label={labels[0]}>
          {side(before, beforeSource, left, goneCss, beforeShadow, 'left')}
        </Column>
        <Column which="new" label={labels[1]}>
          {side(after, afterSource, right, newCss, afterShadow, 'right')}
        </Column>
      </div>
      {unshown.length > 0 && <Changes ref={unshownBox} title="Also changed, not shown on the page" items={unshown} />}
    </>
  );
}

/** Finds a row by its data-change, to show it from the list of changes. */
const showRow = (box: RefObject<HTMLElement | null>, key: string) => {
  const row = box.current?.querySelector(`[data-change=${JSON.stringify(key)}]`);
  showElement(row && getComputedStyle(row).display === 'contents' ? row.lastElementChild : row);
};

const asWords = (text: string): Segment[] => (text ? [{ text, changed: false }] : []);
/** Settings for the list of changes, which leads to their row in `box`. */
const listedSettings = (items: SettingChange[], box: RefObject<HTMLElement | null>, group?: string): ListedChange[] =>
  items.map(({ label, before, after, color }) => {
    const words = color ? { before: asWords(before), after: asWords(after) } : wordDiff(before, after);
    return { group, label, ...words, go: () => showRow(box, label) };
  });

/** Settings that changed, each before and after, words marked, colors as swatches. */
function Changes({ ref, title, items }: { ref: RefObject<HTMLElement | null>; title: string; items: SettingChange[] }) {
  return (
    <section ref={ref} className="compare-changes">
      <h3>{title}</h3>
      <dl>
        {items.map((item) => {
          const words = item.color ? null : wordDiff(item.before, item.after);
          const show = (text: string, segments: { text: string; changed: boolean }[] | undefined, side: 'gone' | 'new') =>
            item.color ? (
              <span className={`compare-value color ${side}`}>
                <span className="compare-swatch" style={{ background: text || 'transparent' }} />
                <code>{text || 'none'}</code>
              </span>
            ) : (
              <span className={`compare-value ${side}`}>{text ? segments!.map((segment, index) => (segment.changed ? <mark key={index}>{segment.text}</mark> : <span key={index}>{segment.text}</span>)) : <em>empty</em>}</span>
            );
          return (
            <div key={item.label} data-change={item.label}>
              <dt>{item.label}</dt>
              <dd className={item.color ? 'color' : 'text'}>
                {show(item.before, words?.before, 'gone')}
                {item.color && <span className="compare-arrow">→</span>}
                {show(item.after, words?.after, 'new')}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/** The mock's state for one version: its colors, its site info, its game order. */
function stateFrom(source: Source, order: string[]): MockState {
  return mockState({
    themeJson: source.textOf(THEME_PATH),
    siteJson: source.textOf(SITE_PATH),
    pages: Object.fromEntries(order.map((slug) => [slug, source.textOf(pagePath(slug))])),
    order,
    covers: {},
    can: { games: false, site: false },
  });
}

const listAt = (source: Source, path: string) => {
  try {
    return JSON.parse(source.textOf(path) ?? '[]') as string[];
  } catch {
    return [];
  }
};

interface SettingsCompareProps {
  paths: string[];
  before: Source;
  after: Source;
  labels: [string, string];
  highlight?: boolean;
}

/** The settings a version changed: the hero's games as covers, the tags as a list, the rest on the mock. */
export function SettingsCompare({ paths, ...sides }: SettingsCompareProps) {
  const mocked = paths.filter((path) => path !== HERO_PATH && !isTagPath(path));
  const tagPaths = paths.filter(isTagPath);
  return (
    <>
      {paths.includes(HERO_PATH) && <HeroCompare {...sides} />}
      {tagPaths.length > 0 && <TagsCompare paths={tagPaths} {...sides} />}
      {mocked.length > 0 && <MockCompare paths={mocked} {...sides} />}
    </>
  );
}

/** The games that play behind the header, before and after, with the ones that came or went outlined. */
function HeroCompare({ before, after, labels, highlight = true }: Omit<SettingsCompareProps, 'paths'>) {
  const changed = new Set(listDifference(before.textOf(HERO_PATH), after.textOf(HERO_PATH)));
  // Versions from before hero.json kept the list in the site's code, which isn't read here.
  const listed = before.textOf(HERO_PATH) !== undefined && after.textOf(HERO_PATH) !== undefined;
  const ws = useWorkspace();
  const box = useRef<HTMLDivElement>(null);
  const now = listAt(after, HERO_PATH);
  useListed(
    (listed ? [...changed] : []).map((slug) => ({
      group: 'Games behind the header',
      label: pageTitle(ws.textOf(pagePath(slug)) ?? ws.branchText(pagePath(slug))) ?? slug,
      what: now.includes(slug) ? 'Added' : 'Removed',
      go: () => showRow(box, slug),
    })),
  );
  const side = (source: Source) =>
    source.textOf(HERO_PATH) === undefined ? (
      <p className="compare-empty">This version lists its games in the site's code (heroClips in src/config/hero.ts), not in hero.json.</p>
    ) : (
      <ul className="compare-covers">
        {listAt(source, HERO_PATH).map((slug) => (
          <HeroCover key={slug} slug={slug} source={source} changed={highlight && listed && changed.has(slug)} />
        ))}
      </ul>
    );
  return (
    <>
      <p className="compare-hint">
        The games whose clips play behind the header. They play in random order, so only which games are listed matters.
        {listed && changed.size === 0 && ' Both sides list the same games.'}
      </p>
      <div ref={box} className="compare-columns covers">
        <Column which="gone" label={labels[0]}>
          {side(before)}
        </Column>
        <Column which="new" label={labels[1]}>
          {side(after)}
        </Column>
      </div>
    </>
  );
}

/** The tags added, changed and removed, each as it was and as it is. */
function TagsCompare({ before, after, labels, ...rest }: SettingsCompareProps) {
  const [first, second] = [readTags(before.textOf(TAGS_PATH)), readTags(after.textOf(TAGS_PATH))];
  if (first && second) return <TagChanges first={first} second={second} before={before} after={after} {...rest} />;
  return <p className="compare-hint">{first || second ? `"${labels[first ? 1 : 0]}" keeps its tags in the site's code (src/config/tags.ts), not in tags.json, so there's nothing to compare here.` : "Both sides keep their tags in the site's code (src/config/tags.ts)."}</p>;
}

function TagChanges({ paths, before, after, first, second }: Pick<SettingsCompareProps, 'paths' | 'before' | 'after'> & { first: Tags; second: Tags }) {
  const { schema } = useWorkspace();
  const box = useRef<HTMLDivElement>(null);
  // A logo uploaded again under the same name changes no tag's text.
  const redrawn = Object.keys(second).filter((id) => second[id].icon && paths.includes(logoPath(second[id].icon!)));
  const changes = tagChanges(first, second);
  const all: TagChange[] = [...changes, ...redrawn.filter((id) => !changes.some((change) => change.id === id)).map((id) => ({ id, before: first[id], after: second[id] }))];
  useListed(
    all.map(({ id, before: was, after: now }) => ({
      group: 'Tags',
      what: !was ? 'Added' : !now ? 'Removed' : 'Edited',
      // Its name, or the old and new one.
      ...(was && now && was.label !== now.label ? wordDiff(was.label, now.label) : { label: (now ?? was)!.label }),
      go: () => showRow(box, id),
    })),
  );
  const categoryOf = (tag: Tag) => schema?.categories.find((category) => category.id === tag.category)?.plural ?? tag.category;
  const side = (tag: Tag | undefined, other: Tag | undefined, source: Source, which: 'gone' | 'new') => {
    if (!tag) return <span className={`compare-value ${which}`}><em>{which === 'gone' ? 'not a tag yet' : 'deleted'}</em></span>;
    const mark = (text: string, changed: boolean) => (changed ? <mark>{text}</mark> : text);
    return (
      <span className={`compare-value ${which}`}>
        {tag.icon && <TagIcon icon={tag.icon} source={source} />} {mark(tag.label, tag.label !== other?.label)} in {mark(categoryOf(tag), tag.category !== other?.category)}
        {tag.soleLabel && <> · {mark(`Sole ${tag.soleLabel}`, tag.soleLabel !== other?.soleLabel)}</>}
        {tag.icon && <> · {mark(tag.icon, tag.icon !== other?.icon)}</>}
        {tag.note && <small> {mark(tag.note, tag.note !== other?.note)}</small>}
      </span>
    );
  };
  return (
    <div ref={box} className="compare-summary">
      <section className="compare-changes">
        <h3>{all.length === 0 ? 'No tag changed' : `${all.length} tag${all.length === 1 ? '' : 's'} changed`}</h3>
        <dl>
          {all.map((change) => (
            <div key={change.id} data-change={change.id}>
              <dt>{!change.before ? 'Added' : !change.after ? 'Deleted' : 'Edited'}</dt>
              <dd className="text">
                {side(change.before, change.after, before, 'gone')}
                {side(change.after, change.before, after, 'new')}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

function HeroCover({ slug, source, changed }: { slug: string; source: Source; changed: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    source.urlOf(coverPath(slug)).then((next) => current && setUrl(next));
    return () => {
      current = false;
    };
  }, [slug, source]);
  return (
    <li className={changed ? 'changed' : ''} data-change={slug}>
      {url && <img src={url} alt="" />}
      <span>{pageTitle(source.textOf(pagePath(slug))) ?? slug}</span>
    </li>
  );
}

/** Colors, site info, the header picture or the game order: what changed, then the mock both ways. */
function MockCompare({ paths, before, after, labels, highlight = true }: SettingsCompareProps) {
  const ws = useWorkspace();
  const [banner, setBanner] = useState<[string | null, string | null]>([null, null]);
  const orders = [listAt(before, ORDER_PATH), listAt(after, ORDER_PATH)];
  const [first, second] = [stateFrom(before, orders[0]), stateFrom(after, orders[1])];
  // The text and cards that differ, outlined on each copy by the site's bridge.
  const fields = [...new Set([...Object.keys(first.site), ...Object.keys(second.site)])].filter((field) => first.site[field] !== second.site[field]);
  const edited = [...new Set([...Object.keys(first.games), ...Object.keys(second.games)])].filter((slug) => JSON.stringify(first.games[slug]) !== JSON.stringify(second.games[slug]));
  const moves = orderChanges(orders[0], orders[1]);
  const states: MockState[] = highlight
    ? [
        { ...first, changed: { fields, games: [...edited, ...moves.removed, ...moves.moved], tone: 'gone' } },
        { ...second, changed: { fields, games: [...edited, ...moves.added, ...moves.moved], tone: 'new' } },
      ]
    : [first, second];
  const titleOf = (slug: string) => pageTitle(ws.textOf(pagePath(slug)) ?? ws.branchText(pagePath(slug))) ?? slug;

  const hasBanner = paths.includes(BANNER_PATH);
  useEffect(() => {
    if (hasBanner) Promise.all([before.urlOf(BANNER_PATH), after.urlOf(BANNER_PATH)]).then(setBanner);
  }, [hasBanner, before, after]);

  const items: SettingChange[] = [];
  if (paths.includes(THEME_PATH) || paths.includes(SITE_PATH)) items.push(...settingsChanges([before.textOf(THEME_PATH), after.textOf(THEME_PATH)], [before.textOf(SITE_PATH), after.textOf(SITE_PATH)]));
  if (paths.includes(ORDER_PATH)) {
    items.push(
      ...moves.added.map((slug) => ({ label: titleOf(slug), before: '', after: 'Added' })),
      ...moves.removed.map((slug) => ({ label: titleOf(slug), before: 'Listed', after: '' })),
      ...moves.moved.map((slug) => ({ label: titleOf(slug), before: `Place ${orders[0].indexOf(slug) + 1}`, after: `Place ${orders[1].indexOf(slug) + 1}` })),
    );
  }
  const box = useRef<HTMLElement>(null);
  useListed(listedSettings(items, box, 'Settings'));

  return (
    <>
      <div className="compare-summary">
        {items.length > 0 && <Changes ref={box} title="What changed" items={items} />}
        {hasBanner && <MediaPair path={BANNER_PATH} before={{ url: banner[0], label: labels[0] }} after={{ url: banner[1], label: labels[1] }} />}
      </div>
      {hasBanner && <p className="compare-hint">The mock shows the site's own header picture on both sides. The pictures above are the ones to compare.</p>}
      <div className="compare-columns">
        <Column which="gone" label={labels[0]}>
          <MockFrame state={states[0]} title={labels[0]} />
        </Column>
        <Column which="new" label={labels[1]}>
          <MockFrame state={states[1]} title={labels[1]} />
        </Column>
      </div>
    </>
  );
}

/** The page width the mock is laid out at, then scaled to its column, so both copies show the desktop layout. */
const MOCK_WIDTH = 1280;

/** A copy of the mock with a given state and no editing controls. */
function MockFrame({ state, title }: { state: MockState; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const latest = useRef(state);
  latest.current = state;
  const post = () => frame.current?.contentWindow?.postMessage({ type: 'panel:state', state: latest.current }, SITE_ORIGIN);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin === SITE_ORIGIN && event.source === frame.current?.contentWindow && (event.data as { type?: string }).type === 'site:hello') post();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const key = JSON.stringify(state);
  useEffect(() => {
    post();
  }, [key]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const scale = size.width ? size.width / MOCK_WIDTH : 1;
  return (
    <div ref={box} className="compare-mock">
      <iframe
        ref={frame}
        title={title}
        // panel-still keeps the header on its still picture, so the copies don't show two random clips.
        src={`${SITE_ORIGIN}/?panel-still`}
        sandbox="allow-scripts allow-same-origin"
        style={{ width: MOCK_WIDTH, height: size.height / scale, transform: `scale(${scale})` }}
      />
    </div>
  );
}

/** CVs, code and anything else: their diffs, which say it best. */
function FilesCompare({ group }: { group: Group }) {
  return (
    <div className="compare-files">
      {group.changes.map((change) => (
        <section key={change.path} data-file={change.path}>
          <h3>
            <code>{change.path}</code>
          </h3>
          <DiffView change={change} />
        </section>
      ))}
    </div>
  );
}

