/**
 * Every Font Awesome free icon by name, for picking a tag's. The site draws tags from the
 * same two packages at the same version, solid before brands (src/lib/icons.ts there), so
 * any name listed here works on the site.
 *
 * It's over a megabyte of drawings, so it's only ever imported with import(), when the
 * picker opens.
 */
import * as brands from '@fortawesome/free-brands-svg-icons';
import * as solid from '@fortawesome/free-solid-svg-icons';

export interface Glyph {
  name: string;
  /** Its other names, which only help to find it. */
  aliases: string[];
  viewBox: string;
  d: string;
}

type Definition = { iconName: string; icon: [number, number, (string | number)[], string, string | string[]] };

const isIcon = (value: unknown): value is Definition => typeof value === 'object' && value !== null && 'iconName' in value && Array.isArray((value as Definition).icon);

const byName = new Map<string, Glyph>();
for (const set of [solid, brands]) {
  for (const entry of Object.values(set as Record<string, unknown>)) {
    if (!isIcon(entry) || byName.has(entry.iconName)) continue;
    const [width, height, aliases, , path] = entry.icon;
    byName.set(entry.iconName, {
      name: entry.iconName,
      aliases: aliases.filter((alias): alias is string => typeof alias === 'string'),
      viewBox: `0 0 ${width} ${height}`,
      d: Array.isArray(path) ? path.join(' ') : path,
    });
  }
}

export const glyphs = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
export const glyph = (name: string) => byName.get(name);

/** The icons whose name has every word, the ones starting with the first word first. */
export function findGlyphs(search: string): Glyph[] {
  const words = search.toLowerCase().split(/[\s-]+/).filter(Boolean);
  if (!words.length) return glyphs;
  const found = glyphs.filter((icon) => words.every((word) => icon.name.includes(word) || icon.aliases.some((alias) => alias.includes(word))));
  const starts = (icon: Glyph) => icon.name.startsWith(words[0]);
  return [...found.filter(starts), ...found.filter((icon) => !starts(icon))];
}
