/** Whose link a visit to the portfolio came from: the jobs with a CV or a letter, by the ID in its links (cv/jobLinks.ts). */
import { ApiError } from '../api.ts';
import { linkId } from '../cv/jobLinks.ts';
import { supabase } from '../supabase.ts';

/** More at once would make the address of the request too long. */
const AT_ONCE = 100;

/** Each as "Title at Company". */
export async function loadLinkedJobs(): Promise<Map<string, string>> {
  const read = async <T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const { data, error } = await query;
    if (error) throw new ApiError(`Reading which jobs the links are for: ${error.message}`);
    return data as T[];
  };
  const ids = [...new Set((await read<{ job_id: string }>(supabase.from('job_documents').select('job_id'))).map(({ job_id }) => job_id))];
  const parts = Array.from({ length: Math.ceil(ids.length / AT_ONCE) }, (_, index) => ids.slice(index * AT_ONCE, (index + 1) * AT_ONCE));
  const jobs = (await Promise.all(parts.map((part) => read<{ id: string; title: string; company: string }>(supabase.from('job_facts').select('id, title, company').in('id', part))))).flat();
  return new Map(jobs.map(({ id, title, company }) => [linkId(id), `${title} at ${company}`]));
}
