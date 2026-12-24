/**
 * When a panel was built, written in its page by vite.config.ts. A time and not only a name, since
 * GitHub's servers can still answer with an older page for a few minutes after a release.
 */
export const builtMeta = (now: Date) => `<meta name="built" content="${now.toISOString()}" />`;

/** From a page's HTML. Empty in one that isn't a build. */
export const builtAt = (html: string) => /<meta name="built" content="([^"]+)"/.exec(html)?.[1] ?? '';
