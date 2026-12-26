/**
 * A new game's page started from another's (the Games page's Duplicate): the whole page,
 * front matter and write-up, under the new title. Its pictures and clips are copied into
 * the new game's folder and the copy points at those, so the two games stay apart, and
 * deleting or changing one never touches the other.
 */
import { imgOf } from './cover.ts';
import { joinMdx, parseBody, setField, splitBody, splitMdx } from './mdx.ts';
import { ownCoverPath } from './paths.ts';
import { mediaPaths } from './preview.ts';

export interface Duplicate {
  page: string;
  /** Each picture or clip in the source game's folder that the page uses, and where its copy goes. Paths under the games folder. */
  media: [from: string, to: string][];
}

export function duplicatePage(source: string, title: string, from: string, slug: string): Duplicate {
  const file = splitMdx(source);
  const frontmatter = setField(setField(file.frontmatter, 'title', title), 'img', imgOf(ownCoverPath(slug)));
  const used = mediaPaths(parseBody(splitBody(file.body).text)).filter((path) => path.startsWith(`${from}/`));
  const media = [...new Set(used)].map((path): [string, string] => [path, `${slug}/${path.slice(from.length + 1)}`]);
  // Only the Media tags' own image and video attributes, so text that mentions the folder stays as written.
  const body = file.body.replace(/(<Media\b[^>]*?\s(?:image|video)=")([^"/]+)\//g, (whole, start: string, folder: string) => (folder === from ? `${start}${slug}/` : whole));
  return { page: joinMdx({ frontmatter, body }), media };
}
