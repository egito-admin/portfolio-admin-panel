/**
 * What the comments on CVs, on games' write-ups, on form answers and on the context's files have in common.
 * They're rows of the same shape, in a table each, and who can do what is up to the database.
 */
import { claudeFor } from './content/claude.ts';
import type { NoteColor } from './content/colors.ts';
import { supabase } from './supabase.ts';

export interface Note {
  id: string;
  replyTo: string | null;
  body: string;
  /** The words it's about as they were, or null when it's about the whole text, and where they are now. */
  quote: string | null;
  from: number;
  to: number;
  author: string | null;
  /** Claude wrote it, for its author. */
  throughClaude?: boolean;
  createdAt: string;
  edited: boolean;
  done: boolean;
  /** Its background, or null for the plain one. */
  color: NoteColor | null;
}

/** A comment being written. */
export interface Written {
  body: string;
  color: NoteColor | null;
}

export const noteOf = (row: Record<string, unknown>) =>
  ({ id: row.id, replyTo: row.reply_to, body: row.body, quote: row.quote, from: row.from_pos ?? 0, to: row.to_pos ?? 0, author: row.author, throughClaude: row.through_claude, createdAt: row.created_at, edited: row.edited_at !== null, done: row.done, color: row.color }) as Note;

export const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

/** What can be done to a comment that's already there. */
export const notesIn = (table: 'cv_notes' | 'portfolio_notes' | 'job_answer_notes' | 'context_notes') => ({
  edit: async (id: string, { body, color }: Written) => fail('Changing the comment', (await supabase.from(table).update({ body, color }).eq('id', id)).error),
  finish: async (id: string, done: boolean) => fail('Settling the comment', (await supabase.from(table).update({ done }).eq('id', id)).error),
  remove: async (id: string) => fail('Deleting the comment', (await supabase.from(table).delete().eq('id', id)).error),
});

/** Who wrote a comment, as the panel shows them. */
export const writerOf = ({ author, throughClaude }: Note) => (throughClaude ? claudeFor(author) : author);

/** Who is in a comment, its author first, for the circles in the margin. */
export const writersOf = (note: Note, notes: Note[], nameOf: (user: string | null) => string, colorOf: (user: string | null) => string) =>
  [...new Set([note, ...notes.filter((answer) => answer.replyTo === note.id)].map(writerOf))].map((user) => ({ user, name: nameOf(user), color: colorOf(user) }));
