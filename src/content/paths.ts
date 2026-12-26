/**
 * Where things live in the portfolio repo, and who may change them. The same rules as
 * the portfolio function (egito-backend: supabase/functions/portfolio/logic.ts) and the
 * database's portfolio_path_role(). The panel only uses them to decide what to show: the
 * database refuses anything outside them on save.
 */
export const ROLES = ['owner', 'admin', 'moderator', 'editor'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', admin: 'Admin', moderator: 'Moderator', editor: 'Editor' };

const RANK: Record<Role, number> = { owner: 4, admin: 3, moderator: 2, editor: 1 };
export const atLeast = (role: Role | null, least: Role) => role !== null && RANK[role] >= RANK[least];
export const isRole = (value: unknown): value is Role => (ROLES as readonly unknown[]).includes(value);

export const GAMES_DIR = 'src/content/games';
export const ORDER_PATH = `${GAMES_DIR}/order.json`;
/** The games whose clips play behind the hero. Any member may change it, like the order. */
export const HERO_PATH = `${GAMES_DIR}/hero.json`;
export const THEME_PATH = 'src/config/theme.json';
export const SITE_PATH = 'src/config/site.json';
export const TAGS_PATH = 'src/config/tags.json';
export const TAG_LOGOS_DIR = 'src/assets/tags';
export const CVS_PATH = 'src/config/cvs.json';
export const BANNER_PATH = 'src/assets/banner.webp';

/** Where each of the site's own files is edited. */
export const EDITORS: Record<string, string> = {
  [THEME_PATH]: '/site?theme',
  [SITE_PATH]: '/site?site',
  [CVS_PATH]: '/site?cvs',
  [BANNER_PATH]: '/site?banner',
  [TAGS_PATH]: '/tags',
  [ORDER_PATH]: '/games',
  [HERO_PATH]: '/games?hero',
};

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const GAME_FILE = /^src\/content\/games\/([a-z0-9]+(?:-[a-z0-9]+)*)\.(?:mdx|webp|mp4)$/;
const GAME_MEDIA = /^src\/content\/games\/([a-z0-9]+(?:-[a-z0-9]+)*)\/[a-z0-9]+(?:[_-][a-z0-9]+)*\.(?:webp|mp4)$/;

/** A game's page, the .mdx file that holds its details and write-up. */
export const GAME_PAGE = /^src\/content\/games\/[a-z0-9]+(?:-[a-z0-9]+)*\.mdx$/;
export const pagePath = (slug: string) => `${GAMES_DIR}/${slug}.mdx`;
/** Where a cover uploaded for a game goes. The one it has is what its page says (coverOf in cover.ts). */
export const ownCoverPath = (slug: string) => `${GAMES_DIR}/${slug}.webp`;
export const hoverClipPath = (slug: string) => `${GAMES_DIR}/${slug}.mp4`;
export const mediaPath = (slug: string, file: string) => `${GAMES_DIR}/${slug}/${file}`;

/** The folder beside the games' own, for pictures and clips any page can use. No game can have this address. */
export const SHARED = 'shared';
export const isShared = (path: string) => GAME_MEDIA.exec(path)?.[1] === SHARED;

/** The game a repo path belongs to, or null. */
export const gameOf = (path: string) => GAME_FILE.exec(path)?.[1] ?? (isShared(path) ? null : (GAME_MEDIA.exec(path)?.[1] ?? null));

/** Where a picture or clip lives: its game, or SHARED. Null for anything else. */
export const folderOf = (path: string) => (isShared(path) ? SHARED : gameOf(path));

/**
 * The lowest role that may change a path the panel saves: games, their order, the shared
 * media and the hero's games for every member, the site's own files for Admin and up.
 */
export const roleFor = (path: string): Role => (path === ORDER_PATH || path === HERO_PATH || folderOf(path) ? 'editor' : 'admin');

const TAG_LOGO = /^src\/assets\/tags\/[a-z0-9]+(?:-[a-z0-9]+)*\.webp$/;
/** The tags, or a tag's logo. */
export const isTagPath = (path: string) => path === TAGS_PATH || TAG_LOGO.test(path);

const CV_FILE = /^public\/[A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)*\.pdf$/;

/** True for a path the panel edits: a game's files, the shared media, the game order, the settings, the tags, the CVs. Everything else is code. */
export const isPanelPath = (path: string) =>
  path === ORDER_PATH || path === HERO_PATH || folderOf(path) !== null || [THEME_PATH, SITE_PATH, CVS_PATH, BANNER_PATH].includes(path) || isTagPath(path) || CV_FILE.test(path);

/** A media path as written in a <Media> tag: relative to src/content/games/. */
export const inGames = (path: string) => path.slice(GAMES_DIR.length + 1);

/**
 * A file name the repo accepts for a picture or clip: lowercase words joined by dashes,
 * with the extension it will be saved as.
 */
export function mediaFileName(original: string, extension: 'webp' | 'mp4'): string {
  const stem = original
    .replace(/\.[^.]+$/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${stem || 'media'}.${extension}`;
}

/** A path that isn't taken: "lobby.webp", then "lobby-2.webp"... */
export function freeName(path: string, taken: (path: string) => boolean): string {
  let candidate = path;
  for (let n = 2; taken(candidate); n++) candidate = path.replace(/(\.\w+)$/, `-${n}$1`);
  return candidate;
}

/** A slug from a title: "BLINC: Requiem" -> "blinc-requiem". */
export const slugFrom = (title: string) => mediaFileName(title, 'webp').replace(/\.webp$/, '');
