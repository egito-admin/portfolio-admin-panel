/** The emails about new jobs: what gives them stars, who gets them, the account that sends them, and LinkedIn's own. Only the Owner sees them. */
import { useState } from 'react';
import { ago } from '../content/time.ts';
import type { WordsChange } from '../cv/words.ts';
import { connectRater, connectScript } from '../jobs/api.ts';
import type { Alerts, Rater } from '../jobs/search.ts';
import { isSearching, nextRead, type Quiet, type Times } from '../jobs/times.ts';
import { TimesForm, type Runs } from './JobTimes.tsx';
import { Modal } from './Modal.tsx';
import { Switch } from './Switch.tsx';
import { WordList } from './WordList.tsx';

function alertState({ script_url, test_asked_at, sent_at, error }: Alerts): string {
  if (!script_url) return 'No account is connected yet, so nothing is sent.';
  if (test_asked_at) return 'Sending a test…';
  if (error) return `The last email didn't go out: ${error}`;
  return sent_at ? `The last email went out ${ago(sent_at)}.` : 'Connected. Nothing was sent yet.';
}

function raterState({ fire_url, started_at, error }: Rater): string {
  if (!fire_url) return "No Claude task is connected yet, so jobs only get stars when someone asks Claude for them.";
  if (error) return `The last run didn't start: ${error}`;
  return started_at ? `The last run started ${ago(started_at)}.` : "Connected. It runs when there's a job without stars.";
}

function linkedInState({ script_url, reads_linkedin, linkedin_read_at, linkedin_error, linkedin_unread }: Alerts): { text: string; isBad: boolean } {
  if (!script_url) return { text: 'Connect the Google account first.', isBad: false };
  if (!reads_linkedin) return { text: "LinkedIn's alerts have to arrive in the account that sends ours.", isBad: false };
  if (linkedin_error) return { text: `Not working: ${linkedin_error}`, isBad: true };
  if (linkedin_unread) return { text: `${linkedin_unread} ${linkedin_unread === 1 ? 'job' : 'jobs'} in the last day's emails couldn't be read.`, isBad: true };
  return { text: linkedin_read_at ? `Last read ${ago(linkedin_read_at)}.` : 'Waiting for the first read.', isBad: false };
}

interface Props {
  alerts: Alerts;
  rater: Rater;
  /** When LinkedIn's emails are read. */
  times?: Times;
  quiet: Quiet | null;
  isOn: boolean;
  onSendTo: (change: WordsChange) => void;
  onTest: () => void;
  onReadsLinkedIn: (reads: boolean) => void;
  onTimes: (runs: Runs) => void;
  onSearch: () => void;
  onConnected: () => void;
}

export function JobAlerts({ alerts, rater, times, quiet, isOn, onSendTo, onTest, onReadsLinkedIn, onTimes, onSearch, onConnected }: Props) {
  const linkedIn = linkedInState(alerts);
  const [connecting, setConnecting] = useState<'account' | 'task' | null>(null);
  const [timing, setTiming] = useState(false);
  const isBusy = !!times && isSearching(times);
  return (
    <>
      <section className="panel words">
        <h2>Which jobs</h2>
        <p className="hint">Claude rates new jobs a few minutes after they're found, at most once every 2 hours and outside the quiet time. The ones with 4 or 5 stars go out. The stars still wait for a yes on the Changes page.</p>
        <p className={rater.error ? 'error' : 'hint'}>{raterState(rater)}</p>
        <div className="row">
          <button type="button" className={rater.fire_url ? '' : 'primary'} onClick={() => setConnecting('task')}>
            {rater.fire_url ? 'Connect another task' : 'Connect a Claude task'}
          </button>
        </div>
      </section>
      <section className="panel words">
        <h2>Who gets them</h2>
        <p className="hint">Everyone here gets the same email, and sees the other addresses in it. With none, nothing is sent, and the jobs wait.</p>
        <WordList label="Addresses that get the alerts" placeholder="Type an email address and press Enter" words={alerts.send_to} onChange={onSendTo} />
      </section>
      <section className="panel words">
        <h2>Who sends them</h2>
        <p className={alerts.error && !alerts.test_asked_at ? 'error' : 'hint'}>{alertState(alerts)}</p>
        <div className="row">
          <button type="button" className={alerts.script_url ? '' : 'primary'} onClick={() => setConnecting('account')}>
            {alerts.script_url ? 'Connect another account' : 'Connect a Google account'}
          </button>
          <button type="button" disabled={!alerts.script_url || !alerts.send_to.length || !!alerts.test_asked_at} onClick={onTest}>
            Send a test
          </button>
        </div>
      </section>
      <section className="panel words">
        <h2>From LinkedIn</h2>
        <p className="hint">The jobs in LinkedIn's own alerts go through the same filter and get stars like the others. It only sends them daily or weekly.</p>
        <div className="setting">
          <Switch label="Read LinkedIn's job alerts" isOn={alerts.reads_linkedin} disabled={!alerts.script_url} onChange={onReadsLinkedIn} />
          <small className={linkedIn.isBad ? 'error' : ''}>{linkedIn.text}</small>
          {isOn && alerts.reads_linkedin && times?.next_at && <small>Next read: {nextRead(times)}</small>}
        </div>
        {times && alerts.reads_linkedin && (
          <div className="row">
            <button type="button" disabled={!isOn || isBusy || !alerts.script_url} onClick={onSearch}>
              {isBusy ? 'Searching…' : 'Search now'}
            </button>
            <button type="button" onClick={() => setTiming(true)}>
              Times
            </button>
          </div>
        )}
      </section>
      {timing && times && <TimesForm title="When LinkedIn's emails are read" times={times} quiet={quiet} onSave={onTimes} onClose={() => setTiming(false)} />}
      {connecting === 'account' && (
        <Connect
          title="Connect a Google account"
          hint="The emails come from the account that has the alert script. The backend's README says how to set it up."
          address={{ label: 'Address of the web app', placeholder: 'https://script.google.com/macros/s/…/exec' }}
          secret={{ label: 'Its key', hint: 'The script writes it when you run "start". Nobody can read it here afterwards.' }}
          connect={connectScript}
          onConnected={onConnected}
          onClose={() => setConnecting(null)}
        />
      )}
      {connecting === 'task' && (
        <Connect
          title="Connect a Claude task"
          hint="On claude.ai/code/routines, edit the task and add an API trigger. It uses your Claude plan each time it runs."
          address={{ label: 'Fire URL', placeholder: 'https://api.anthropic.com/v1/claude_code/routines/trig_…/fire' }}
          secret={{ label: 'Token', hint: 'Claude shows it once, when you generate it. Nobody can read it here afterwards.' }}
          connect={connectRater}
          onConnected={onConnected}
          onClose={() => setConnecting(null)}
        />
      )}
    </>
  );
}

interface ConnectProps {
  title: string;
  hint: string;
  address: { label: string; placeholder: string };
  secret: { label: string; hint: string };
  connect: (address: string, secret: string) => Promise<void>;
  onConnected: () => void;
  onClose: () => void;
}

/** Takes an address and the secret that goes with it. */
function Connect({ title, hint, address: at, secret, connect: save, onConnected, onClose }: ConnectProps) {
  const [address, setAddress] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      await save(address, key);
      onConnected();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={(event) => (event.preventDefault(), void connect())}>
        <p className="hint">{hint}</p>
        <label className="field">
          <span>{at.label}</span>
          <input autoFocus required value={address} placeholder={at.placeholder} onChange={(event) => setAddress(event.target.value)} />
        </label>
        <label className="field">
          <span>{secret.label}</span>
          <input type="password" autoComplete="off" required value={key} onChange={(event) => setKey(event.target.value)} />
          <small className="hint">{secret.hint}</small>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !address.trim() || !key.trim()}>
            Connect
          </button>
        </div>
      </form>
    </Modal>
  );
}
