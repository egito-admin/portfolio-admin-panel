/** Asking Claude to draft the applications of one job or several: what to draft, anything to know, and the message for its chat. */
import { useState, type FormEvent } from 'react';
import { useConnection } from '../claude.ts';
import { textLink } from '../content/claude.ts';
import { askDrafts, askedText, DRAFTS, draftWords, type Asked, type Draft } from '../jobs/draft.ts';
import type { ShownJob } from '../jobs/proposals.ts';
import { ConnectDialog } from './ClaudeButton.tsx';
import { AppSwitch, ClaudeFrame } from './ClaudeFrame.tsx';
import { APP_LABEL, sendToClaude, useAppHere, type SendBy } from './ClaudeSend.tsx';

const ALL = Object.keys(DRAFTS) as Draft[];

export function DraftJobs({ jobs, onAsked, onClose }: { jobs: ShownJob[]; onAsked: () => void; onClose: () => void }) {
  const app = useAppHere();
  const isFirst = useConnection().connected === false;
  const [isConnecting, setIsConnecting] = useState(isFirst);
  const [wanted, setWanted] = useState<Draft[]>(ALL);
  const [note, setNote] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [sent, setSent] = useState<{ by: SendBy; asked: Asked } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const drafted = jobs.filter(({ status }) => status !== 'new').length;
  const before = sent ? sent.asked.waiting - jobs.length : 0;
  const name = jobs.length === 1 ? `${jobs[0]!.title} at ${jobs[0]!.company}` : `${jobs.length} jobs`;

  const send = async (by: SendBy) => {
    setIsBusy(true);
    setError(null);
    try {
      await sendToClaude(by, app, async () => {
        const asked = await askDrafts(jobs.map(({ id }) => id), draftWords(wanted, note, drafted > 0));
        setSent({ by, asked });
        onAsked();
        return askedText(jobs.length, asked);
      });
    } catch (failure) {
      setError((failure as Error).message);
    }
    setIsBusy(false);
  };

  if (isConnecting) return <ConnectDialog onClose={() => (isFirst ? onClose() : setIsConnecting(false))} />;
  const text = sent && askedText(jobs.length, sent.asked);
  return (
    <ClaudeFrame id="claude-draft-box" title={`Draft ${name}`} label={`Draft ${name} with Claude`} isShort onClose={onClose}>
      {sent ? (
        <>
          <p>
            <strong>{sent.by === 'copy' ? 'Now paste it in Claude and send it.' : 'Now press send in Claude.'}</strong>
          </p>
          <p>Before that, pick the model and the effort beside its message box. Each application waits in Changes once it's drafted, for you to review.</p>
          {jobs.length > 1 && before > 0 && <p>It also drafts the {before === 1 ? 'one' : before} you asked for before.</p>}
          {jobs.length > 1 && <p className="hint">If the chat stops halfway, send the same message again. Claude goes on with the ones that are left.</p>}
          <p>{sent.by === 'copy' ? 'Need it again?' : "Didn't open?"}</p>
          <div className="row claude-send">
            <button type="button" title="To paste in a chat yourself, in any of Claude's apps" onClick={() => navigator.clipboard.writeText(text!).then(() => (setSent({ ...sent, by: 'copy' }), setError(null)), () => setError('The browser blocked copying. The other button works without it.'))}>
              Copy
            </button>
            <a className="button" href={textLink(app, text!)} target={app === 'web' ? '_blank' : undefined} rel="noreferrer" onClick={() => setSent({ ...sent, by: 'open' })}>
              {APP_LABEL[app]}
            </a>
          </div>
        </>
      ) : (
        <form onSubmit={(event: FormEvent) => (event.preventDefault(), void send('copy'))}>
          <fieldset className="draft-picks">
            <legend>What should Claude draft?</legend>
            {ALL.map((one) => (
              <label key={one}>
                <input type="checkbox" className="tick" checked={wanted.includes(one)} onChange={(event) => setWanted(event.target.checked ? [...wanted, one] : wanted.filter((other) => other !== one))} />
                {DRAFTS[one]}
              </label>
            ))}
          </fieldset>
          <label className="field">
            <span>Anything it should know? (optional)</span>
            <textarea rows={3} maxLength={3500} value={note} onChange={(event) => setNote(event.target.value)} placeholder={jobs.length > 1 ? 'It goes with every job you picked' : 'Like: mention my RPG Maker games'} />
          </label>
          {drafted > 0 && <p className="hint">{jobs.length === 1 ? 'This job has' : drafted === 1 ? 'One of them has' : `${drafted} of them have`} drafts already. Claude keeps those and adds what's missing, unless you say otherwise above.</p>}
          <p className="hint">{jobs.length > 1 ? 'Claude drafts them one after the other, so more jobs use more of your plan. ' : ''}It goes to your own Claude account.</p>
          {error && <p className="error">{error}</p>}
          <div className="row claude-send">
            <button type="submit" className="primary" disabled={isBusy || !wanted.length} title="To paste in a chat yourself, in any of Claude's apps">
              Copy
            </button>
            <button type="button" disabled={isBusy || !wanted.length} title="Opens a new chat with the request typed in" onClick={() => void send('open')}>
              {APP_LABEL[app]}
            </button>
          </div>
        </form>
      )}
      {sent && error && <p className="error">{error}</p>}
      <div className="row claude-foot">
        <button type="button" className="ghost small" onClick={() => (sent ? setSent(null) : setIsConnecting(true))}>
          {sent ? 'Change the request' : 'How to connect Claude'}
        </button>
        <AppSwitch onError={setError} />
      </div>
    </ClaudeFrame>
  );
}
