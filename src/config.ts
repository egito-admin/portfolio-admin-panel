/**
 * Public settings. None of these are secrets: the Supabase publishable key only does what
 * Row Level Security allows, and the repo is public. The panel's only secrets (the GitHub
 * token, the collector's key) live in the portfolio Edge Function, never here.
 */
export const SUPABASE_URL = 'https://afoxmfmhwgrfhogeyvbh.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_yc_P_DGrjXtPmz3pmp1-fQ_2n6e9stN';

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

/** Clips go into git as they are, so they stay small. */
export const MAX_CLIP_BYTES = 12 * 1024 * 1024;

/**
 * Where a file counts as heavy: well above the site's usual ones (most pictures are under
 * 200 kB and most clips under 1.5 MB). It's a warning, and never stops anything.
 */
export const HEAVY_PICTURE_BYTES = 500_000;
export const HEAVY_CLIP_BYTES = 3_000_000;

/** Pictures are resized to at most this wide before upload, as the site's art is. */
export const MAX_IMAGE_WIDTH = 1920;
