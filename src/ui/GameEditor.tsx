/**
 * One game: its details, its write-up as one text box, and a live preview. Every edit is
 * saved to the shared list of changes a moment after typing stops, so nothing is lost by
 * closing the tab, and nothing reaches the site until someone commits.
 *
 * The text and the preview follow each other. A click in the text scrolls the preview to
 * that part and blinks it. A click in the preview puts the cursor where it landed. A click
 * on a picture's tag or on the picture opens its settings in a popover next to the
 * picture, floating over everything, so nothing moves while it's open.
 *
 * On a phone the text and the preview are tabs. The text never opens anything by itself
 * there, and pictures and sections are changed by tapping them in the preview.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_CLIP_BYTES, SITE_ORIGIN } from '../config.ts';
import { attachParagraph, contextAt, paragraphAfter, rewriteTag, sourceOffset } from '../content/body.ts';
import { headerModel } from '../content/gameHeader.ts';
import { toWebp } from '../content/images.ts';
import { hasOtherMarkup, joinBody, joinMdx, parseBody, readFields, setField, splitBody, splitMdx, titleLines } from '../content/mdx.ts';
import { coverPath, gameOf, hoverClipPath, pagePath, THEME_PATH } from '../content/paths.ts';
import { themeVariableMap, themeVariables } from '../content/preview.ts';
import { columnOf, sendBackOf } from '../content/review.ts';
import type { Schema } from '../content/schema.ts';
import { useAuth } from '../auth.tsx';
import { useWorkspace } from '../workspace.tsx';
import { BodyEditor } from './BodyEditor.tsx';
import { CatchUpNotice } from './CatchUpNotice.tsx';
import { GameFooter, GameHeader, useShadowCss } from './GameHeader.tsx';
import { HighlightField, validHighlight } from './HighlightField.tsx';
import { useConfirm } from './Confirm.tsx';
import type { CodeEditorHandle } from './CodeEditor.tsx';
import { attrOf, MediaFields, setAttr } from './MediaFields.tsx';
import { navTabs } from './navTabs.ts';
import { Popover } from './Popover.tsx';
import { Preview, type PreviewHandle } from './Preview.tsx';
import { Title } from './Title.tsx';
import { HistoryButton, useHistory } from './History.tsx';
import { AccountMenu } from './TopBar.tsx';
import { useNarrow } from './useNarrow.ts';

// TipTap is most of the panel's size, so it loads only when someone opens Visual.
const VisualEditor = lazy(() => import('./VisualEditor.tsx').then((module) => ({ default: module.VisualEditor })));

/**
 * How the write-up is being edited. Visual is the page itself, like a Google Doc. Code is
 * the file, with the preview beside it, or on a phone, on a tab of its own.
 */
type View = 'visual' | 'write' | 'preview';
const VIEW_KEY = 'portfolio-writeup-mode';
const VIEW_LABELS: Record<View, string> = { visual: 'Visual', write: 'Code', preview: 'Preview' };

/** Text fields that keep paragraphs as <br><br> in the file, shown as blank lines here. */
const toLines = (value: unknown) => (typeof value === 'string' ? value.replace(/<br\s*\/?>\s*<br\s*\/?>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n') : '');
const fromLines = (value: string) => value.trim().replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
const str = (value: unknown) => (value === undefined || value === null ? '' : String(value));
/** The title as plain text (titleLines), its lines joined by spaces, for dialogs and menus. */
const plainTitleOf = (frontmatter: string, slug: string) => titleLines(str(readFields(frontmatter).title) || slug).join(' ');
const MARKUP_WARNING = "Only line breaks work here. Any other HTML (a tag in < >) stops the site's build, so the page can't be committed until it's gone.";
const KIND_LABEL = { text: 'Edited', file: 'Uploaded', delete: 'Deleted' } as const;

export function GameEditor({ slug }: { slug: string }) {
  const { textOf, branchText, saveText, schema, changes, changeOf, checkWriteUp, revertGame, content } = useWorkspace();
  const { role, session, signOut } = useAuth();
  const path = pagePath(slug);
  const original = textOf(path);

  const [frontmatter, setFrontmatter] = useState('');
  const [lead, setLead] = useState('');
  const [body, setBody] = useState('');
  const [loadedSlug, setLoadedSlug] = useState<string | null>(null);
  const [saving, setSaving] = useState<'saved' | 'saving' | 'error'>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const dirty = useRef(false);

  const editor = useRef<CodeEditorHandle>(null);
  const preview = useRef<PreviewHandle>(null);
  const narrow = useNarrow();
  // The last choice on this device, Visual until there is one.
  const [view, setViewState] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'code' ? 'write' : 'visual'));
  const setView = (next: View) => {
    if (next !== 'preview') localStorage.setItem(VIEW_KEY, next === 'visual' ? 'visual' : 'code');
    setViewState(next);
  };
  const visual = view === 'visual';
  /** The tag being edited in the popover, by its 1-based line. */
  const [popover, setPopover] = useState<{ kind: 'media' | 'work'; line: number } | null>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  // The site's stylesheet for the page around the write-up, with the colors as saved now.
  const shadowCss = useShadowCss(themeVariables(textOf(THEME_PATH)));

  // Opens the page once per game. Later reloads don't overwrite what's being typed.
  useEffect(() => {
    if (original === undefined || loadedSlug === slug) return;
    const file = splitMdx(original);
    const split = splitBody(file.body);
    setFrontmatter(file.frontmatter);
    setLead(split.lead);
    setBody(split.text);
    setLoadedSlug(slug);
    dirty.current = false;
  }, [original, slug, loadedSlug]);

  const text = useMemo(() => joinMdx({ frontmatter, body: joinBody(lead, body) }), [frontmatter, lead, body]);
  const blocks = useMemo(() => parseBody(body), [body]);
  const sections = useMemo(() => schema?.workSections ?? [], [schema]);
  const problems = useMemo(() => checkWriteUp(body), [body, checkWriteUp]);

  // Saves when the text changes, and only then. saveText itself changes with every saved
  // change in the workspace, so it's read from a ref rather than listed below, or a revert
  // discarding this game's changes would schedule the edited text to be saved again.
  const save = useRef(saveText);
  save.current = saveText;
  useEffect(() => {
    if (!dirty.current || loadedSlug !== slug) return;
    setSaving('saving');
    let latest = true;
    const timer = setTimeout(() => {
      if (!dirty.current) return; // reverted while it waited
      save.current(path, text).then(
        () => {
          if (!latest) return;
          setSaving('saved');
          setSaveError(null);
        },
        (failure: Error) => {
          if (!latest) return;
          setSaving('error');
          setSaveError(failure.message);
        },
      );
    }, 700);
    // A newer edit takes over, and says "saving" again in the same render. A revert or
    // another game leaves nothing waiting, so nothing is being saved.
    return () => {
      latest = false;
      clearTimeout(timer);
      setSaving('saved');
    };
  }, [text, path, loadedSlug, slug]);

  // Saving is quiet: the label only says so when a save takes long enough to notice.
  // Leaving the page before a waiting edit is saved asks first, so quiet never means lost.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (saving !== 'saving') return;
    const timer = setTimeout(() => setSlow(true), 2000);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      clearTimeout(timer);
      setSlow(false);
      window.removeEventListener('beforeunload', warn);
    };
  }, [saving]);

  /** Puts the popover next to its picture or section heading, wherever the preview has it now. */
  const placePopover = useCallback(() => {
    setAnchor(popover ? (preview.current?.rectOf(popover.line) ?? null) : null);
  }, [popover]);
  useEffect(placePopover, [placePopover]);
  const closePopover = useCallback(() => setPopover(null), []);

  /** A click in the text: a tag's line opens its popover, any other line shows its part of the preview. */
  const onPointer = useCallback(
    (line: number) => {
      if (narrow || !editor.current) return;
      const context = contextAt(editor.current.text(), line - 1);
      if (context.media?.index === line - 1) setPopover({ kind: 'media', line });
      else if (context.work?.index === line - 1) setPopover({ kind: 'work', line });
      else setPopover(null);
      preview.current?.reveal(line, !(context.media?.index === line - 1 || context.work?.index === line - 1));
    },
    [narrow],
  );

  /** A click on a picture or a section heading in the preview: its popover, and its tag in the text. */
  const pickTag = (kind: 'media' | 'work', line: number) => {
    setPopover({ kind, line });
    if (!narrow && editor.current) editor.current.goTo(editor.current.lineStart(line));
  };

  const onPickText = (line: number, before: string) => {
    setPopover(null);
    if (narrow || !editor.current) return;
    editor.current.goTo(sourceOffset(editor.current.text(), line, before));
  };

  const [menuOpen, setMenuOpen] = useState(false);
  const history = useHistory();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const gameChanges = changes.filter((item) => gameOf(item.path) === slug);

  /** Throws away every saved change to this game, once confirmed, and opens the page again as the branch has it. */
  const revertAll = async () => {
    setMenuOpen(false);
    const plainTitle = plainTitleOf(frontmatter, slug);
    const isNew = branchText(path) === undefined;
    const yes = await confirm({
      title: 'Revert all changes?',
      action: 'Revert all',
      body: (
        <>
          <p>
            This throws away {gameChanges.length === 1 ? 'the saved change' : `all ${gameChanges.length} saved changes`} to {plainTitle}:
          </p>
          <ul>
            {gameChanges.map((item) => (
              <li key={item.path}>
                {KIND_LABEL[item.kind]} <code>{item.path.replace(/^src\/content\/games\//, '')}</code>
              </li>
            ))}
          </ul>
          <p>{isNew ? "This game was never committed, so it goes away completely and leaves the game list." : 'The game goes back to how the draft branch has it.'} This can't be undone.</p>
        </>
      ),
    });
    if (!yes) return;
    // Nothing typed before this point is saved any more, so the revert can't be undone by
    // an edit still waiting to save.
    dirty.current = false;
    await revertGame(slug);
    if (isNew) window.location.hash = '/games';
    else {
      dirty.current = false;
      setLoadedSlug(null);
    }
  };

  if (original === undefined) return <p className="empty">There's no game called {slug}.</p>;
  if (loadedSlug !== slug) return <p className="empty">Opening…</p>;

  const fields = readFields(frontmatter);
  const setFieldValue = (key: string, value: unknown) => {
    dirty.current = true;
    setFrontmatter((current) => setField(current, key, value));
  };
  const setBodyValue = (next: string) => {
    dirty.current = true;
    setBody(next);
  };
  const change = changeOf(path);
  const plainTitle = plainTitleOf(frontmatter, slug);

  // The popover's tag as the text has it now. When typing has moved it off its line, the
  // popover has nothing to edit and closes.
  const found = popover ? contextAt(body, popover.line - 1)[popover.kind] : undefined;
  const tag = found && popover && found.index === popover.line - 1 ? found : undefined;
  /** Changes go through the editor, so Ctrl+Z takes them back like typing. */
  const edit = (next: string) => editor.current?.setText(next);

  // Where this game stands on the review board (ChangesPage.tsx), once its save is done.
  const sentBack = sendBackOf(gameChanges);
  const boardLabel = !gameChanges.length
    ? change ? 'Saved' : 'No changes'
    : { editing: sentBack ? `Sent back${sentBack.note ? `: ${sentBack.note}` : ''}` : 'Saved', review: 'In review', approved: 'Approved' }[columnOf(gameChanges)];
  const saveLabel = saving === 'error' ? `Not saved: ${saveError}` : slow ? 'Still saving…' : boardLabel;
  const revertButton = (
    <button type="button" className="danger" disabled={!gameChanges.length || saving === 'saving'} onClick={revertAll} title="Throws away every saved change to this game">
      Revert all changes
    </button>
  );
  // The rest of the game's page around the write-up, from the fields as they are now.
  const pageModel = headerModel(fields, schema, themeVariableMap(textOf(THEME_PATH))['--color-bg']);
  const details = <Details slug={slug} fields={fields} set={setFieldValue} schema={schema} />;

  return (
    <>
    {!narrow && (
      // The editor's own bar, in place of the panel's (App.tsx), the way Decap CMS swaps its
      // site-wide bar for an editing one: back, what's being edited and its save state, then
      // this game's actions, the live page and the account.
      <header className="topbar editor-topbar">
        <button type="button" className="back-button" aria-label="Back" title="Back" onClick={() => (window.history.length > 1 ? window.history.back() : (window.location.hash = '/games'))}>
          ←
        </button>
        <div className="editing">
          <small>Editing</small>
          <strong>
            <Title title={str(fields.title) || slug} />
          </strong>
        </div>
        <span className={`save-state ${saving}`} title={saveError ?? undefined}>
          {saveLabel}
        </span>
        <span className="bar-end">
          {revertButton}
          {branchText(path) !== undefined && (
            <a className="bar-link" href={`${SITE_ORIGIN}/games/${slug}/`} target="_blank" rel="noreferrer">
              View live ↗
            </a>
          )}
          <HistoryButton slug={slug} />
          <AccountMenu />
        </span>
      </header>
    )}
    {!narrow && <CatchUpNotice />}
    <div className={narrow ? `editor narrow show-${view}` : visual ? 'editor visual' : 'editor'}>
      {confirmDialog}
      {narrow ? (
        // On a phone the panel's own bar is hidden while editing (App.tsx), and this bar
        // takes its place: the menu, then the two tabs, always in reach.
        <div className="editor-bar">
          <button type="button" className="menu-button" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            ⋯
          </button>
          <div className="editor-tabs" role="tablist">
            {(['visual', 'write', 'preview'] as const).map((option) => (
              <button key={option} type="button" role="tab" aria-selected={view === option} className={view === option ? 'on' : ''} onClick={() => setView(option)}>
                {VIEW_LABELS[option]}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {narrow && <CatchUpNotice />}

      <div className="editor-main">
        {!narrow && (
          <>
            <details className="panel" open={!fields.title}>
              <summary>Details</summary>
              {details}
            </details>
            <div className="writeup-heading">
              <h2>Write-up</h2>
              <div className="mode-switch" role="tablist" aria-label="How to edit the write-up">
                {(['visual', 'write'] as const).map((option) => (
                  <button key={option} type="button" role="tab" aria-selected={visual === (option === 'visual')} className={visual === (option === 'visual') ? 'on' : ''} onClick={() => setView(option)}>
                    {VIEW_LABELS[option]}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {visual ? (
          <>
            {problems.length > 0 && (
              <p className="hint">
                The write-up has {problems.length === 1 ? 'a problem' : `${problems.length} problems`} to fix.{' '}
                <button type="button" onClick={() => setView('write')}>
                  See {problems.length === 1 ? 'it' : 'them'} in Code
                </button>
              </p>
            )}
            <Suspense fallback={<p className="hint">Loading the visual editor…</p>}>
              <VisualEditor
                value={body}
                onChange={setBodyValue}
                slug={slug}
                narrow={narrow}
                sections={sections}
                css={`${shadowCss}${validHighlight(fields.highlight) ? `\n.long-form { --color-highlight: ${validHighlight(fields.highlight)}; }` : ''}`}
                above={<GameHeader model={pageModel} slug={slug} phone={narrow} css={shadowCss} />}
                below={<GameFooter model={pageModel} css={shadowCss} />}
                onOpenCode={() => setView('write')}
              />
            </Suspense>
          </>
        ) : (
          <BodyEditor slug={slug} value={body} onChange={setBodyValue} sections={sections} problems={problems} editor={editor} onPointer={onPointer} narrow={narrow} />
        )}
      </div>
      {!visual && (
      <aside className="editor-preview">
        {problems.some((problem) => problem.severity === 'error') && <p className="preview-warning">The write-up has tag problems (listed under it), so parts of this preview may be off.</p>}
        <Preview
          ref={preview}
          blocks={blocks}
          sections={sections}
          highlight={validHighlight(fields.highlight)}
          initialMode={narrow ? 'phone' : 'desktop'}
          onPickText={onPickText}
          onPickMedia={(line) => pickTag('media', line)}
          onPickSection={(line) => pickTag('work', line)}
          onViewChange={placePopover}
          around={(mode) => ({ above: <GameHeader model={pageModel} slug={slug} phone={mode === 'phone'} css={shadowCss} />, below: <GameFooter model={pageModel} css={shadowCss} /> })}
        />
      </aside>
      )}

      {popover && tag && (
        <Popover title={popover.kind === 'media' ? `Picture on line ${popover.line}` : `Section on line ${popover.line}`} anchor={anchor} sheet={narrow} onClose={closePopover}>
          {popover.kind === 'media' ? (
            <>
              <MediaFields slug={slug} attrs={tag.attrs} onChange={(attrs) => edit(rewriteTag(body, tag, 'Media', attrs))} />
              {tag.selfClosing && attrOf(tag.attrs, 'side') !== 'center' && (
                <p className="hint">
                  Nothing sits beside this picture yet.{' '}
                  <button type="button" disabled={!paragraphAfter(body, tag)} onClick={() => edit(attachParagraph(body, tag))}>
                    Put the next paragraph beside it
                  </button>
                </p>
              )}
            </>
          ) : (
            <label className="field">
              <span>Which section</span>
              <select value={attrOf(tag.attrs, 'section') ?? ''} onChange={(event) => edit(rewriteTag(body, tag, 'Work', setAttr(tag.attrs, 'section', event.target.value)))}>
                {sections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Popover>
      )}

      {narrow && menuOpen && (
        <Popover title={plainTitle} anchor={null} sheet onClose={() => setMenuOpen(false)}>
          <p className={`save-state ${saving}`}>{saveLabel}</p>
          <div className="menu-list">
            <button type="button" onClick={() => (setMenuOpen(false), setDetailsOpen(true))}>
              Game details
            </button>
            <button type="button" onClick={() => (setMenuOpen(false), history.show(slug))}>
              History
            </button>
            {revertButton}
          </div>
          <nav className="menu-list">
            {navTabs(role, changes.length).map((item) => (
              <a key={item.path} href={`#${item.path}`}>
                {item.label}
              </a>
            ))}
          </nav>
          <p className="hint">
            {session?.user.email} · {role} · on {content?.branch}
          </p>
          <button type="button" onClick={signOut}>
            Sign out
          </button>
        </Popover>
      )}
      {narrow && detailsOpen && (
        <Popover title="Game details" anchor={null} sheet onClose={() => setDetailsOpen(false)}>
          {details}
        </Popover>
      )}
    </div>
    </>
  );
}

function Details({ slug, fields, set, schema }: { slug: string; fields: Record<string, unknown>; set: (key: string, value: unknown) => void; schema: Schema | null }) {
  const summaryLimit = schema?.limits.summary ?? 170;
  const summary = str(fields.summary);
  return (
    <div className="details">
      <Text label="Title" value={toLines(fields.title)} onChange={(value) => set('title', fromLines(value))} help="A line break splits the title from a subtitle." warning={hasOtherMarkup(fields.title) ? MARKUP_WARNING : undefined} />
      <Text label="What I did" value={str(fields.roles)} onChange={(value) => set('roles', value)} help='The part before "for <title>" in the banner, like "Sole Developer".' />
      <Text label="Card line" value={str(fields.blurb)} onChange={(value) => set('blurb', value)} multiline help="One or two lines on the portfolio card." />
      <Text
        label={`Search result line (${summary.length}/${summaryLimit})`}
        value={summary}
        onChange={(value) => set('summary', value)}
        multiline
        help="What Google and link previews show. Lead with what you did."
        warning={summary.length > summaryLimit ? `Over ${summaryLimit} characters: the site won't build until it's shorter.` : undefined}
      />
      <Text label="Description" value={toLines(fields.description)} onChange={(value) => set('description', fromLines(value))} multiline help="Shown above the write-up. Leave an empty line between paragraphs." warning={hasOtherMarkup(fields.description) ? MARKUP_WARNING : undefined} />
      <div className="row">
        <Text label="Start" value={str(fields.startDate)} onChange={(value) => set('startDate', /^\d{4}$/.test(value) ? Number(value) : value)} help="A year, or a date" />
        <Text label="End" value={str(fields.endDate)} onChange={(value) => set('endDate', /^\d{4}$/.test(value) ? Number(value) : value)} help="Optional" />
        <Text label="Team" value={str(fields.team)} onChange={(value) => set('team', value)} help='Like "4" or "Solo"' />
      </div>
      <Tags fields={fields} set={set} schema={schema} />
      <Cover slug={slug} />
      <HighlightField value={str(fields.highlight)} onChange={(value) => set('highlight', value)} />
      <Text label="Cover description" value={str(fields.alt)} onChange={(value) => set('alt', value)} help='Optional. Left empty, it reads "<title> key art".' />
      <Text label="Trailer" value={str(fields.video)} onChange={(value) => set('video', value)} help="YouTube embed link (youtube.com/embed/...)." />
      <Text label="Playable build" value={str(fields.game)} onChange={(value) => set('game', value)} multiline help="Paste itch.io's whole <iframe> embed snippet." />
      <Text label="Note under the build" value={toLines(fields.gameDescription)} onChange={(value) => set('gameDescription', fromLines(value))} multiline warning={hasOtherMarkup(fields.gameDescription) ? MARKUP_WARNING : undefined} />
      {(schema?.stores ?? [{ field: 'urlSteam', label: 'Steam' }, { field: 'urlItchIo', label: 'itch.io' }, { field: 'urlGooglePlay', label: 'Google Play' }]).map((store) => (
        <Text key={store.field} label={`${store.label} link`} value={str(fields[store.field])} onChange={(value) => set(store.field, value)} multiline help="The store's URL, or its whole embed snippet for a widget." />
      ))}
      <Text label="Private note" value={str(fields.private)} onChange={(value) => set('private', value)} help="Shown in place of a store link for private or NDA projects." />
      <Text label="Made by" value={str(fields.madeBy)} onChange={(value) => set('madeBy', value)} help="The studio that owns the game, when that isn't the client." />
      <HoverClip slug={slug} />
    </div>
  );
}

function Text({ label, value, onChange, help, multiline, warning }: { label: string; value: string; onChange: (value: string) => void; help?: string; multiline?: boolean; warning?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {multiline ? <textarea rows={3} value={value} onChange={(event) => onChange(event.target.value)} /> : <input value={value} onChange={(event) => onChange(event.target.value)} />}
      {help && <small>{help}</small>}
      {warning && <small className="warning">{warning}</small>}
    </label>
  );
}

function Tags({ fields, set, schema }: { fields: Record<string, unknown>; set: (key: string, value: unknown) => void; schema: Schema | null }) {
  const [filter, setFilter] = useState('');
  const chosen = Array.isArray(fields.tags) ? (fields.tags as string[]) : [];
  const sole = Array.isArray(fields.sole) ? (fields.sole as string[]) : [];
  if (!schema) return <p className="hint">Tags load from the site. Start the portfolio dev server to edit them.</p>;
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((tag) => tag !== id) : [...chosen, id];
    set('tags', next);
    if (!next.includes(id) && sole.includes(id)) set('sole', sole.filter((tag) => tag !== id));
  };
  const roles = schema.tags.filter((tag) => tag.category === 'role' && chosen.includes(tag.id));
  const unknown = chosen.filter((id) => !schema.tags.some((tag) => tag.id === id));
  return (
    <div className="tags">
      <div className="field">
        <span>Tags</span>
        <input placeholder="Filter tags" value={filter} onChange={(event) => setFilter(event.target.value)} />
      </div>
      {unknown.length > 0 && <p className="warning">Not tags on the site: {unknown.join(', ')}. The site won't build until they're removed or added to its tags.</p>}
      {schema.categories.map((category) => {
        const tags = schema.tags.filter((tag) => tag.category === category.id && (chosen.includes(tag.id) || tag.label.toLowerCase().includes(filter.toLowerCase())));
        if (!tags.length) return null;
        return (
          <div key={category.id} className="tag-group">
            <span>{category.plural}</span>
            <div className="chips">
              {tags.map((tag) => (
                <button type="button" key={tag.id} className={chosen.includes(tag.id) ? 'chip on' : 'chip'} onClick={() => toggle(tag.id)}>
                  {tag.label}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {roles.length > 0 && (
        <div className="tag-group">
          <span>Held alone (reads "Sole …")</span>
          <div className="chips">
            {roles.map((tag) => (
              <button type="button" key={tag.id} className={sole.includes(tag.id) ? 'chip on' : 'chip'} onClick={() => set('sole', sole.includes(tag.id) ? sole.filter((id) => id !== tag.id) : [...sole, tag.id])}>
                {tag.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Cover({ slug }: { slug: string }) {
  const { urlOf, upload, changes } = useWorkspace();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    urlOf(coverPath(slug)).then(setUrl);
  }, [slug, urlOf, changes]);
  return (
    <div className="field">
      <span>Cover</span>
      <div className="cover">
        {url ? <img src={url} alt="" /> : <div className="missing">No cover yet</div>}
        <label className="upload">
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setBusy(true);
              setError(null);
              try {
                await upload(coverPath(slug), await toWebp(file), 'image/webp');
              } catch (failure) {
                setError((failure as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
          <span>{busy ? 'Uploading…' : 'Replace cover…'}</span>
        </label>
      </div>
      {error && <small className="warning">{error}</small>}
    </div>
  );
}

function HoverClip({ slug }: { slug: string }) {
  const { exists, upload, remove } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const has = exists(hoverClipPath(slug));
  return (
    <div className="field">
      <span>Card hover clip</span>
      <small>A short MP4 that plays when someone points at the card. {has ? 'This game has one.' : 'This game has none.'}</small>
      <div className="row">
        <label className="upload">
          <input
            type="file"
            accept="video/mp4"
            disabled={busy}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setError(null);
              if (file.size > MAX_CLIP_BYTES) return setError(`That clip is ${(file.size / 1048576).toFixed(1)} MB. Convert it with npm run preview:make first.`);
              setBusy(true);
              try {
                await upload(hoverClipPath(slug), file, 'video/mp4');
              } catch (failure) {
                setError((failure as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
          <span>{busy ? 'Uploading…' : has ? 'Replace clip…' : 'Add clip…'}</span>
        </label>
        {has && (
          <button type="button" className="danger" onClick={() => remove([hoverClipPath(slug)])}>
            Remove clip
          </button>
        )}
      </div>
      {error && <small className="warning">{error}</small>}
    </div>
  );
}
