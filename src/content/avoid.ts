/**
 * Words to avoid, in a text the panel holds: where each one is, so it can be marked and gone
 * to. Which words those are comes from the portfolio function (useWords.ts), since only the
 * Owner and Admins can read the lists.
 */

/** A word to avoid that's in a file about to be committed. The portfolio function says so (its words.ts). */
export interface FoundWord {
  path: string;
  /** The company that leaves the word out, which only asks for a look. Null for a private name, which stops the commit. */
  company: string | null;
  /** As the file has it, without the Markdown and the line breaks inside of it. */
  text: string;
  /** True when it's in the file's name, which is public too. */
  inName: boolean;
}

/** The companies that leave out any of the words found, each once. */
export const companiesOf = (words: FoundWord[]) => [...new Set(words.flatMap(({ company }) => company ?? []))];

/** What can stand between two words of a name: spaces, a hyphen, Markdown's marks or a line break. */
const BETWEEN = '(?:[\\s*_~\\\\-]|<br\\s*/?>)';

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Finds a word or a phrase, not a part of a longer word. A name counts however it's put
 * together: "Moon Farm" is also "moon-farm", "**Moon** Farm" and "MoonFarm". The portfolio
 * function has the same pattern in its words.ts, and has the last say on what's committed.
 */
export function wordPattern(word: string): RegExp {
  const parts = word.split(new RegExp(BETWEEN + '+')).filter(Boolean);
  if (!parts.length) return /(?!)/gu;
  // A letter can't go on in more letters, or a digit in more digits, but "moon-farm2" is still the name.
  const edge = (character: string) => (/\p{N}/u.test(character) ? '\\p{N}' : '\\p{L}');
  const inner = parts.map((part) => escape(part).replace(/['\u2019]/g, "['\u2019]")).join(BETWEEN + '*');
  return new RegExp(`(?<!${edge([...parts[0]][0])})${inner}(?!${edge([...parts.at(-1)!].at(-1)!)})`, 'giu');
}

/** Whether a text is about a company: it has its name, or another way it's written. */
export const mentions = (text: string, { name, aliases }: { name: string; aliases: string[] }) => [name, ...aliases].some((called) => text.search(wordPattern(called)) >= 0);

/** Every place one word has in a text. */
export const placesOf = (text: string, word: string) => [...text.matchAll(wordPattern(word))].map((match) => ({ from: match.index, to: match.index + match[0].length }));

/** A field's text, lists and groups included. The bar keeps the end of one from reading on into the next. */
const textOf = (value: unknown): string => (value && typeof value === 'object' ? Object.values(value).map(textOf).join(' | ') : String(value ?? ''));

/** Which of a game's fields have the word, and how many times its write-up does. */
export function whereIs(word: string, fields: Record<string, unknown>, body: string): { fields: string[]; inBody: number } {
  return { fields: Object.keys(fields).filter((key) => placesOf(textOf(fields[key]), word).length > 0), inBody: placesOf(body, word).length };
}
