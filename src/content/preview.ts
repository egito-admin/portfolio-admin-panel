/**
 * A write-up as HTML, built the way the site's Media.astro and Work.astro build it, so
 * the site's own article.css draws it in the preview exactly as the page will look:
 * pictures beside text, sides, captions, sections and the gamepad bullets.
 *
 * Markdown goes through marked, which follows CommonMark the way the site's Markdown
 * does for the plain text, bold, lists and headings a write-up uses.
 */
import { marked } from 'marked';
import { getAttr, sideOf, type Block, type MediaBlock } from './mdx.ts';

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Markdown as HTML, with each top-level element (a paragraph, a heading, a list) marked
 * with the line it starts on, counted from 1 the way the editor counts, so a click in the
 * preview can find its text and the editor can find the element. `line` is the 0-based
 * line the Markdown starts on.
 */
export function markdownHtml(markdown: string, line?: number): string {
  if (line === undefined) return marked.parse(markdown, { async: false, gfm: true }) as string;
  const tokens = marked.lexer(markdown, { gfm: true });
  let at = line;
  let html = '';
  for (const token of tokens) {
    const part = marked.parser(Object.assign([token], { links: tokens.links }), { gfm: true });
    html += part.replace(/^(\s*<[a-zA-Z][\w-]*)/, `$1 data-line="${at + 1}"`);
    at += token.raw.split('\n').length - 1;
  }
  return html;
}

/** The data-line attribute for a block's 0-based line. */
const lineAttr = (line: number | undefined) => (line === undefined ? '' : ` data-line="${line + 1}"`);

/** Font Awesome's chevron-down, as Work.astro draws it beside each section's name. */
const CHEVRON =
  '<svg class="work-chevron" viewBox="0 0 512 512" aria-hidden="true"><path d="M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z"/></svg>';

function mediaHtml(block: MediaBlock, urls: Map<string, string | null>): string {
  const image = getAttr(block, 'image');
  const video = getAttr(block, 'video');
  const alt = getAttr(block, 'alt') ?? '';
  const caption = getAttr(block, 'caption');
  const src = urls.get(image ?? video ?? '') ?? '';
  // Media.astro sets --ratio from the picture's size, which caps tall phone shots beside
  // text. The preview only learns the size once the picture loads, and its frame runs no
  // scripts, so Preview.tsx sets it from outside.
  const media = video
    ? `<video src="${escape(src)}" autoplay muted loop playsinline></video>`
    : src
      ? `<img src="${escape(src)}" alt="${escape(alt)}">`
      : `<div class="missing">No picture chosen</div>`;
  const text = block.markdown.trim() ? `<div class="text">${markdownHtml(block.markdown, block.markdownLine)}</div>` : '';
  return `<div class="media-block" data-side="${sideOf(block)}"${lineAttr(block.line)}><figure><button type="button" class="inspect-open">${media}</button>${
    caption ? `<figcaption>${escape(caption)}</figcaption>` : ''
  }</figure>${text}</div>`;
}

function blockHtml(block: Block, urls: Map<string, string | null>, sections: Map<string, string>): string {
  if (block.kind === 'text') return markdownHtml(block.markdown, block.markdownLine);
  if (block.kind === 'media') return mediaHtml(block, urls);
  const inner = block.blocks.map((child) => blockHtml(child, urls, sections)).join('');
  return `<details class="work" open${lineAttr(block.line)}><summary><h3>${escape(sections.get(block.section) ?? block.section)}</h3>${CHEVRON}</summary><div class="work-body">${inner}</div></details>`;
}

/** Every picture or clip path the blocks use. */
export function mediaPaths(blocks: Block[]): string[] {
  const paths: string[] = [];
  for (const block of blocks) {
    if (block.kind === 'media') {
      const path = getAttr(block, 'image') ?? getAttr(block, 'video');
      if (path) paths.push(path);
    }
    if (block.kind === 'work') paths.push(...mediaPaths(block.blocks));
  }
  return paths;
}

/** `backdropDeep` -> `backdrop-deep`, the same rule the site's theme.ts uses for its variables. */
const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * The colors in a theme.json as the CSS variables the site makes of them, by name. A value
 * that could close the rule it goes in is left out.
 */
export function themeVariableMap(themeJson: string | undefined): Record<string, string> {
  try {
    const colors = (JSON.parse(themeJson ?? '{}') as { colors?: Record<string, { value?: string }> }).colors ?? {};
    return Object.fromEntries(
      Object.entries(colors)
        .filter(([, color]) => typeof color.value === 'string' && !/[;{}<]/.test(color.value))
        .map(([name, color]) => [`--color-${kebab(name)}`, color.value as string]),
    );
  } catch {
    return {};
  }
}

/**
 * The same colors as a CSS rule. Laid over the built stylesheet, they make a color saved
 * in the panel show in the preview at once, rather than after it's committed and the
 * draft builds again.
 */
export function themeVariables(themeJson: string | undefined): string {
  const lines = Object.entries(themeVariableMap(themeJson)).map(([name, value]) => `  ${name}: ${value};`);
  return lines.length ? `:root {\n${lines.join('\n')}\n}` : '';
}

/**
 * A whole preview document. `css` is the site's built write-up stylesheet, written into
 * the page rather than linked, since it arrives as text (siteAssets.ts). The site's base
 * rules for type that article.css relies on (paragraph size, heading font) are repeated
 * here, since they live in its global.css.
 */
export function previewDocument(blocks: Block[], urls: Map<string, string | null>, sections: Map<string, string>, css = ''): string {
  const body = blocks.map((block) => blockHtml(block, urls, sections)).join('');
  // A stylesheet can't end the <style> element it sits in early.
  const styles = css.replace(/<\/style/gi, '<\\/style');
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Montserrat:wght@700&display=swap">
<style>${styles}</style>
<style>
  :root { --font-heading: Montserrat; --font-body: Lato; }
  body { margin: 0; padding: 20px; background: var(--color-bg); color: var(--color-txt); font-family: var(--font-body), 'Helvetica Neue', Arial, sans-serif; font-size: var(--text-base); line-height: var(--line-height); }
  main { max-width: 856px; margin: 0 auto; }
  h1, h2, h3, h4 { margin: 0; color: var(--color-txt); font-family: var(--font-heading), 'Helvetica Neue', Arial, sans-serif; font-weight: 700; line-height: var(--line-height-heading); text-transform: uppercase; }
  p { margin: 0 0 10px; font-size: var(--text-body); }
  img, video { max-width: 100%; height: auto; }
  a { color: var(--color-txt); }
  /* The faint blue blink on what the editor's cursor just landed on. */
  .sync-flash { animation: sync-flash 1.4s ease-out; border-radius: 4px; }
  @keyframes sync-flash { from { background-color: rgb(120 169 255 / 0.22); box-shadow: 0 0 0 6px rgb(120 169 255 / 0.22); } to { background-color: rgb(120 169 255 / 0); box-shadow: 0 0 0 6px rgb(120 169 255 / 0); } }
  .media-block figure, details.work > summary { cursor: pointer; }
  .missing { display: grid; place-items: center; aspect-ratio: 16 / 9; border: 2px dashed var(--color-border); border-radius: var(--radius); color: var(--color-muted); }
</style></head><body><main class="long-form">${body}</main></body></html>`;
}
