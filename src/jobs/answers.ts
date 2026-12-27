/** The answers to a job's form. Claude drafts them, and a person can write any of them until the application is sent. */
import { ApiError } from '../api.ts';
import { supabase } from '../supabase.ts';

export interface Answer {
  id: string;
  question: string;
  answer: string;
  /** What only a person can say. */
  needs_input: string | null;
  /** The most characters the form takes, when it says. */
  max_length: number | null;
  is_required: boolean;
  /** Goes up with each change, so nobody saves over one they haven't seen. */
  version: number;
}
export const ANSWER_COLUMNS = 'id, question, answer, needs_input, max_length, is_required, version';

/** The same ones that keep an application from being accepted (job_accept in egito-backend). */
export const needsYou = ({ answer, needs_input, is_required }: Answer) => needs_input !== null || (is_required && !answer.trim());

/** Saves what a person wrote, which also settles what Claude needed. Refused when someone changed the answer since. */
export async function saveAnswer({ id, version }: Answer, text: string): Promise<void> {
  const { data, error } = await supabase.from('job_answers').update({ answer: text.trim(), needs_input: null }).eq('id', id).eq('version', version).select('id');
  if (error) throw new ApiError(`Saving the answer didn't work: ${error.message}`);
  if (!data.length) throw new ApiError("Someone changed this answer meanwhile, so yours isn't saved yet.");
}
