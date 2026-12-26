/** The services that sell job posts, each with its key and how much of it to use. Only the Owner sees them. */
import { useEffect, useState } from 'react';
import { ago } from '../content/time.ts';
import { connectService } from '../jobs/api.ts';
import type { Service } from '../jobs/search.ts';
import { sourceName } from '../jobs/stats.ts';
import { Modal } from './Modal.tsx';
import { keys } from './WordList.tsx';

const APIFY = {
  keys: 'https://console.apify.com/settings/integrations',
  label: 'Apify API token',
  how: "The token is for the whole account, so both Apify tools use the same one. It stops working after 90 days, unless you pick another expiration when you create it. It's in",
};
const ABOUT: Record<string, { what: string; site: string; keys: string; label: string; how: string }> = {
  theirstack: { what: 'Jobs from many sites, Indeed and LinkedIn among them. Read every 3 hours. Without a card, it gives 350 jobs a month for free.', site: 'https://theirstack.com', keys: 'https://app.theirstack.com/settings/api-key', label: 'API key', how: 'Its key is in' },
  bebity: { what: 'Every new job at games companies on LinkedIn, through a tool on Apify. Read once a day. A job costs $0.0015.', site: 'https://apify.com/bebity/linkedin-jobs-scraper', ...APIFY },
  fantastic: { what: "The filter's titles at other companies on LinkedIn, through a tool on Apify. Read once a day. A job costs $0.005, and each search $0.01.", site: 'https://apify.com/fantastic-jobs/advanced-linkedin-job-search-api', ...APIFY },
};

/** What it gave this month. The database starts the count again when it's next read. */
const used = ({ used_on, used_month }: Service) => (used_on.slice(0, 7) === new Date().toISOString().slice(0, 7) ? used_month : 0);

function stateOf(service: Service): string {
  if (!service.has_key) return 'Not connected.';
  const count = `${used(service)} of ${service.monthly_limit} jobs used this month.`;
  if (!service.is_on) return `Off. ${count}`;
  if (service.error) return `Not working: ${service.error}. ${count}`;
  return `${service.read_at ? `Last read ${ago(service.read_at)}.` : 'Waiting for the first read.'} ${count}`;
}

type Change = (via: string, part: Partial<Pick<Service, 'is_on' | 'monthly_limit'>>) => void;

export function JobServices({ services, onChange, onConnected }: { services: Service[]; onChange: Change; onConnected: () => void }) {
  const [connecting, setConnecting] = useState<string | null>(null);
  return (
    <>
      <p className="hint">They search for what the filter wants, spread over the month, and stop at the limit. The two on Apify use the same token and share its free $5 a month, which the limits of 1800 and 300 stay under. <a href="#/analytics/jobs">The analytics</a> say which one is worth keeping.</p>
      {services.map((service) => (
        <section key={service.via} className="panel words">
          <h2>{sourceName(service.via)}</h2>
          <p className="hint">
            {ABOUT[service.via]?.what}{' '}
            <a href={ABOUT[service.via]?.site} target="_blank" rel="noreferrer">
              Its page ↗
            </a>
          </p>
          <label className="check-field">
            <input type="checkbox" checked={service.is_on} disabled={!service.has_key} onChange={(event) => onChange(service.via, { is_on: event.target.checked })} />
            Use it
          </label>
          <p className={service.is_on && service.error ? 'error' : 'hint'}>{stateOf(service)}</p>
          <Limit service={service} onChange={onChange} />
          <button type="button" className={service.has_key ? '' : 'primary'} onClick={() => setConnecting(service.via)}>
            {service.has_key ? 'Change the key' : 'Connect'}
          </button>
        </section>
      ))}
      {connecting && <Connect via={connecting} onConnected={onConnected} onClose={() => setConnecting(null)} />}
    </>
  );
}

function Limit({ service, onChange }: { service: Service; onChange: Change }) {
  const [text, setText] = useState(String(service.monthly_limit));
  useEffect(() => setText(String(service.monthly_limit)), [service.monthly_limit]);
  const finish = () => {
    if (!/^\d{1,5}$/.test(text)) return setText(String(service.monthly_limit));
    if (Number(text) !== service.monthly_limit) onChange(service.via, { monthly_limit: Number(text) });
  };
  return (
    <label className="field inline years">
      <span>Most jobs a month</span>
      <input type="number" min={0} max={99999} value={text} onChange={(event) => setText(event.target.value)} onBlur={finish} onKeyDown={keys(finish, () => setText(String(service.monthly_limit)))} />
    </label>
  );
}

function Connect({ via, onConnected, onClose }: { via: string; onConnected: () => void; onClose: () => void }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const about = ABOUT[via];
  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      await connectService(via, key);
      onConnected();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title={`Connect ${sourceName(via)}`} onClose={onClose}>
      <form onSubmit={(event) => (event.preventDefault(), void connect())}>
        <p className="hint">
          Make a free account without a card, so it can never charge. {about?.how}{' '}
          <a href={about?.keys} target="_blank" rel="noreferrer">
            its settings ↗
          </a>
        </p>
        <label className="field">
          <span>{about?.label}</span>
          <input autoFocus type="password" autoComplete="off" required value={key} onChange={(event) => setKey(event.target.value)} />
          <small className="hint">Nobody can read it here afterwards.</small>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !key.trim()}>
            Connect
          </button>
        </div>
      </form>
    </Modal>
  );
}
