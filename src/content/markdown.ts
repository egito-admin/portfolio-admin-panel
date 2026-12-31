/**
 * A file of the career context as formatted text. Claude and every Admin write these, so HTML in
 * one shows as the text it is, a link can only lead to a website or to another of the files, and
 * a picture stays a link, so opening a file never loads anything from elsewhere.
 */
import MarkdownIt from 'markdown-it';
import { contextPath } from './cardRoute.ts';
import { common } from './diff.ts';

const markdown = new MarkdownIt({ html: false }).disable('image');

/** Where a link in the file at `path` goes, or null when that's nowhere here. */
function addressOf(href: string, path: string): string | null {
  if (/^(https?|mailto):/i.test(href)) return href;
  if (/^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(href)) return null;
  try {
    const file = decodeURIComponent(new URL(href, `http://files/${path}`).pathname.slice(1));
    return file.endsWith('.md') ? `#${contextPath(file)}` : null;
  } catch {
    // Not an address at all.
    return null;
  }
}

markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  const token = tokens[index]!;
  const address = addressOf(String(token.attrGet('href') ?? ''), String(env?.path));
  if (address === null) token.attrs = null;
  else {
    token.attrSet('href', address);
    // In a tab of its own, so what's being written in this one stays.
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noreferrer');
  }
  return renderer.renderToken(tokens, index, options);
};

/** `withLines` writes on each block which 1-based line it starts on, to find it from the text and back. */
export function renderMarkdown(text: string, path: string, withLines = false): string {
  const env = { path };
  const tokens = markdown.parse(text, env);
  if (withLines) for (const token of tokens) if (token.map && token.nesting >= 0) token.attrSet('data-line', String(token.map[0] + 1));
  return markdown.renderer.render(tokens, markdown.options, env);
}

/** The headings, for the list of a text's parts. */
export function headingsOf(text: string): { label: string; level: number; line: number }[] {
  const tokens = markdown.parse(text, {});
  return tokens.flatMap((token, index) => (token.type === 'heading_open' ? [{ label: tokens[index + 1]!.content, level: Number(token.tag.slice(1)), line: token.map![0] + 1 }] : []));
}

/** Each paragraph, heading, list item, table cell or code block: its words, and how they're formatted. */
function blocksOf(text: string): { words: string; look: string }[] {
  const inside: string[] = [];
  const blocks: { words: string; look: string }[] = [];
  for (const token of markdown.parse(text, {})) {
    if (token.nesting === 1) inside.push(token.tag);
    else if (token.nesting === -1) inside.pop();
    else if (token.type === 'inline') {
      const parts = token.children ?? [];
      const words = parts.map(({ type, content }) => (type === 'softbreak' || type === 'hardbreak' ? ' ' : content)).join('');
      const look = parts.map(({ type, tag, attrs }) => (type === 'text' || type === 'softbreak' ? '' : `${type} ${tag} ${attrs?.join(' ') ?? ''}`)).filter(Boolean);
      blocks.push({ words, look: [...inside, ...look].join('\n') });
    } else if (token.content) blocks.push({ words: token.content, look: [...inside, token.type, token.info].join('\n') });
  }
  return blocks;
}

/** Whether something kept its words and changed in another way, like bold text or a link's address, which marked words don't show. */
export function isReformatted(before: string, after: string): boolean {
  const [a, b] = [blocksOf(before), blocksOf(after)];
  return common(a.map(({ words }) => words), b.map(({ words }) => words)).some(([i, j]) => a[i]!.look !== b[j]!.look);
}
