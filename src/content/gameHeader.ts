/**
 * What a game's page shows around its write-up, worked out from its front matter the way
 * the site's GameDetails.astro does it: the title, the Game / Video / Cover tabs, the facts
 * table, the description, and the store widgets and links. The preview draws it outside
 * the write-up's locked frame (GameHeader.tsx), so the YouTube and itch.io players in it
 * can actually run.
 *
 * That's only safe because nothing here is free-form HTML. Text comes out as plain lines,
 * and an embed is only kept when its address is on a known player's host (EMBED_HOSTS):
 * a pasted snippet is reduced to its src, width and height, never used as markup.
 */
import { coverFrom } from './cover.ts';
import { titleLines } from './mdx.ts';
import type { Schema } from './schema.ts';

export type Tab = 'game' | 'video' | 'cover';

export interface Embed {
  src: string;
  width: number;
  height: number;
}

export interface Fact {
  /** What it says: 'date', 'team', or its tag category's id. */
  id: string;
  label: string;
  value: string;
}

export interface HeaderModel {
  title: string[];
  tabs: Tab[];
  /** The cover's path in the repo. */
  cover: string | null;
  game?: Embed;
  /** The note under the Play button, as lines. */
  gameNote?: string[];
  video?: string;
  summary: Fact[];
  rows: Fact[];
  /** Paragraphs, each as lines. */
  description?: string[][];
  storeEmbeds: (Embed & { label: string })[];
  storeLinks: { url: string; label: string }[];
  private?: string;
}

/** The hosts whose players may run in the preview, by what they're for. */
const EMBED_HOSTS = {
  video: ['www.youtube.com', 'www.youtube-nocookie.com'],
  game: ['itch.io'],
  store: ['itch.io', 'store.steampowered.com'],
};

const DECODE: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (value: string) =>
  value.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|(amp|lt|gt|quot|apos|nbsp));/g, (_match, dec: string, hex: string, name: string) =>
    dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : DECODE[name],
  );

/** One attribute of a pasted snippet, as the site's content.config.ts reads it. */
const attr = (snippet: string, name: string) => {
  const found = snippet.match(new RegExp(`\\s${name}=["']([^"']+)["']`, 'i'))?.[1];
  return found === undefined ? undefined : decode(found);
};

/** An https address on one of the given hosts, or undefined. */
function allowed(src: string | undefined, hosts: string[]): string | undefined {
  if (!src) return undefined;
  try {
    const url = new URL(src);
    return url.protocol === 'https:' && hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A playable build or a store widget: the whole snippet or a bare address, as the site's
 * `embed` schema reads it, kept only on an allowed host.
 */
export function embedFrom(value: unknown, hosts: string[], background?: string): Embed | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const raw = value.trim();
  const src = allowed(raw.startsWith('<') ? attr(raw, 'src') : raw, hosts);
  if (!src) return undefined;
  const url = new URL(src);
  // The site paints itch's surround in its own background (restyle in content.config.ts).
  if (background && /(^|\.)itch\.io$/.test(url.hostname)) url.searchParams.set('color', background.replace('#', ''));
  return {
    src: url.href,
    width: Number(raw.match(/\swidth=["']?(\d+)/i)?.[1]) || 16,
    height: Number(raw.match(/\sheight=["']?(\d+)/i)?.[1]) || 9,
  };
}

/** "2024", "2024 – 2025" or nothing, as the site's yearRange writes it. */
export function yearRange(start?: unknown, end?: unknown): string | undefined {
  const year = (value: unknown) => {
    if (value === undefined || value === null || value === '') return undefined;
    const asNumber = Number(value);
    if (Number.isInteger(asNumber) && asNumber > 1000) return String(asNumber);
    const parsed = new Date(String(value));
    return Number.isNaN(parsed.valueOf()) ? String(value) : String(parsed.getFullYear());
  };
  const from = year(start);
  const to = year(end);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  return from ?? to;
}

/** Text that may hold <br>, as paragraphs (split at <br><br>) of lines. */
const paragraphs = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.split(/<br\s*\/?>\s*<br\s*\/?>/i).map((paragraph) => titleLines(paragraph)) : undefined;

export function headerModel(fields: Record<string, unknown>, schema: Schema | null, background?: string): HeaderModel {
  const tags = Array.isArray(fields.tags) ? (fields.tags as string[]) : [];
  const game = embedFrom(fields.game, EMBED_HOSTS.game, background);
  const video = typeof fields.video === 'string' ? allowed(fields.video.trim(), EMBED_HOSTS.video) : undefined;

  // The facts, built from the tags the same way GameDetails.astro builds them: the date,
  // the team and three categories share the top row, the rest get a row each, in the
  // schema's category order, with roles and features left off.
  const factFor = (category: string): Fact | undefined => {
    // In label order, as the site's sortTags puts them.
    const found = (schema?.tags ?? []).filter((tag) => tag.category === category && tags.includes(tag.id)).sort((a, b) => a.label.localeCompare(b.label));
    if (!found.length) return undefined;
    const meta = schema!.categories.find((each) => each.id === category);
    return { id: category, label: found.length > 1 ? (meta?.plural ?? category) : (meta?.label ?? category), value: found.map((tag) => tag.label).join(' · ') };
  };
  const summaryCategories = ['client', 'platform', 'technology'];
  const dates = yearRange(fields.startDate, fields.endDate);
  const summary = [
    dates && { id: 'date', label: 'Date', value: dates },
    fields.team !== undefined && fields.team !== '' && { id: 'team', label: fields.teamFromCredits ? 'Team (credits)' : 'Team', value: String(fields.team) },
    ...summaryCategories.map(factFor),
  ].filter(Boolean) as Fact[];
  const skipped = [...summaryCategories, 'role', 'feature'];
  const rows = (schema?.categories ?? [])
    .map((category) => category.id)
    .filter((id) => !skipped.includes(id))
    .map(factFor)
    .filter(Boolean) as Fact[];

  // A store link is a plain address, or a pasted widget whose own fallback link is the page.
  const storeEmbeds: HeaderModel['storeEmbeds'] = [];
  const storeLinks: HeaderModel['storeLinks'] = [];
  for (const store of schema?.stores ?? []) {
    const value = fields[store.field];
    if (typeof value !== 'string' || !value.trim()) continue;
    const raw = value.trim();
    if (raw.startsWith('<')) {
      const embed = embedFrom(raw, EMBED_HOSTS.store);
      if (embed) storeEmbeds.push({ ...embed, label: store.label });
    } else if (/^https:\/\//i.test(raw)) {
      // Only ever a link that opens a new tab, never an embed, so any https address does.
      storeLinks.push({ url: raw, label: store.label });
    }
  }

  return {
    title: titleLines(typeof fields.title === 'string' ? fields.title : ''),
    tabs: [game && 'game', video && 'video', 'cover'].filter(Boolean) as Tab[],
    cover: coverFrom(fields.img),
    game,
    gameNote: typeof fields.gameDescription === 'string' && fields.gameDescription ? titleLines(fields.gameDescription) : undefined,
    video,
    summary,
    rows,
    description: paragraphs(fields.description),
    storeEmbeds,
    storeLinks,
    private: typeof fields.private === 'string' && fields.private ? fields.private : undefined,
  };
}

/**
 * The tab showing first, as game-tabs.ts settles it: the build on a desktop, never on a
 * phone (the site hides the Game tab below its tablet width), then the trailer, then the
 * cover.
 */
export function firstTab(tabs: Tab[], phone: boolean): Tab {
  if (!phone && tabs.includes('game')) return 'game';
  if (tabs.includes('video')) return 'video';
  return 'cover';
}
