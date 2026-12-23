/** The comments on the games' write-ups. They go by game, so a commit doesn't take them away. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { enter } from './channel.ts';
import type { About, Anchor } from './content/anchors.ts';
import { fail, noteOf, notesIn, type Note, type Written } from './notes.ts';
import { supabase } from './supabase.ts';

export interface PostNote extends Note {
  /** What finds its words again, or null when it's about the whole post. */
  anchor: Anchor | null;
}

export async function loadPostNotes(game: string): Promise<{ version: number; notes: PostNote[] }> {
  const { data, error } = await supabase.from('portfolio_notes').select('*').eq('game', game).order('created_at');
  fail('Reading the comments', error);
  return {
    // Posts have no numbered versions. The comments find their own words.
    version: 0,
    notes: (data ?? []).map((row) => ({ ...noteOf(row), anchor: row.words === null ? null : { words: row.words, before: row.words_before, after: row.words_after, place: row.place } })),
  };
}

export async function addPostNote(game: string, { body, color }: Written, on: { replyTo?: string; about?: About | null } = {}): Promise<void> {
  const { replyTo = null, about } = on;
  const { error } = await supabase.from('portfolio_notes').insert({
    game,
    body,
    color,
    reply_to: replyTo,
    ...(about && { quote: about.quote, words: about.anchor.words, words_before: about.anchor.before, words_after: about.anchor.after, place: about.anchor.place }),
  });
  fail('Adding the comment', error);
}

export const postNotes = notesIn('portfolio_notes');

/** How often the comments are read while the channel is down, and nothing tells about them. */
const ASK = 30_000;

/** Calls `read` when a game's comments change, or any game's when none is given. Several changes in a row are read once. */
export function useNotesHeard(read: () => void, game?: string) {
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => void (timer ??= setTimeout(() => ((timer = undefined), latest.current()), 300));
    const seat = enter('posts', { onMessage: (_event, payload) => void ((!game || payload.game === game) && soon()), onUp: soon });
    const asking = setInterval(() => !seat.isUp() && !document.hidden && soon(), ASK);
    return () => {
      clearInterval(asking);
      clearTimeout(timer);
      seat.leave();
    };
  }, [game]);
}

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
