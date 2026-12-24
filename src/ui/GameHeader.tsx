/**
 * The parts of a game's page around its write-up, drawn by the panel from the game's
 * fields (gameHeader.ts): the title, the Game / Video / Cover tabs with the real players,
 * the facts and the description above, and the store widgets and links below.
 *
 * They're drawn here rather than in the write-up's frame because that frame runs no
 * scripts (it shows text anyone with access can type), and a YouTube or itch.io player
 * is all scripts. Here, each player is a frame of its own on its own site, walled off
 * from the panel like any other site. Nothing in here is free-form HTML: text goes in as
 * text, and players only from the hosts gameHeader.ts allows.
 *
 * In Visual the same parts are where they're edited: the title and the description are
 * typed in place, and the rest opens its settings when clicked (HeaderEdit).
 *
 * Each part sits in a Shadow DOM root with the site's own stylesheet, so the site's
 * styles reach it and nothing else in the panel.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { firstTab, type Fact, type HeaderModel, type Tab } from '../content/gameHeader.ts';
import { coverPath } from '../content/paths.ts';
import { useWorkspace, type Source } from '../workspace.tsx';
import { useKeptCaret } from './useKeptCaret.ts';

const FONTS = 'https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Montserrat:wght@700&display=swap';

/**
 * What the site's stylesheet doesn't cover here: the fonts' names (the site's are served
 * under hashed ones), the box the page sits in, and the gamepad on the title's rule.
 *
 * The box is the site's <article> in src/pages/games/[slug].astro: 900px less its 2px
 * border, 20px of padding, and centered text. The gamepad is drawn there with an icon
 * component. The same picture is in the stylesheet as --gamepadMarker, sized here as
 * headings.css sizes the icon.
 */
const BASE = `
:host { display: block; --font-heading: Montserrat; --font-body: Lato; }
.page { max-width: 896px; margin: 0 auto; padding: 20px 20px 0; text-align: center; }
.page.after { padding: 0 20px 20px; }
.star-rule .mark { position: absolute; top: 50%; left: 50%; width: 37.5px; height: 30px; transform: translate(-50%, -50%); background: var(--color-rule); mask: var(--gamepadMarker) center / contain no-repeat; }
`;

/** The parts of the page whose settings open when they're clicked in Visual. */
export type HeaderPart = 'facts' | 'cover' | 'video' | 'game' | 'links';
/** `fact` is the one fact that was clicked (its id in gameHeader.ts), or nothing for all of them. */
type Pick = (part: HeaderPart, element: HTMLElement, fact?: string) => void;

/** A text typed in place: its lines, and why the site would refuse it, if it would. */
interface TypedLines {
  value: string;
  onChange: (value: string) => void;
  warning?: string;
}

/** What makes the page's top editable. Without it, it's only shown. */
export interface HeaderEdit {
  title: TypedLines;
  description: TypedLines;
  /** Whether the browser checks their spelling. */
  spelling: boolean;
  onPick: Pick;
}

/**
 * What shows that a part can be edited. The marks are the write-up's own (EDITING_CSS in
 * VisualEditor.tsx). A typed text is a textarea over an unseen copy of itself, which gives
 * it the height of its text.
 */
const EDIT_CSS = `
.typed { display: grid; }
.typed::after { content: attr(data-text) " "; visibility: hidden; }
.typed::after, .typed textarea { grid-area: 1 / 1; min-width: 0; margin: 0; padding: 0; border: 0; font: inherit; letter-spacing: inherit; text-transform: inherit; text-align: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
.typed textarea { width: 100%; resize: none; overflow: hidden; background: none; color: inherit; outline: none; }
.typed textarea::placeholder { color: var(--color-muted); opacity: 1; }
.section-heading .typed { border-radius: 4px; }
.section-heading .typed:hover { outline: 2px dashed rgb(120 169 255 / 0.6); outline-offset: 4px; }
.section-heading .typed:focus-within { outline: 2px solid rgb(120 169 255 / 0.6); outline-offset: 4px; }
.description-box { position: relative; margin: 1.6em 0 1em; padding: 1.1em 1em 0.9em; border: 1px solid color-mix(in srgb, var(--color-txt) 22%, transparent); border-radius: 8px; text-align: left; }
.description-box:hover { border-color: color-mix(in srgb, var(--color-txt) 40%, transparent); }
.description-box:focus-within { border-color: rgb(120 169 255 / 0.8); }
.description-box .description { margin: 0; }
.description-box .box-label { position: absolute; top: 0; left: 0.8em; transform: translateY(-50%); padding: 0 0.5em; background: var(--color-bg); color: var(--color-muted); font-size: 0.75rem; line-height: 1.4; }
.edit-warning { margin: 0.5em 0 0; color: #f1c21b; font-size: 0.85rem; }
.edit-part { cursor: pointer; border-radius: 4px; }
.edit-part:hover { outline: 2px dashed rgb(120 169 255 / 0.6); outline-offset: 2px; }
.edit-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.5em; margin: 0 0 1.5em; }
.group + .edit-row { margin-top: -1em; }
.facts + .edit-row { margin-top: calc(-0.5 * var(--space-gap)); }
.edit-row button { padding: 0.35em 0.9em; border: 1px solid rgb(120 169 255 / 0.45); border-radius: 6px; background: none; color: #a9c7ff; font: 0.85rem/1.4 system-ui, sans-serif; cursor: pointer; }
.edit-row button.add { border-style: dashed; }
.edit-row button:hover, .edit-row button:focus-visible { background: rgb(120 169 255 / 0.15); }
`;

/** Plain text typed on the page, growing with what's in it. */
function Typed({ label, placeholder, spelling, value, onChange }: { label: string; placeholder: string; spelling: boolean } & TypedLines) {
  const box = useKeptCaret<HTMLTextAreaElement>(value);
  return (
    <span className="typed" data-text={value || placeholder}>
      <textarea ref={box} rows={1} spellCheck={spelling} aria-label={label} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
    </span>
  );
}

/** A button that opens a part's settings, dashed when the page doesn't have that part yet. */
function PartButton({ part, has, change, add, onPick }: { part: HeaderPart; has: boolean; change: string; add: string; onPick: Pick }) {
  return (
    <button type="button" className={has ? undefined : 'add'} onClick={(event) => onPick(part, event.currentTarget)}>
      {has ? change : `+ ${add}`}
    </button>
  );
}

/**
 * What a player may do: run, keep its own site's storage, go fullscreen, lock the pointer
 * for a game, and open links in a new tab. Not on the list, so blocked: sending this tab
 * (the panel, where the sign-in is) somewhere else.
 */
const PLAYER_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-presentation';

/** A Shadow DOM root holding the site's stylesheet, and children rendered into it. */
export function ShadowPart({ css, children }: { css: string; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  useLayoutEffect(() => {
    const element = host.current!;
    setRoot(element.shadowRoot ?? element.attachShadow({ mode: 'open' }));
  }, []);
  return (
    <div ref={host}>
      {root &&
        createPortal(
          <>
            <style>{css}</style>
            {children}
          </>,
          root,
        )}
    </div>
  );
}

/** The stylesheet for a shadow root: the site's, with its :root rules aimed at the root's host. */
export function useShadowCss(extra = ''): string {
  const { articleCss } = useWorkspace();
  // Fonts are declared once on the page itself: a shadow root can't declare them.
  useEffect(() => {
    if (document.querySelector(`link[href="${FONTS}"]`)) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = FONTS;
    document.head.append(link);
  }, []);
  return `${(articleCss ?? '').replace(/:root\b/g, ':host')}\n${extra.replace(/:root\b/g, ':host')}\n${BASE}`;
}

const lines = (text: string[]) =>
  text.map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {line}
    </Fragment>
  ));

const TAB_LABEL: Record<Tab, string> = { game: 'Game', video: 'Video', cover: 'Cover' };

/** The title, the media tabs, the facts and the description: everything above the write-up. */
export function GameHeader({ model, slug, phone, css, source, edit }: { model: HeaderModel; slug: string; phone: boolean; css: string; source?: Source; edit?: HeaderEdit }) {
  const ws = useWorkspace();
  const { changes } = ws;
  const urlOf = source?.urlOf ?? ws.urlOf;
  const [cover, setCover] = useState<string | null>(null);
  // A phone never gets the build: the site hides the Game tab below its tablet width.
  const tabs = phone ? model.tabs.filter((tab) => tab !== 'game') : model.tabs;
  const [shown, setShown] = useState<Tab>(() => firstTab(model.tabs, phone));
  const [playing, setPlaying] = useState(false);
  const gamePanel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    urlOf(coverPath(slug)).then(setCover);
  }, [slug, urlOf, changes]);

  // Back to the opening tab whenever what's there changes, or the preview's width does.
  const tabKey = `${model.tabs.join()}|${phone}`;
  useEffect(() => {
    setShown(firstTab(model.tabs, phone));
    setPlaying(false);
  }, [tabKey, model.game?.src]);

  // itch hands a build a fixed size, so the site lays it out at that size and scales it to
  // the panel's width (fit in game-tabs.ts). The same here.
  useLayoutEffect(() => {
    const panel = gamePanel.current;
    if (!panel || !model.game) return;
    const fit = () => panel.clientWidth && panel.style.setProperty('--game-scale', String(panel.clientWidth / model.game!.width));
    const observer = new ResizeObserver(fit);
    observer.observe(panel);
    fit();
    return () => observer.disconnect();
  }, [model.game, shown]);

  /** Opens a tab's settings with that tab up, so what changes is in view. */
  const pickMedia: Pick = (part, element) => {
    const tab = tabs.find((each) => each === part);
    if (tab) setShown(tab);
    edit?.onPick(part, element);
  };

  /** Makes one fact open its own settings. The button under the table does it from the keyboard. */
  const editFact = (fact: Fact) =>
    edit && { className: 'edit-part', title: `Change: ${fact.label}`, onClick: (event: MouseEvent<HTMLElement>) => edit.onPick('facts', event.currentTarget, fact.id) };

  const facts = (model.summary.length > 0 || model.rows.length > 0) && (
    <table className="facts">
      <tbody>
        {model.summary.length > 0 && (
          <tr className="summary">
            <td colSpan={2}>
              <dl>
                {model.summary.map((fact) => (
                  <div key={fact.id} {...editFact(fact)}>
                    <dt>{fact.label}</dt>
                    <dd>{fact.value}</dd>
                  </div>
                ))}
              </dl>
            </td>
          </tr>
        )}
        {model.rows.map((fact) => (
          <tr key={fact.id} {...editFact(fact)}>
            <th scope="row">{fact.label}</th>
            <td>{fact.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <ShadowPart css={edit ? `${css}\n${EDIT_CSS}` : css}>
      <div className="page">
        <div className="game-page">
          <h1 className="section-heading">{edit ? <Typed label="Title" placeholder="Title" spelling={edit.spelling} {...edit.title} /> : lines(model.title)}</h1>
          {edit?.title.warning && <p className="edit-warning">{edit.title.warning}</p>}
          <div className="star-rule" role="presentation">
            <span className="mark" />
          </div>

          <div className="group" data-media-group="" data-shown={shown}>
            {tabs.length > 1 && (
              <div className="tabs" role="tablist" aria-label="Media" data-mobile-tabs={tabs.length}>
                {tabs.map((tab) => (
                  <button key={tab} type="button" className="tab" role="tab" aria-selected={shown === tab} data-tab={tab} onClick={() => setShown(tab)}>
                    {TAB_LABEL[tab]}
                  </button>
                ))}
              </div>
            )}

            {model.game && !phone && (
              <div ref={gamePanel} className="media game-panel" role="tabpanel" style={{ ['--game-w' as string]: model.game.width, ['--game-h' as string]: model.game.height }}>
                {/* Like the site, nothing loads until Play is pressed. */}
                <button type="button" className="game-start" aria-label="Play it right here" onClick={() => setPlaying(true)}>
                  {cover && <img src={cover} alt="" data-path={coverPath(slug)} />}
                  <span className="play">▶ Play it right here</span>
                  {model.gameNote && <span className="play-note">{lines(model.gameNote)}</span>}
                </button>
                <iframe
                  title="The playable build"
                  src={playing ? model.game.src : undefined}
                  sandbox={PLAYER_SANDBOX}
                  allow="autoplay; fullscreen; gamepad; keyboard-map; xr-spatial-tracking"
                  allowFullScreen
                />
              </div>
            )}

            {model.video && (
              <div className="media video-panel" role={tabs.length > 1 ? 'tabpanel' : undefined}>
                {/* Only while its tab is up, so a hidden trailer doesn't keep playing. */}
                {shown === 'video' && (
                  <iframe
                    title="The trailer"
                    src={model.video}
                    sandbox={PLAYER_SANDBOX}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                  />
                )}
              </div>
            )}

            <div className="media cover-panel" role={tabs.length > 1 ? 'tabpanel' : undefined}>
              {cover ? <img src={cover} alt="" data-path={coverPath(slug)} /> : null}
            </div>
          </div>

          {edit && (
            <div className="edit-row">
              <PartButton part="game" has={Boolean(model.game)} change="Change playable build" add="Playable build" onPick={pickMedia} />
              <PartButton part="video" has={Boolean(model.video)} change="Change trailer" add="Trailer" onPick={pickMedia} />
              <PartButton part="cover" has={ws.exists(coverPath(slug))} change="Change cover" add="Cover" onPick={pickMedia} />
            </div>
          )}

          {facts}
          {edit && (
            <div className="edit-row">
              <PartButton part="facts" has={Boolean(facts)} change="All dates, team and tags" add="Dates, team and tags" onPick={edit.onPick} />
            </div>
          )}

          {edit && (
            <div className="description-box">
              <span className="box-label">Description</span>
              <p className="description">
                <Typed label="Description" placeholder="What the game is, in a few sentences" spelling={edit.spelling} {...edit.description} />
              </p>
              {edit.description.warning && <p className="edit-warning">{edit.description.warning}</p>}
            </div>
          )}
          {!edit && model.description && (
            <p className="description">
              {model.description.map((paragraph, index) => (
                <Fragment key={index}>
                  {index > 0 && (
                    <>
                      <br />
                      <br />
                    </>
                  )}
                  {lines(paragraph)}
                </Fragment>
              ))}
            </p>
          )}
        </div>
      </div>
    </ShadowPart>
  );
}

/** The store widgets and links: what the site shows under the write-up. */
export function GameFooter({ model, css, onPick }: { model: HeaderModel; css: string; onPick?: Pick }) {
  const empty = !model.storeEmbeds.length && !model.storeLinks.length && !model.private;
  if (empty && !onPick) return null;
  return (
    <ShadowPart css={onPick ? `${css}\n${EDIT_CSS}` : css}>
      <div className="page after">
        <div className="game-page">
          {model.storeEmbeds.length > 0 && (
            <div className="store-embeds">
              {model.storeEmbeds.map((embed) => (
                <iframe key={embed.src} className="store-embed" src={embed.src} sandbox={PLAYER_SANDBOX} title={`${embed.label} page`} style={{ ['--embed-w' as string]: embed.width, ['--embed-h' as string]: embed.height }} />
              ))}
            </div>
          )}
          {(model.storeLinks.length > 0 || model.private) && (
            <ul className="links">
              {model.storeLinks.map((link) => (
                <li key={link.url}>
                  <a href={link.url} target="_blank" rel="noopener noreferrer">
                    Link to {link.label} Page
                  </a>
                </li>
              ))}
              {model.private && <li className="private">{model.private}</li>}
            </ul>
          )}
          {onPick && (
            <div className="edit-row">
              <PartButton part="links" has={!empty} change="Change store links" add="Store links" onPick={onPick} />
            </div>
          )}
        </div>
      </div>
    </ShadowPart>
  );
}
