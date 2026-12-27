/** Asking Claude for a message about an application: a follow-up, or a note to someone there. It waits in Changes, and a person sends it. */
import { useState } from 'react';
import { useConnection } from '../claude.ts';
import { messageText } from '../content/claude.ts';
import type { Contact, Job } from '../jobs/stats.ts';
import { ConnectDialog } from './ClaudeButton.tsx';
import { AppSwitch, ClaudeFrame } from './ClaudeFrame.tsx';
import { type SendBy } from './ClaudeSend.tsx';
import { TextSend } from './TextSend.tsx';

export function WriteWithClaude({ job, to, onClose }: { job: Job; /** Null for a follow-up to the company. */ to: Contact | null; onClose: () => void }) {
  const isFirst = useConnection().connected === false;
  const [isConnecting, setIsConnecting] = useState(isFirst);
  const [sent, setSent] = useState<SendBy | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (isConnecting) return <ConnectDialog onClose={() => (isFirst ? onClose() : setIsConnecting(false))} />;
  const title = to ? `Note to ${to.name}` : 'Follow-up';
  return (
    <ClaudeFrame id="claude-write-box" title={title} label={`${title}, with Claude`} isShort onClose={onClose}>
      {sent && (
        <p>
          <strong>{sent === 'copy' ? 'Now paste it in Claude and send it.' : 'Now press send in Claude.'}</strong>
        </p>
      )}
      <p>
        Claude reads the post, what was sent to {job.company} and what happened since, and writes {to ? 'a short note' : 'a short follow-up'}. It shows up in the job's window and waits in Changes. You copy it and send it yourself.
      </p>
      {!sent && <p className="hint">It goes to your own Claude account.</p>}
      {error && <p className="error">{error}</p>}
      <TextSend text={messageText(job.id, to)} isSent={sent !== null} onSent={(by) => (setSent(by), setError(null))} onError={setError} />
      <div className="row claude-foot">
        <button type="button" className="ghost small" onClick={() => setIsConnecting(true)}>
          How to connect Claude
        </button>
        <AppSwitch onError={setError} />
      </div>
    </ClaudeFrame>
  );
}
