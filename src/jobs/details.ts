/**
 * What every form asks for, like an email and a phone number, ready to copy. It's kept in the database and
 * never in this code, which is public. One text with a line for each, so changing it takes no form of its own.
 */
import { ApiError } from '../api.ts';
import { supabase } from '../supabase.ts';

/** The name goes up to the first colon, since a link has one too. A line without a name is its own. */
export const detailsIn = (text: string): { name: string; value: string }[] =>
  text.split('\n').flatMap((line) => {
    const [, name = '', value = line] = /^([^:]*[^:\s])\s*:(?!\/\/)\s*(.*)$/.exec(line.trim()) ?? [];
    return value.trim() ? [{ name, value: value.trim() }] : [];
  });

export async function loadDetails(): Promise<string> {
  const { data, error } = await supabase.from('job_search').select('details').single();
  if (error) throw new ApiError(`Reading your details: ${error.message}`);
  return (data as { details: string }).details;
}

export async function saveDetails(details: string): Promise<void> {
  const { error } = await supabase.from('job_search').update({ details: details.trim() }).eq('id', true);
  if (error) throw new ApiError(`Saving your details: ${error.message}`);
}
