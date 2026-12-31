/**
 * The comments on the games' write-ups and on the context's files. They go by the game or the
 * file's path, so a commit or a publish doesn't take them away, and find their own words.
 */
import { useCallback, useEffect, useState } from 'react';
import type { About, Anchor } from './content/anchors.ts';
import { useNews } from './news.ts';
import { fail, noteOf, notesIn, type Note, type Written } from './notes.ts';
import { supabase } from './supabase.ts';

export interface PostNote extends Note {
  /** What finds its words again, or null when it's about the whole post. */
  anchor: Anchor | null;
}

/** A new comment, and what it answers or is about. */
export type AddNote = (written: Written, on: { replyTo?: string; about?: About | null }) => Promise<void>;

/** One table of them, whose rows say what they're on in `column`. */
function commentsIn(table: 'portfolio_notes' | 'context_notes', column: 'game' | 'path') {
  return {
    load: async (id: string): Promise<{ version: number; notes: PostNote[] }> => {
      const { data, error } = await supabase.from(table).select('*').eq(column, id).order('created_at');
      fail('Reading the comments', error);
      return {
        // These texts have no numbered versions. The comments find their own words.
        version: 0,
        notes: (data ?? []).map((row) => ({ ...noteOf(row), anchor: row.words === null ? null : { words: row.words, before: row.words_before, after: row.words_after, place: row.place } })),
      };
    },
    add: async (id: string, ...[{ body, color }, { replyTo = null, about }]: [Written, { replyTo?: string | null; about?: About | null }]) => {
      const { error } = await supabase.from(table).insert({
        [column]: id,
        body,
        color,
        reply_to: replyTo,
        ...(about && { quote: about.quote, words: about.anchor.words, words_before: about.anchor.before, words_after: about.anchor.after, place: about.anchor.place }),
      });
      fail('Adding the comment', error);
    },
  };
}

export const { load: loadPostNotes, add: addPostNote } = commentsIn('portfolio_notes', 'game');
export const { load: loadContextNotes, add: addContextNote } = commentsIn('context_notes', 'path');

export const postNotes = notesIn('portfolio_notes');
export const contextNotes = notesIn('context_notes');

/** Calls `read` when a game's comments change, or any game's when none is given. */
export const useNotesHeard = (read: () => void, game?: string) => useNews('notes', read, (about) => !game || about.game === game);

/** How many open comments each game that has any has. Without them, only the numbers are missing. */
export function useNoteCounts(): Record<string, number> {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const read = useCallback(async () => {
    const { data, error } = await supabase.rpc('portfolio_note_counts');
    if (!error) setCounts(data ?? {});
  }, []);
  useEffect(() => void read(), [read]);
  useNotesHeard(read);
  return counts;
}

/** The same for the context's files. */
export async function loadContextNoteCounts(): Promise<Record<string, number>> {
  const { data } = await supabase.from('context_notes').select('path').is('reply_to', null).eq('done', false);
  const counts: Record<string, number> = {};
  for (const { path } of data ?? []) counts[path] = (counts[path] ?? 0) + 1;
  return counts;
}
