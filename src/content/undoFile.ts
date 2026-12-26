/**
 * One of the site's files without what Claude did to it: a page as undoClaude has it, and a setting
 * value by value. Taking lines out of JSON could leave a comma too many, and the site wouldn't build.
 */
import { undoClaude, type ClaudeEdit, type Kept } from './claude.ts';
import { mergeFile } from './merge.ts';

/** What a JSON file has at a place that a merge named, like "the about.first". */
function settingAt(json: string, place: string): string {
  const value = place.replace(/^the /, '').split('.').reduce<unknown>((at, key) => (typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined), JSON.parse(json));
  return typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value);
}

function undoSetting(path: string, text: string, edits: ClaudeEdit[]): { text: string; kept: Kept[] } {
  const kept: Kept[] = [];
  const undone = edits.reduceRight((now, { before, after }) => {
    const { text, both } = mergeFile(path, after, now, before);
    for (const place of both) kept.push({ claude: settingAt(after, place) || place, now: settingAt(now, place) || place });
    return text;
  }, text);
  return { text: undone, kept };
}

/** A text of the site without what Claude did to it. */
export const undoFile = (path: string, text: string, edits: ClaudeEdit[]) => (path.endsWith('.json') ? undoSetting(path, text, edits) : undoClaude(text, edits));
