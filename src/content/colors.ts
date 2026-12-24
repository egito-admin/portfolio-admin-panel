/** The colors people and comments can have. */

/** For a person: bright enough to stand out on the panel's dark background, and apart from each other. */
export const PERSON_COLORS = [
  { value: '#ff9f5a', label: 'Orange' },
  { value: '#7ee08a', label: 'Green' },
  { value: '#e58cff', label: 'Purple' },
  { value: '#5ad1e8', label: 'Cyan' },
  { value: '#ffd84d', label: 'Yellow' },
  { value: '#ff8fa3', label: 'Pink' },
  { value: '#8fa8ff', label: 'Blue' },
  { value: '#c3d96b', label: 'Lime' },
] as const;

/** For someone who isn't a member of the panel anymore. */
export const NOBODY_COLOR = '#8a8a8a';

/** For what Claude does, for anyone. Nobody can pick it for themselves. */
export const CLAUDE_COLOR = '#d97757';

/** For a comment's background, by the name the database keeps: dark enough for the panel's text to be read on. */
export const NOTE_COLORS = [
  { value: 'red', label: 'Red', paint: 'oklch(38% 0.1 22)' },
  { value: 'orange', label: 'Orange', paint: 'oklch(39% 0.085 52)' },
  { value: 'yellow', label: 'Yellow', paint: 'oklch(40% 0.08 98)' },
  { value: 'green', label: 'Green', paint: 'oklch(38% 0.08 148)' },
  { value: 'teal', label: 'Teal', paint: 'oklch(38% 0.065 200)' },
  { value: 'blue', label: 'Blue', paint: 'oklch(37% 0.1 258)' },
  { value: 'purple', label: 'Purple', paint: 'oklch(37% 0.11 300)' },
  { value: 'pink', label: 'Pink', paint: 'oklch(39% 0.1 350)' },
] as const;

export type NoteColor = (typeof NOTE_COLORS)[number]['value'];
export const paintOf = (color: NoteColor | null) => NOTE_COLORS.find((item) => item.value === color)?.paint;
