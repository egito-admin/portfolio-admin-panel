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
 * Each part sits in a Shadow DOM root with the site's own stylesheet, so the site's
 * styles reach it and nothing else in the panel.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { firstTab, type HeaderModel, type Tab } from '../content/gameHeader.ts';
import { coverPath } from '../content/paths.ts';
import { useWorkspace, type Source } from '../workspace.tsx';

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
export function GameHeader({ model, slug, phone, css, source }: { model: HeaderModel; slug: string; phone: boolean; css: string; source?: Source }) {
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

  return (
    <ShadowPart css={css}>
      <div className="page">
        <div className="game-page">
          <h1 className="section-heading">{lines(model.title)}</h1>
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

          {(model.summary.length > 0 || model.rows.length > 0) && (
            <table className="facts">
              <tbody>
                {model.summary.length > 0 && (
                  <tr className="summary">
                    <td colSpan={2}>
                      <dl>
                        {model.summary.map((fact) => (
                          <div key={fact.label}>
                            <dt>{fact.label}</dt>
                            <dd>{fact.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </td>
                  </tr>
                )}
                {model.rows.map((fact) => (
                  <tr key={fact.label}>
                    <th scope="row">{fact.label}</th>
                    <td>{fact.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {model.description && (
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
export function GameFooter({ model, css }: { model: HeaderModel; css: string }) {
  if (!model.storeEmbeds.length && !model.storeLinks.length && !model.private) return null;
  return (
    <ShadowPart css={css}>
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
        </div>
      </div>
    </ShadowPart>
  );
}
