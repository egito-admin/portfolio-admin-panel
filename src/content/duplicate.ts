/**
 * A new game's page started from another's (the Games page's Duplicate). It keeps what
 * says what kind of work it was and how the post is laid out: the tags, the roles, who
 * made it, and the sections and headings. Everything that tells that one game's story
 * goes: its text, pictures, description, card line, dates, trailer, embed, store links
 * and highlight color. Left in, those would go live under the new game's name the day
 * someone forgot one.
 */
import { joinMdx, readFields, setField, splitMdx } from './mdx.ts';

/** Front matter fields a copy keeps. Every other one is the source game's own. */
export const KEPT_FIELDS = ['tags', 'roles', 'madeBy', 'sole'] as const;

/** The lines of a body that lay it out: section and topic headings, and the Work sections around them. */
const LAYOUT = /^(?:#{2,4} .+|<Work\b[^>]*>|<\/Work>)\s*$/;

export function duplicatePage(source: string, title: string, slug: string): string {
  const file = splitMdx(source);
  let frontmatter = file.frontmatter;
  for (const key of Object.keys(readFields(frontmatter))) {
    if (key !== 'title' && key !== 'img' && !(KEPT_FIELDS as readonly string[]).includes(key)) frontmatter = setField(frontmatter, key, undefined);
  }
  frontmatter = setField(setField(frontmatter, 'title', title), 'img', `./${slug}.webp`);
  const layout = file.body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => LAYOUT.test(line));
  return joinMdx({ frontmatter, body: `\n${layout.join('\n\n')}\n` });
}
