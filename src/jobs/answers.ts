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

/** An answer as it is now, or null once it's deleted. */
export async function loadAnswer(id: string): Promise<Pick<Answer, 'id' | 'answer' | 'version'> | null> {
  const { data, error } = await supabase.from('job_answers').select('id, answer, version').eq('id', id).maybeSingle();
  if (error) throw new ApiError(`Reading the answer didn't work: ${error.message}`);
  return data;
}

/** Saves what a person wrote, which also settles what Claude needed. */
export const saveAnswer = (answer: Answer, text: string) => change(answer, { answer: text.trim(), needs_input: null });
/** Puts back what it said before Claude. */
export const restoreAnswer = (answer: Pick<Answer, 'id' | 'version'>, text: string) => change(answer, { answer: text });

/** Refused when someone changed the answer since. */
async function change({ id, version }: Pick<Answer, 'id' | 'version'>, values: Partial<Answer>): Promise<void> {
  const { data, error } = await supabase.from('job_answers').update(values).eq('id', id).eq('version', version).select('id');
  if (error) throw new ApiError(`Saving the answer didn't work: ${error.message}`);
  if (!data.length) throw new ApiError("Someone changed this answer meanwhile, so yours isn't saved yet.");
}
