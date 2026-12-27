/** Asking Claude for the stars of many jobs at once: the button beside the piles, and the box that asks how many. */
import { useId, useState, type FormEvent } from 'react';
import { useConnection } from '../claude.ts';
import { rateText, textLink } from '../content/claude.ts';
import { ConnectDialog } from './ClaudeButton.tsx';
import { AppSwitch, ClaudeFrame } from './ClaudeFrame.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { APP_LABEL, useAppHere, type SendBy } from './ClaudeSend.tsx';

/** A chat that reads more posts than this gets long, so it's what's asked for unless someone says otherwise. */
const USUAL = 50;

export function RateJobs({ unrated }: { /** How many jobs have no stars, or null until that's known. */ unrated: number | null }) {
  const [step, setStep] = useState<'ask' | 'connect' | null>(null);
  const isFirst = useConnection().connected === false;
  return (
    <>
      <button
        type="button"
        className="claude-button"
        disabled={!unrated}
        title={unrated === 0 ? 'Every job has its stars' : isFirst ? 'Connect your Claude account, so it can rate the jobs for you' : 'Claude reads the posts of the jobs without stars and says how well each one fits'}
        onClick={() => setStep(isFirst ? 'connect' : 'ask')}
      >
        <ClaudeIcon />
        Rate ★ with Claude
      </button>
      {step === 'connect' && <ConnectDialog onClose={() => setStep(null)} />}
      {step === 'ask' && unrated !== null && <RateBox unrated={unrated} onClose={() => setStep(null)} onConnect={() => setStep('connect')} />}
    </>
  );
}

function RateBox({ unrated, onClose, onConnect }: { unrated: number; onClose: () => void; onConnect: () => void }) {
  const app = useAppHere();
  const field = useId();
  const [typed, setTyped] = useState(String(Math.min(USUAL, unrated)));
  const [sent, setSent] = useState<SendBy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const many = Number(typed);
  const canSend = Number.isInteger(many) && many > 0;
  const text = rateText(many, unrated);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => (setSent('copy'), setError(null)),
      () => setError('The browser blocked copying. The other button works without it.'),
    );
  const buttons = (
    <>
      <button type="submit" className={sent ? '' : 'primary'} disabled={!canSend} title="To paste in a chat yourself, in any of Claude's apps">
        Copy
      </button>
      {canSend ? (
        <a className="button" href={textLink(app, text)} target={app === 'web' ? '_blank' : undefined} rel="noreferrer" title="Opens a new chat with the request typed in" onClick={() => setSent('open')}>
          {APP_LABEL[app]}
        </a>
      ) : (
        <button type="button" disabled>
          {APP_LABEL[app]}
        </button>
      )}
    </>
  );
  return (
    <ClaudeFrame id="claude-rate-box" title="Rate jobs" label="Rate jobs with Claude" isShort onClose={onClose}>
      <form onSubmit={(event: FormEvent) => (event.preventDefault(), void copy())}>
        {sent ? (
          <>
            <p>
              <strong>{sent === 'copy' ? 'Now paste it in Claude and send it.' : 'Now press send in Claude.'}</strong>
            </p>
            <p>Before that, pick the model and the effort beside its message box. The stars show up here as Claude saves them, and wait in Changes for you to approve.</p>
            <p>{sent === 'copy' ? 'Need it again?' : "Didn't open?"}</p>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor={field}>How many jobs?</label>
              <div className="row rate-many">
                <input id={field} type="number" inputMode="numeric" autoFocus min={1} max={unrated} required value={typed} onChange={(event) => setTyped(event.target.value)} />
                <button type="button" disabled={many === unrated} onClick={() => setTyped(String(unrated))}>
                  All {unrated}
                </button>
              </div>
            </div>
            <p className="hint">Claude reads each post, your favorites first and then the newest, so more jobs use more of your plan. It goes to your own Claude account.</p>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <div className="row claude-send">{buttons}</div>
        <div className="row claude-foot">
          {sent ? (
            <button type="button" className="ghost small" onClick={() => setSent(null)}>
              Change the number
            </button>
          ) : (
            <button type="button" className="ghost small" onClick={onConnect}>
              How to connect Claude
            </button>
          )}
          <AppSwitch onError={setError} />
        </div>
      </form>
    </ClaudeFrame>
  );
}
