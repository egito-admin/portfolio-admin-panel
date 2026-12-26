/** The emails about new jobs: who gets them, the account that sends them, and LinkedIn's own. Only the Owner sees them. */
import { useState } from 'react';
import { ago } from '../content/time.ts';
import type { WordsChange } from '../cv/words.ts';
import { connectScript } from '../jobs/api.ts';
import type { Alerts } from '../jobs/search.ts';
import { isSearching, type Quiet, type Times } from '../jobs/times.ts';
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

function linkedInState({ script_url, reads_linkedin, linkedin_read_at, linkedin_error, linkedin_unread }: Alerts): { text: string; isBad: boolean } {
  if (!script_url) return { text: 'Connect the Google account first.', isBad: false };
  if (!reads_linkedin) return { text: "LinkedIn's alerts have to arrive in the account that sends ours.", isBad: false };
  if (linkedin_error) return { text: `Not working: ${linkedin_error}`, isBad: true };
  if (linkedin_unread) return { text: `${linkedin_unread} ${linkedin_unread === 1 ? 'job' : 'jobs'} in the last day's emails couldn't be read.`, isBad: true };
  return { text: linkedin_read_at ? `Last read ${ago(linkedin_read_at)}.` : 'Waiting for the first read.', isBad: false };
}

interface Props {
  alerts: Alerts;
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

export function JobAlerts({ alerts, times, quiet, isOn, onSendTo, onTest, onReadsLinkedIn, onTimes, onSearch, onConnected }: Props) {
  const linkedIn = linkedInState(alerts);
  const [connecting, setConnecting] = useState(false);
  const [timing, setTiming] = useState(false);
  const isBusy = !!times && isSearching(times);
  return (
    <>
      <section className="panel words">
        <h2>Who gets them</h2>
        <p className="hint">Everyone here gets the same email, and sees the other addresses in it. With none, nothing is sent, and the jobs wait.</p>
        <WordList label="Addresses that get the alerts" placeholder="Type an email address and press Enter" words={alerts.send_to} onChange={onSendTo} />
      </section>
      <section className="panel words">
        <h2>Who sends them</h2>
        <p className={alerts.error && !alerts.test_asked_at ? 'error' : 'hint'}>{alertState(alerts)}</p>
        <div className="row">
          <button type="button" className={alerts.script_url ? '' : 'primary'} onClick={() => setConnecting(true)}>
            {alerts.script_url ? 'Connect another account' : 'Connect a Google account'}
          </button>
          <button type="button" disabled={!alerts.script_url || !alerts.send_to.length || !!alerts.test_asked_at} onClick={onTest}>
            Send a test
          </button>
        </div>
      </section>
      <section className="panel words">
        <h2>From LinkedIn</h2>
        <p className="hint">LinkedIn's own alerts go through the same filter, and the good jobs come in the same email. It only sends them daily or weekly.</p>
        <div className="setting">
          <Switch label="Read LinkedIn's job alerts" isOn={alerts.reads_linkedin} disabled={!alerts.script_url} onChange={onReadsLinkedIn} />
          <small className={linkedIn.isBad ? 'error' : ''}>{linkedIn.text}</small>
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
      {connecting && <ConnectAccount onConnected={onConnected} onClose={() => setConnecting(false)} />}
    </>
  );
}

function ConnectAccount({ onConnected, onClose }: { onConnected: () => void; onClose: () => void }) {
  const [address, setAddress] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      await connectScript(address, key);
      onConnected();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title="Connect a Google account" onClose={onClose}>
      <form onSubmit={(event) => (event.preventDefault(), void connect())}>
        <p className="hint">The emails come from the account that has the alert script. The backend's README says how to set it up.</p>
        <label className="field">
          <span>Address of the web app</span>
          <input autoFocus required value={address} placeholder="https://script.google.com/macros/s/…/exec" onChange={(event) => setAddress(event.target.value)} />
        </label>
        <label className="field">
          <span>Its key</span>
          <input type="password" autoComplete="off" required value={key} onChange={(event) => setKey(event.target.value)} />
          <small className="hint">The script writes it when you run "start". Nobody can read it here afterwards.</small>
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
