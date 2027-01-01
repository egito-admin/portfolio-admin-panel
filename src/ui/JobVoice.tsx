/** For a document someone changed by hand and who isn't the Owner: checking how it sounds, and that request while it's on its way. Its answer is over the text and on the Changes page. */
import { useAuth } from '../auth.tsx';
import { ask as askAbout, useRequests } from '../claude.ts';
import { isClosed, standingOf } from '../content/claude.ts';
import { isSaid, isUnchecked, type Work } from '../jobs/application.ts';
import type { JobDocument } from '../jobs/proposals.ts';
import { useWho } from '../useWho.ts';
import { useNow } from './ClaudeBar.tsx';
import { JobAsk, VoiceCheck } from './JobAsk.tsx';

export function DocumentCheck({ document: { id, isSent }, name, work, onChanged }: { document: JobDocument; name: string; work: Work; onChanged: () => Promise<void> }) {
  const { role } = useAuth();
  const { me } = useWho();
  /** A request about a CV or a letter isn't one of the job's. */
  const requests = useRequests();
  const now = useNow();
  const request = requests.find((one) => one.documentId === id && !one.stoppedAt && !isClosed(one) && !isSaid(one, standingOf(one, now)));
  if (request) return <JobAsk request={request} now={now} onDone={onChanged} />;
  if (isSent || role !== 'admin' || !isUnchecked(work.edits, id, me)) return null;
  return <VoiceCheck name={`the ${name}`} make={(words) => saveCheck(id, words)} onAsked={onChanged} />;
}

/** Asks about a CV or a letter, which goes by its document and not by the job. */
async function saveCheck(documentId: string, words: string): Promise<string> {
  const id = crypto.randomUUID();
  await askAbout(id, { documentId }, words, []);
  return id;
}
