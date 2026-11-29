/**
 * Public settings. None of these are secrets: the Supabase publishable key only does what
 * Row Level Security allows, and the repo is public. The panel's only secrets (the GitHub
 * token, the collector's key) live in the portfolio Edge Function, never here.
 */
export const SUPABASE_URL = 'https://afoxmfmhwgrfhogeyvbh.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_yc_P_DGrjXtPmz3pmp1-fQ_2n6e9stN';

/** The portfolio repo, for showing committed pictures straight from GitHub. */
export const REPO = 'Roger-Egito/roger-egito.github.io';

/**
 * Where the site's /editor-schema.json and /article.css come from. Locally that's the
 * portfolio's dev server on the draft branch (.env.development), deployed it's the site.
 */
export const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'https://roger-egito.github.io';

/** The private bucket uploads wait in until they're committed. */
export const MEDIA_BUCKET = 'portfolio-media';

/** Clips go into git as they are, so they stay small. */
export const MAX_CLIP_BYTES = 12 * 1024 * 1024;

/** Pictures are resized to at most this wide before upload, as the site's art is. */
export const MAX_IMAGE_WIDTH = 1920;
