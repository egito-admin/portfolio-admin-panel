/**
 * The ID of its job in every link to the portfolio that a job's CV or letter has, so a visit says which
 * application it came from. It's put there when the PDF is made or the words are read, whatever the text or
 * its layout wrote, so no link is left without it. Whoever gets the link can see the ID, so it says nothing
 * by itself: only the panel knows whose it is (jobs/visits.ts).
 */
import { REPO } from '../config.ts';
import type { CvDocument, Purpose } from './api.ts';

export interface JobLink {
  /** The job's ID in links. */
  id: string;
  /** What has the link, for one that doesn't say. */
  sent: Purpose;
}

/** The first part of the job's own ID, which is random. */
export const linkId = (job: string) => job.slice(0, 8);
export const jobLinkOf = ({ job, purpose }: Pick<CvDocument, 'job' | 'purpose'>): JobLink | null => (job === null ? null : { id: linkId(job), sent: purpose });

const SITE = REPO.split('/')[1]!.replaceAll('.', String.raw`\.`);

/** `text` with the ID in each link to the portfolio, a bare address too. */
export function withJob(text: string, { id, sent }: JobLink): string {
  return text.replace(new RegExp(String.raw`(?<![\w@./-])(?:https?://)?(?:www\.)?${SITE}(?![\w-]|\.\w)[^\s<>()[\]"']*`, 'gi'), (found) => {
    const link = found.replace(/[.,;:!?*]+$/, '');
    if (link.includes('utm_campaign=')) return found;
    const [address, ...section] = link.split('#');
    const full = address!.replace(/^(?!https?:\/\/)/i, 'https://');
    const tags = [...(full.includes('utm_source=') ? [] : [`utm_source=${sent}`]), `utm_campaign=${id}`].join('&');
    return `${full}${full.includes('?') ? '&' : '?'}${[tags, ...section].join('#')}${found.slice(link.length)}`;
  });
}

/** A letter's words as they go out. In the panel its text stays as it was written. */
export function asSent(letter: Pick<CvDocument, 'job' | 'purpose'>, words: string): string {
  const link = jobLinkOf(letter);
  return link ? withJob(words, link) : words;
}

/** What Typst compiles in place of a job's CV or letter: the same, with the ID in its links. It reads `job` and `sent` from sys.inputs. */
export const LINKED = '/.job-links.typ';
export const LINKED_SOURCE = String.raw`#let linked(to) = {
  let (address, ..section) = to.split("#")
  let tags = ("utm_campaign=" + sys.inputs.job,)
  if not address.contains("utm_source=") { tags.insert(0, "utm_source=" + sys.inputs.sent) }
  address + if address.contains("?") { "&" } else { "?" } + tags.join("&") + section.map(name => "#" + name).join()
}
#show link: it => {
  let to = it.dest
  if type(to) == str and to.contains(regex("(?i)^https?://(www\\.)?${SITE.replaceAll('\\', '\\\\')}([/?#]|$)")) and not to.contains("utm_campaign=") { link(linked(to), it.body) } else { it }
}
#include "main.typ"
`;
