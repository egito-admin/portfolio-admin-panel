/** What Claude and people changed in a document of the library since it was published last, like on a job's application (JobSteps.tsx). */
import { useEffect, useState } from 'react';
import { useRequests } from '../claude.ts';
import { loadHandEdits } from '../cv/edits.ts';
import { changesTo, type HandEdit } from '../jobs/application.ts';
import { useRevert } from '../useRevert.tsx';
import { useWorkspace } from '../workspace.tsx';
import { useClaudeWorksOn } from './ClaudeBar.tsx';
import { JobSteps } from './JobSteps.tsx';

export function DocumentSteps({ id, name, onReverted }: { id: string; name: string; onReverted?: () => void }) {
  const requests = useRequests();
  const version = useWorkspace().cvEdits.find((edit) => edit.id === id)?.version;
  const reverting = useRevert();
  const isWorking = useClaudeWorksOn([{ documentId: id }]);
  const [edits, setEdits] = useState<HandEdit[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    loadHandEdits(id).then((found) => here && (setEdits(found), setError(null)), (failure: Error) => here && setError(failure.message));
    return () => {
      here = false;
    };
  }, [id, version]);
  const problem = reverting.error ?? error;
  return (
    <>
      {reverting.dialog}
      <JobSteps steps={changesTo({ requests, edits }, id)} name={name} isBusy={reverting.busy || isWorking} onRevert={({ action }) => void reverting.revert([action]).then(onReverted).catch(() => {})} />
      {problem && <p className="error">{problem}</p>}
    </>
  );
}
