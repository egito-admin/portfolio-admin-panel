/** Changes to a list of words to avoid. The same word twice, whatever its capitals, is one word. */
export type WordsChange = (words: string[]) => string[];

const tidy = (word: string) => word.trim().replace(/\s+/g, ' ');
const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
const once = (words: string[]) => words.filter((word, index) => word !== '' && words.findIndex((other) => same(word, other)) === index);

/** The words of a text with one per line, as a list copied from elsewhere has them. */
export const wordsIn = (text: string) => once(text.split('\n').map((line) => tidy(line.replace(/^\s*[-*•]\s+/, ''))));

export const addWords = (added: string[]): WordsChange => (words) => once([...words, ...added.map(tidy)]);
export const removeWord = (word: string): WordsChange => (words) => words.filter((other) => !same(other, word));
/** Writes a word another way, in the same place. Emptied, it goes. */
export const renameWord = (word: string, to: string): WordsChange => (words) => {
  const next = tidy(to);
  // Renamed to one that's already there, only this one stays.
  return words.flatMap((other) => (same(other, word) ? (next ? [next] : []) : next && same(other, next) ? [] : [other]));
};
