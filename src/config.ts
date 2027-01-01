/**
 * Public settings. None of these are secrets: the Supabase publishable key only does what
 * Row Level Security allows, and the repo is public. The panel's only secrets (the GitHub
 * token, the collector's key) live in the portfolio Edge Function, never here.
 */
export const SUPABASE_URL = 'https://afoxmfmhwgrfhogeyvbh.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_yc_P_DGrjXtPmz3pmp1-fQ_2n6e9stN';

/** The connector people add to their Claude account: the career function in egito-backend. */
export const CONNECTOR_NAME = 'Portfolio Context';
/** Claude's own connector for Outlook. */
export const OUTLOOK_NAME = 'Microsoft 365';
export const CONNECTOR_URL = `${SUPABASE_URL}/functions/v1/career`;
/** The app Supabase knows Claude as (Authentication, OAuth Apps in its dashboard). Public, like every ID here: it has no secret. */
export const CLAUDE_CLIENT_ID = 'c4bb061e-3bd6-4308-9d10-facaf36dfaeb';

/** The Google client people sign in with, the same one Supabase checks their tokens against. */
export const GOOGLE_SIGN_IN_CLIENT_ID = '668394338828-06jf37run57oo7sqepbqu01ttp1kkb91.apps.googleusercontent.com';

/** The portfolio repo, for showing committed pictures straight from GitHub. */
export const REPO = 'Roger-Egito/roger-egito.github.io';

/**
 * The portfolio's dev server, set only locally (.env.development). The panel reads the
 * editor schema and write-up styles from it while it's set, and from the draft's last
 * build otherwise (siteAssets.ts).
 */
export const LOCAL_SITE_URL = import.meta.env.VITE_SITE_URL as string | undefined;

/**
 * The site the portfolio mock frames: the live site, or locally the portfolio's dev
 * server. The mock lays the draft's content and the saved changes over it
 * (scripts/panel-bridge.ts in the portfolio), so its code is the published code.
 */
export const SITE_ORIGIN = LOCAL_SITE_URL ? new URL(LOCAL_SITE_URL).origin : 'https://roger-egito.github.io';

/** The private bucket uploads wait in until they're committed. */
export const MEDIA_BUCKET = 'portfolio-media';
/** Where clips sent along with a request wait for Claude. */
export const CLAUDE_BUCKET = 'claude-files';

/** Clips go into git as they are, so they stay small. */
export const MAX_CLIP_BYTES = 12 * 1024 * 1024;

/**
 * Where a file counts as heavy: well above the site's usual ones (most pictures are under
 * 200 kB and most clips under 1.5 MB). It's a warning, and never stops anything.
 */
export const HEAVY_PICTURE_BYTES = 500_000;
export const HEAVY_CLIP_BYTES = 3_000_000;

/**
 * How much each place can hold. GitHub recommends at most 1 GB for a repo that Pages is built
 * from (docs.github.com, "GitHub Pages limits"), and Supabase's free plan has 1 GB of files
 * and 500 MB of database (supabase.com, "About billing on Supabase").
 */
export const REPO_ROOM = { bytes: 1e9, label: '1 GB' };
export const FILES_ROOM = { bytes: 1e9, label: '1 GB' };
export const DATABASE_ROOM = { bytes: 500e6, label: '500 MB' };

/** Pictures are resized to at most this wide before upload, as the site's art is. */
export const MAX_IMAGE_WIDTH = 1920;
