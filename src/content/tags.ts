/**
 * The site's tags (src/config/tags.json): reading and writing the file, and what a change
 * to a tag does to the games that use it.
 *
 * A game stores a tag's id, and the page shows its label. Renaming a tag changes only its
 * label, so it never touches a game. Deleting or merging one does, since the site can't
 * build a page with a tag it doesn't know. The categories are the site's code, and arrive
 * with the schema.
 */
import { joinMdx, readFields, setField, splitBody, splitMdx } from './mdx.ts';
import { slugFrom, TAG_LOGOS_DIR } from './paths.ts';
import type { Schema } from './schema.ts';

export interface Tag {
  category: string;
  label: string;
  /** Roles only: how it reads after "Sole". */
  soleLabel?: string;
  /** A Font Awesome free name, or a file in src/assets/tags/ (anything with a dot). */
  icon?: string;
  note?: string;
}

export type Tags = Record<string, Tag>;

/** The order a tag's fields are written in. */
const FIELDS = ['category', 'label', 'soleLabel', 'icon', 'note'] as const;

/** The file's tags, or null when it's missing or can't be read. */
export function readTags(text: string | undefined): Tags | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Tags) : null;
  } catch {
    return null;
  }
}

/** The file with one tag per line, so a comparison shows whole tags. Empty fields are left out. */
export function writeTags(tags: Tags): string {
  const line = ([id, tag]: [string, Tag]) => {
    const fields = FIELDS.filter((field) => tag[field]).map((field) => `${JSON.stringify(field)}: ${JSON.stringify(tag[field])}`);
    return `  ${JSON.stringify(id)}: { ${fields.join(', ')} }`;
  };
  return `{\n${Object.entries(tags).map(line).join(',\n')}\n}\n`;
}

const has = (tags: Tags, id: string) => Object.hasOwn(tags, id);

/** The tags with one set. A new or moved one goes after the last of its category. */
export function putTag(tags: Tags, id: string, tag: Tag): Tags {
  if (has(tags, id) && tags[id].category === tag.category) return { ...tags, [id]: tag };
  const rest = Object.entries(tags).filter(([other]) => other !== id);
  const last = rest.findLastIndex(([, other]) => other.category === tag.category);
  return Object.fromEntries(rest.toSpliced(last === -1 ? rest.length : last + 1, 0, [id, tag]));
}

export const dropTag = (tags: Tags, id: string): Tags => Object.fromEntries(Object.entries(tags).filter(([other]) => other !== id));

/**
 * The id a new tag gets from its name: the name in lowercase, without accents or anything
 * that means something in front matter or in the address bar's filter list.
 */
export const tagIdFrom = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 &/.+#-]+/g, ' ')
    .replace(/\s+#/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[^a-z0-9]+|\s+$/g, '');

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Another tag that already reads the same, whatever its id. */
export const tagNamed = (tags: Tags, label: string, except?: string) => Object.keys(tags).find((id) => id !== except && sameName(tags[id].label, label));

/** Why a new tag can't have this name, or null. */
export function newTagProblem(tags: Tags, label: string, reserved: readonly string[]): string | null {
  const id = tagIdFrom(label);
  if (!id) return 'Give it a name with letters or numbers.';
  const twin = tagNamed(tags, label);
  if (twin) return `There's already a tag called ${tags[twin].label}.`;
  if (reserved.includes(id)) return `The site already has a filter called ${label.trim()}. Pick another name.`;
  if (has(tags, id)) return `That name is too close to ${tags[id].label}, which was first called "${id}". Pick another one.`;
  return null;
}

// ── the games that use them ──────────────────────────────────────────────────────────

const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

/** A page's tags, and the roles marked as held alone. */
export function pageTags(text: string): { tags: string[]; sole: string[] } {
  const fields = readFields(splitMdx(text).frontmatter);
  return { tags: list(fields.tags), sole: list(fields.sole) };
}

/** Each tag's games, from every page's text. */
export function tagUses(pages: ReadonlyMap<string, string>): Map<string, string[]> {
  const uses = new Map<string, string[]>();
  for (const [slug, text] of pages) for (const id of new Set(pageTags(text).tags)) uses.set(id, [...(uses.get(id) ?? []), slug]);
  return uses;
}

/**
 * A page with a tag taken off, put on, or both, which puts the new one in the old one's
 * place. "Sole" follows a replaced role when the new tag is a role too, and goes away
 * with a tag that's taken off. The rest of the page stays as it was.
 */
export function retag(text: string, { off, on }: { off?: string; on?: string }, isRole: (id: string) => boolean): string {
  const page = splitMdx(text);
  const { tags, sole } = pageTags(text);
  const swap = (ids: string[], into: string | undefined) => {
    const swapped = off === undefined ? ids : ids.flatMap((id) => (id === off ? (into === undefined ? [] : [into]) : [id]));
    return [...new Set(swapped)];
  };
  const nextTags = swap(tags, on);
  if (on !== undefined && !nextTags.includes(on)) nextTags.push(on);
  const nextSole = swap(sole, on !== undefined && isRole(on) ? on : undefined);
  return withLists(page, { tags, sole }, { tags: nextTags, sole: nextSole }) ?? text;
}

/** A page with "Sole" taken off a tag that isn't a role anymore. */
export function unsole(text: string, id: string): string {
  const { tags, sole } = pageTags(text);
  return withLists(splitMdx(text), { tags, sole }, { tags, sole: sole.filter((other) => other !== id) }) ?? text;
}

/**
 * The page to save after its tags changed: the branch's own text when the change is undone
 * and only the order or line breaks of the lists differ, so it stops counting as a change.
 */
export function settled(text: string, branch: string | undefined): string {
  if (branch === undefined) return text;
  const sorted = (page: string) => {
    const { tags, sole } = pageTags(page);
    return JSON.stringify([tags.toSorted(), sole.toSorted()]);
  };
  const rest = (page: string) => {
    const file = splitMdx(page);
    return joinMdx({ ...file, frontmatter: setField(setField(file.frontmatter, 'tags', []), 'sole', []) });
  };
  return sorted(text) === sorted(branch) && rest(text) === rest(branch) ? branch : text;
}

type Lists = { tags: string[]; sole: string[] };

/** The page with the lists that changed written in, or null when neither did. */
function withLists(page: ReturnType<typeof splitMdx>, before: Lists, after: Lists): string | null {
  let { frontmatter } = page;
  for (const key of ['tags', 'sole'] as const) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) frontmatter = setField(frontmatter, key, after[key]);
  }
  return frontmatter === page.frontmatter ? null : joinMdx({ ...page, frontmatter });
}

/** What the site would refuse about a page's tags, given the tags it will know. */
export function tagProblems(text: string, tags: Tags): string[] {
  const page = pageTags(text);
  return [
    ...page.tags.filter((id) => !has(tags, id)),
    ...page.sole.filter((id) => has(tags, id) && (tags[id].category !== 'role' || !page.tags.includes(id))),
  ];
}

/**
 * The role pages (/designer/ and the others) these tags put a game on without the section
 * that page opens, which stops the site's build. `body` is the page's write-up.
 */
export function missingSections(tags: readonly string[], body: string, schema: Pick<Schema, 'roles' | 'workSections'>): { role: string; section: string }[] {
  const sections = new Set([...body.matchAll(/<Work\s+section=["']([^"']+)["']/g)].map((match) => match[1]));
  return schema.roles
    .filter((role) => role.tags?.some((id) => tags.includes(id)) && !sections.has(role.id))
    .map((role) => ({ role: role.id, section: schema.workSections.find((section) => section.id === role.id)?.label ?? role.label }));
}

/** The same, for a whole page. */
export const pageMissingSections = (text: string, schema: Pick<Schema, 'roles' | 'workSections'>) => missingSections(pageTags(text).tags, splitBody(splitMdx(text).body).text, schema);

/** The role pages no game would be on, which stops the site's build. */
export const emptyRolePages = (pages: string[], schema: Pick<Schema, 'roles'>) => {
  const used = new Set(pages.flatMap((text) => pageTags(text).tags));
  return schema.roles.filter((role) => role.tags && !role.tags.some((id) => used.has(id))).map((role) => role.id);
};

// ── how they show ────────────────────────────────────────────────────────────────────

/** Whether an icon is a file in src/assets/tags/, and not a Font Awesome name. */
export const isLogo = (icon: string | undefined) => Boolean(icon?.includes('.'));
export const logoPath = (icon: string) => `${TAG_LOGOS_DIR}/${icon}`;

/** The file name for a tag's uploaded logo. */
export const logoName = (id: string) => `${slugFrom(id)}.webp`;

/** Its text on a card: under Design and Programming the category's own word goes, so "Level Design" reads "Level". */
export function cardLabel(label: string, category: Schema['categories'][number] | undefined): string {
  const words = label.split(' ');
  if (!category?.dropsWord || words.length < 2) return label;
  if (words.at(-1) === category.label) return words.slice(0, -1).join(' ');
  return words[0] === category.label ? words.slice(1).join(' ') : label;
}

/**
 * The schema with these tags in place of the ones the site was last built with, so a new
 * name or tag shows on every screen right away.
 */
export function withTags(schema: Schema, tags: Tags): Schema {
  const locked = new Map(schema.tags.map((tag) => [tag.id, tag.locked]));
  return {
    ...schema,
    tags: Object.entries(tags)
      .map(([id, { label, category }]) => ({ id, label, category, locked: locked.get(id) }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
    stores: schema.stores.map((store) => (store.tag && has(tags, store.tag) ? { ...store, label: tags[store.tag].label } : store)),
  };
}

export interface TagChange {
  id: string;
  before?: Tag;
  after?: Tag;
}

/** The tags added, changed or removed between two versions, by name. */
export function tagChanges(before: Tags, after: Tags): TagChange[] {
  const same = (a: Tag, b: Tag) => FIELDS.every((field) => (a[field] ?? '') === (b[field] ?? ''));
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .map((id) => ({ id, before: has(before, id) ? before[id] : undefined, after: has(after, id) ? after[id] : undefined }))
    .filter((change) => !(change.before && change.after && same(change.before, change.after)))
    .sort((a, b) => (a.after ?? a.before)!.label.localeCompare((b.after ?? b.before)!.label));
}
