/** The job sites with a feed, and the services that sell job posts with their keys and limits. Only the Owner sees them. */
import { useState } from 'react';
import { faPlug } from '@fortawesome/free-solid-svg-icons/faPlug';
import { orderBy } from '../content/order.ts';
import { ago } from '../content/time.ts';
import { connectService } from '../jobs/api.ts';
import { usedNow, type Service } from '../jobs/search.ts';
import { sourceName } from '../jobs/stats.ts';
import { isDaily, isSearching, nextRead, timesProblem, type Quiet, type Times } from '../jobs/times.ts';
import { TimeFields, type Runs } from './JobTimes.tsx';
import { Cells, ListRow, ListTable, type Column, type Sort } from './ListTable.tsx';
import { useMenu, type MenuItem } from './Menu.tsx';
import { Modal } from './Modal.tsx';
import { Icon } from './Sidebar.tsx';
import { Switch } from './Switch.tsx';

interface About {
  what: string;
  /** What it costs, and how much of it is free. */
  cost: string;
  site: string;
  /** Where its key is made. A site's feed needs none. */
  keys?: string;
  label?: string;
  how?: string;
}
const APIFY = {
  keys: 'https://console.apify.com/settings/integrations',
  label: 'Apify API token',
  how: 'One token is for the whole Apify account, so all of its tools use it. It stops working after 90 days, unless you pick another expiration when you create it.',
};
const ABOUT: Record<string, About> = {
  bebity: { what: 'Jobs at games companies on LinkedIn. Keep it off while LinkedIn ignores its industry filter', cost: 'A job costs $0.0015. It shares the $5 a month that Apify gives for free with Fantastic Jobs and Reddit, which use all of it.', site: 'https://apify.com/bebity/linkedin-jobs-scraper', ...APIFY },
  fantastic: { what: 'New jobs at games companies on LinkedIn, once a day', cost: 'A job costs $0.005, and each of its two searches a day $0.01. A limit of 600 leaves room for Reddit in the $5 a month that Apify gives for free, with LinkedIn Jobs Scraper off and few searches by hand.', site: 'https://apify.com/fantastic-jobs/advanced-linkedin-job-search-api', ...APIFY },
  gamejobs: { what: 'New jobs at games companies everywhere, every hour', cost: 'Its feed is free.', site: 'https://gamejobs.co' },
  gamesjobsindex: { what: 'Every open job at about 1,600 games studios, once a day. Only the start of each post is read', cost: "Its file is free. Its owner agreed to one read a day at a random time, so you can't search it by hand.", site: 'https://gamesjobsindex.com' },
  reddit: { what: 'Posts that hire or pay in r/gameDevClassifieds and r/gameDevJobs, once a day', cost: 'A post costs $0.00115, also the ones that offer work, and each search $0.003. A limit of 1000 is $1.25 a month at most, from the $5 that Apify gives for free.', site: 'https://apify.com/automation-lab/reddit-scraper', ...APIFY },
  remotegamejobs: { what: 'Remote jobs in games, every hour', cost: 'Its feed is free.', site: 'https://remotegamejobs.com' },
  workwithindies: { what: "Jobs at indie studios, twice a day. Only the feed's short text is read, because the site doesn't let scripts read its posts", cost: 'Its feed is free.', site: 'https://www.workwithindies.com' },
  theirstack: { what: 'Many sites, Indeed and LinkedIn among them, every 3 hours', cost: 'It gives 350 jobs a month for free.', site: 'https://theirstack.com', keys: 'https://app.theirstack.com/settings/api-key', label: 'API key' },
};

function stateOf(service: Service, times: Times | undefined): { text: string; look: string } {
  const { has_key, is_on, error, read_at } = service;
  if (!has_key) return { text: 'Not connected', look: '' };
  if (!is_on) return { text: 'Off', look: '' };
  if (times && isSearching(times, service)) return { text: 'Searching…', look: 'info' };
  if (error) return { text: 'Not working', look: 'warn' };
  return read_at ? { text: 'Working', look: 'good' } : { text: 'Waiting for the first read', look: 'info' };
}

type Change = (via: string, part: Partial<Pick<Service, 'is_on' | 'monthly_limit'>>) => void;
type SortBy = 'name' | 'used' | 'read';

interface Props {
  services: Service[];
  times: Times[];
  quiet: Quiet | null;
  onChange: Change;
  onTimes: (via: string, runs: Runs) => void;
  onConnected: () => void;
  /** Null while the search is paused. */
  onSearch: ((via: string) => void) | null;
}

export function JobServices({ services, times, quiet, onChange, onTimes, onConnected, onSearch }: Props) {
  const timesOf = (via: string) => times.find((one) => one.via === via);
  const [menu, menuOf] = useMenu();
  const [opened, setOpened] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort<SortBy>>({ by: 'name', down: false });
  const valueOf: Record<SortBy, (service: Service) => string | null> = { name: ({ via }) => sourceName(via), used: (service) => String(usedNow(service)).padStart(6, '0'), read: ({ read_at }) => read_at };
  const columns: Column<Service, SortBy>[] = [
    {
      label: 'Used this month',
      sort: 'used',
      isNewestFirst: true,
      show: (service) =>
        service.monthly_limit === null ? (
          <small>{usedNow(service)} jobs, with no limit</small>
        ) : service.has_key ? (
          <>
            <progress aria-label={`Used by ${sourceName(service.via)}`} max={service.monthly_limit || 1} value={usedNow(service)} />
            <small>
              {usedNow(service)} of {service.monthly_limit} jobs
            </small>
          </>
        ) : (
          <span className="none">Nothing</span>
        ),
    },
    {
      label: 'Last read',
      sort: 'read',
      isNewestFirst: true,
      show: ({ via, read_at, is_on, has_key }) => {
        const own = timesOf(via);
        const next = onSearch && is_on && has_key && own && nextRead(own);
        return (
          <>
            {read_at ? ago(read_at) : <span className="none">Not yet</span>}
            {next && <small className="next-read">Next: {next}</small>}
          </>
        );
      },
    },
    {
      label: 'On',
      show: ({ via, has_key, is_on }) =>
        has_key ? (
          <Switch label={`Use ${sourceName(via)}`} isLabelHidden isOn={is_on} onChange={(isOn) => onChange(via, { is_on: isOn })} />
        ) : (
          <button type="button" className="primary small" aria-label={`Connect ${sourceName(via)}`} onClick={() => setOpened(via)}>
            Connect
          </button>
        ),
    },
  ];
  const itemsOf = ({ via, has_key, is_on, monthly_limit }: Service) => (): MenuItem[] => [
    ...(onSearch && has_key && is_on && !timesOf(via)?.is_limited ? [{ label: 'Search now', run: () => onSearch(via) }] : []),
    { label: monthly_limit === null ? 'Times' : has_key ? 'Times, limit and key' : 'Connect', run: () => setOpened(via) },
    null,
    { label: 'Go to its page ↗', run: () => void window.open(ABOUT[via]?.site, '_blank', 'noopener') },
    ...(ABOUT[via]?.keys ? [{ label: 'Where its key is ↗', run: () => void window.open(ABOUT[via]?.keys, '_blank', 'noopener') }] : []),
  ];
  const open = services.find(({ via }) => via === opened);
  return (
    <>
      {menu}
      <ListTable headings={[{ label: 'Service', sort: 'name' }, ...columns]} sort={sort} onSort={setSort}>
        {orderBy(services, sort.down, valueOf[sort.by]).map((service) => {
          const { text, look } = stateOf(service, timesOf(service.via));
          return (
            <ListRow
              key={service.via}
              icon={<Icon of={faPlug} />}
              name={
                <>
                  <button type="button" className="list-open" onClick={() => setOpened(service.via)}>
                    {sourceName(service.via)}
                  </button>
                  <small>{ABOUT[service.via]?.what}</small>
                </>
              }
              badges={[
                <span key="state" className={`badge ${look}`}>
                  {text}
                </span>,
              ]}
              menuFor={sourceName(service.via)}
              onMenu={menuOf(sourceName(service.via), itemsOf(service))}
            >
              <Cells item={service} columns={columns} />
            </ListRow>
          );
        })}
      </ListTable>
      {open && <ServiceForm service={open} times={timesOf(open.via)} quiet={quiet} onChange={onChange} onTimes={onTimes} onConnected={onConnected} onClose={() => setOpened(null)} />}
    </>
  );
}

/** Its times, and the limit and the key of one that has them. The key can't be read back, so an empty one stays as it was. */
function ServiceForm({ service: { via, has_key, is_on, monthly_limit, error: problem }, times, quiet, onChange, onTimes, onConnected, onClose }: { service: Service; times?: Times; quiet: Quiet | null; onChange: Change; onTimes: Props['onTimes']; onConnected: () => void; onClose: () => void }) {
  const [key, setKey] = useState('');
  const isFree = monthly_limit === null;
  const [limit, setLimit] = useState(String(monthly_limit ?? ''));
  const [runs, setRuns] = useState<Runs>({ first_run: times?.first_run ?? null, last_run: times && !isDaily(times) ? times.last_run : null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const about = ABOUT[via];
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (key.trim()) {
        await connectService(via, key);
        onConnected();
      }
      if (!isFree && Number(limit) !== monthly_limit) onChange(via, { monthly_limit: Number(limit) });
      if (times && (runs.first_run !== times.first_run || (!isDaily(times) && runs.last_run !== times.last_run))) onTimes(via, runs);
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title={has_key ? sourceName(via) : `Connect ${sourceName(via)}`} onClose={onClose}>
      <form onSubmit={(event) => (event.preventDefault(), void save())}>
        <p className="hint">{isFree ? about?.cost : `${about?.cost} Without a card on the account, it can never charge.`}</p>
        {is_on && problem && <p className="error">Not working: {problem}</p>}
        {times && <TimeFields times={times} quiet={quiet} runs={runs} onChange={setRuns} />}
        {!isFree && (
          <>
            <label className="field">
              <span>Most jobs a month</span>
              <input type="number" required min={0} max={99999} step={1} value={limit} onChange={(event) => setLimit(event.target.value)} />
              <small>They're spread over the days of the month.</small>
            </label>
            <label className="field">
              <span>{has_key ? `New ${about?.label}` : about?.label}</span>
              <input autoFocus={!has_key} type="password" autoComplete="off" required={!has_key} value={key} placeholder={has_key ? 'Leave it empty to keep the one it has' : ''} onChange={(event) => setKey(event.target.value)} />
              <small>{[about?.how, 'Nobody can read it here afterwards.'].filter(Boolean).join(' ')}</small>
            </label>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          {about?.keys && (
            <a className="button aside" href={about.keys} target="_blank" rel="noreferrer">
              Get the key ↗
            </a>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || (!!times && !!timesProblem({ ...times, ...runs }, quiet))}>
            {has_key ? 'Save' : 'Connect'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
