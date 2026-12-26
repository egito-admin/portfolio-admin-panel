/**
 * What the portfolio mock lays over the real site (scripts/panel-bridge.ts in the
 * portfolio): the draft's content with the saved changes on top, in the shapes the site
 * shows them in. The bridge only ever puts these in as text.
 */
import { readFields, splitMdx, titleLines } from './mdx.ts';
import { pagePath } from './paths.ts';
import { themeVariableMap } from './preview.ts';

export interface MockState {
  theme: Record<string, string>;
  site: Record<string, string>;
  games: Record<string, { title?: string; blurb?: string; cover?: string }>;
  order: string[];
  can: { games: boolean; site: boolean };
  /** What the bridge outlines as changed, for the before and after screen, in that side's color. */
  changed?: { fields?: string[]; games?: string[]; tone: 'gone' | 'new' };
}

interface Input {
  themeJson: string | undefined;
  siteJson: string | undefined;
  /** Each game's page as it stands with saved changes, by slug. */
  pages: Record<string, string | undefined>;
  order: string[];
  /** Pictures to show in place of the built covers, by slug. */
  covers: Record<string, string>;
  can: { games: boolean; site: boolean };
}

const plain = (html: string) => titleLines(html).join(' ');

/** The card's line, as the site picks it: the blurb, or else the description's first paragraph (blurbFor in PortfolioGrid.astro). */
function blurbOf(fields: Record<string, unknown>): string | undefined {
  if (typeof fields.blurb === 'string' && fields.blurb) return fields.blurb;
  if (typeof fields.description !== 'string') return undefined;
  return plain(fields.description.split(/<br\s*\/?>\s*<br\s*\/?>/i)[0]);
}

/** The site.json fields the page shows, as the page shows them (Header.astro, Footer.astro and AboutCopy.astro). */
function siteText(siteJson: string | undefined): Record<string, string> {
  try {
    const site = JSON.parse(siteJson ?? '{}') as Record<string, unknown> & { location?: { region?: string; country?: string }; about?: Record<string, string> };
    const text: Record<string, string> = {};
    for (const field of ['title', 'skills', 'email', 'footerNote'] as const) if (typeof site[field] === 'string') text[field] = site[field] as string;
    if (site.location?.region && site.location.country) text.location = `${site.location.region}, ${site.location.country}${typeof site.timezone === 'string' ? ` | ${site.timezone}` : ''}`;
    for (const [column, words] of Object.entries(site.about ?? {})) text[`about.${column}`] = words;
    return text;
  } catch {
    return {};
  }
}

export function mockState(input: Input): MockState {
  const games: MockState['games'] = {};
  for (const slug of input.order) {
    const page = input.pages[slug];
    if (!page) continue;
    const fields = readFields(splitMdx(page).frontmatter);
    games[slug] = {
      title: typeof fields.title === 'string' ? titleLines(fields.title).join('\n') : undefined,
      blurb: blurbOf(fields),
      cover: input.covers[slug],
    };
  }
  return { theme: themeVariableMap(input.themeJson), site: siteText(input.siteJson), games, order: input.order, can: input.can };
}

/**
 * The games whose built cover on the page in the frame is old or missing: another picture or
 * a replaced one that isn't committed, one that's on the draft but not published, or a new
 * game's, with no card built. A page that isn't published counts, since it can name another cover.
 */
export function staleCovers(order: string[], covers: { now: (slug: string) => string | null; built: (slug: string) => string | null; replaced: (path: string) => boolean; unpublished: string[] }): string[] {
  return order.filter((slug) => {
    const cover = covers.now(slug);
    return cover !== null && (cover !== covers.built(slug) || covers.replaced(cover) || covers.unpublished.includes(cover) || covers.unpublished.includes(pagePath(slug)));
  });
}

/**
 * A new order from the mock: the games it had on the page, in their new places, then any
 * the page didn't have (so a game the site doesn't show is never dropped from the list).
 */
export function mergeOrder(fromPage: string[], current: string[]): string[] {
  const moved = fromPage.filter((slug) => current.includes(slug));
  return [...moved, ...current.filter((slug) => !moved.includes(slug))];
}
