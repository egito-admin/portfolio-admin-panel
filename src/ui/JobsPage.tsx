/**
 * The jobs that were found, in piles, and the settings of the job search: which studios' job boards
 * are read, which of their jobs count, and what only the Owner sees: the services that sell job posts,
 * and who gets an email.
 * Each change is saved right away, and open panels see it. What's here is private, so it all comes
 * from the database and none of it is in the panel's code, which is public.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ago } from '../content/time.ts';
import type { WordsChange } from '../cv/words.ts';
import { addBoard, changeBoard, changeRules, changeSendTo, changeService, connectScript, loadSearch, removeBoard, sendTest, setReadsLinkedIn, setSearching, type RulesChange } from '../jobs/api.ts';
import { boardOf, careersPage, KINDS, READABLE, SHOWN, systemLabel, type Alerts, type AnyKind, type Board, type Field, type Kind, type SearchRules, type Shown } from '../jobs/search.ts';
import { useNews } from '../news.ts';
import { useConfirm } from './Confirm.tsx';
import { JobPiles } from './JobPiles.tsx';
import { JobServices } from './JobServices.tsx';
import { Modal } from './Modal.tsx';
import { keys, WordList } from './WordList.tsx';

const VIEWS = ['Jobs', 'Studios', 'Filter', 'Services', 'Alerts'] as const;
type Loaded = Awaited<ReturnType<typeof loadSearch>>;

export function JobsPage() {
  const [confirmDialog, confirm] = useConfirm();
  const [view, setView] = useState<(typeof VIEWS)[number]>('Jobs');
  const [search, setSearch] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The changes on their way, one after the other. */
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);

  const read = useCallback(async () => {
    const now = await loadSearch();
    // A change of one's own that's on its way is shown already, and what was just read doesn't have it.
    if (!waiting.current) setSearch(now);
  }, []);
  const look = useCallback(() => void read().catch((failure: Error) => setError(failure.message)), [read]);
  useEffect(look, [look]);
  useNews('search', look);

  /** Shows a change at once and saves it. If that fails, what's shown goes back to what's saved. */
  const save = (show: (now: Loaded) => Loaded, work: () => Promise<void>) => {
    setError(null);
    setSearch((now) => now && show(now));
    waiting.current++;
    saving.current = saving.current.then(async () => {
      try {
        await work();
      } catch (failure) {
        setError(`${(failure as Error).message}. Your last change isn't saved.`);
      } finally {
        waiting.current--;
      }
      await read().catch(() => {});
    });
  };
  const change = (work: RulesChange) => save((now) => ({ ...now, rules: now.rules && work(now.rules) }), () => changeRules(work));
  const changeOne = (id: string, part: Partial<Pick<Board, 'field' | 'is_on'>>) => save((now) => ({ ...now, boards: now.boards.map((board) => (board.id === id ? { ...board, ...part } : board)) }), () => changeBoard(id, part));
  const remove = async (board: Board) => {
    const yes = await confirm({ title: `Stop following ${board.name}?`, body: <p>Its job board isn't read anymore. The jobs already found there stay.</p>, action: 'Remove' });
    if (yes) save((now) => ({ ...now, boards: now.boards.filter(({ id }) => id !== board.id) }), () => removeBoard(board.id));
  };

  return (
    <div className="page">
      {confirmDialog}
      <div className="page-head">
        <h1>Job search</h1>
        <p>New jobs go through the filter, and the ones that match are in Jobs. Changes to the settings save right away, and count for the jobs found from then on.</p>
        <a href="#/analytics/jobs">See the analytics</a>
      </div>
      {error && <p className="error">{error}</p>}
      {!search ? (
        !error && <p className="empty">Loading…</p>
      ) : (
        <>
          <label className="check-field">
            <input type="checkbox" checked={search.isOn} onChange={(event) => {
              const { checked } = event.target;
              save((now) => ({ ...now, isOn: checked }), () => setSearching(checked));
            }} />
            Look for new jobs
          </label>
          <div className="media-filter" role="group" aria-label="What to see">
            {VIEWS.filter((name) => (name !== 'Alerts' || search.alerts) && (name !== 'Services' || search.services.length)).map((name) => (
              <button key={name} type="button" className={view === name ? 'on' : ''} aria-pressed={view === name} onClick={() => setView(name)}>
                {name}
              </button>
            ))}
          </div>
          {view === 'Jobs' && <JobPiles />}
          {view === 'Services' && (
            <JobServices services={search.services} onChange={(via, part) => save((now) => ({ ...now, services: now.services.map((service) => (service.via === via ? { ...service, ...part } : service)) }), () => changeService(via, part))} onConnected={look} />
          )}
          {view === 'Studios' && <Studios boards={search.boards} isOn={search.isOn} onChange={changeOne} onRemove={remove} onAdded={look} />}
          {view === 'Filter' && (search.rules ? <Filter rules={search.rules} onChange={change} /> : <p className="empty">The first filter isn't loaded yet. The backend's README says how.</p>)}
          {view === 'Alerts' && search.alerts && (
            <AlertSettings
              alerts={search.alerts}
              onSendTo={(work) => save((now) => ({ ...now, alerts: now.alerts && { ...now.alerts, send_to: work(now.alerts.send_to) } }), () => changeSendTo(work))}
              onTest={() => save((now) => ({ ...now, alerts: now.alerts && { ...now.alerts, test_asked_at: new Date().toISOString(), error: null } }), sendTest)}
              onReadsLinkedIn={(reads) => save((now) => ({ ...now, alerts: now.alerts && { ...now.alerts, reads_linkedin: reads } }), () => setReadsLinkedIn(reads))}
              onConnected={look}
            />
          )}
        </>
      )}
    </div>
  );
}

function stateOf({ is_on, is_new, read_at, last_error }: Board, isOn: boolean): string {
  if (!is_on || !isOn) return 'Paused';
  if (last_error) return `Not answering: ${last_error}`;
  if (is_new) return read_at ? 'Being read for the first time' : 'Waiting for its first read';
  return read_at ? `Read ${ago(read_at)}` : '';
}

function Studios({ boards, isOn, onChange, onRemove, onAdded }: { boards: Board[]; isOn: boolean; onChange: (id: string, part: Partial<Pick<Board, 'field' | 'is_on'>>) => void; onRemove: (board: Board) => void; onAdded: () => void }) {
  const [shown, setShown] = useState<Shown>('All');
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const found = boards.filter(({ name }) => name.toLowerCase().includes(text.trim().toLowerCase()));
  const list = found.filter(SHOWN[shown]);
  return (
    <section className="panel">
      <div className="media-bar">
        <div className="media-filter" role="group" aria-label="Which studios to show">
          {(Object.keys(SHOWN) as Shown[]).map((name) => (
            <button key={name} type="button" className={shown === name ? 'on' : ''} aria-pressed={shown === name} onClick={() => setShown(name)}>
              {name} ({found.filter(SHOWN[name]).length})
            </button>
          ))}
        </div>
        <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search studios" aria-label="Search studios" />
        <button type="button" className="primary" onClick={() => setAdding(true)}>
          Add a studio
        </button>
      </div>
      {list.length === 0 && <p className="empty">{boards.length ? 'No studio here.' : 'No studios yet.'}</p>}
      <ul className="plain-list">
        {list.map((board) => (
          <li key={board.id}>
            <span className="studio">
              <strong>{board.name}</strong>{' '}
              <a href={careersPage(board)} target="_blank" rel="noreferrer" title={`Its jobs on ${systemLabel(board)}`}>
                {systemLabel(board)} ↗
              </a>
              <small className={board.last_error && board.is_on ? 'error' : 'hint'}>{stateOf(board, isOn)}</small>
            </span>
            <span className="row">
              <select aria-label={`What kind of company ${board.name} is`} value={board.field} onChange={(event) => onChange(board.id, { field: event.target.value as Kind })}>
                {Object.entries(KINDS).map(([kind, label]) => (
                  <option key={kind} value={kind}>
                    {label}
                  </option>
                ))}
              </select>
              <button type="button" aria-label={`${board.is_on ? 'Pause' : 'Resume'} ${board.name}`} onClick={() => onChange(board.id, { is_on: !board.is_on })}>
                {board.is_on ? 'Pause' : 'Resume'}
              </button>
              <button type="button" className="danger" aria-label={`Remove ${board.name}`} onClick={() => onRemove(board)}>
                Remove
              </button>
            </span>
          </li>
        ))}
      </ul>
      {adding && <AddStudio onAdded={onAdded} onClose={() => setAdding(false)} />}
    </section>
  );
}

function AddStudio({ onAdded, onClose }: { onAdded: () => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [kind, setKind] = useState<Kind>('games');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const board = boardOf(address);
  const add = async () => {
    if (!board) return;
    setBusy(true);
    setError(null);
    try {
      await addBoard({ ...board, name: name.trim(), field: kind });
      onAdded();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title="Add a studio" onClose={onClose}>
      <form onSubmit={(event) => (event.preventDefault(), void add())}>
        <label className="field">
          <span>Address of its job board, or of one of its jobs there</span>
          <input autoFocus required value={address} placeholder="https://jobs.lever.co/studio" onChange={(event) => setAddress(event.target.value)} />
          <small className="hint">
            {board ? `Found "${board.slug}" on ${systemLabel(board)}.` : address.trim() ? "This address isn't from a job board the panel can read. On a studio's own site, open one of its jobs and look for the address of the page that takes the application." : `It can be on ${READABLE.join(', ')}.`}
          </small>
        </label>
        <label className="field">
          <span>Name</span>
          <input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span>Kind of company</span>
          <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
            {Object.entries(KINDS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">The jobs it has open now are saved without an alert. Only newer ones alert.</p>
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !board || !name.trim()}>
            Add
          </button>
        </div>
      </form>
    </Modal>
  );
}

const TITLES: Record<AnyKind, string> = { games: 'At games companies', ai: 'At AI companies', other: "At companies that aren't on the list" };

function Filter({ rules, onChange }: { rules: SearchRules; onChange: (change: RulesChange) => void }) {
  const list = (key: 'home' | 'core' | 'senior' | 'high', label: string) => <WordList label={label} words={rules[key]} onChange={(work: WordsChange) => onChange((now) => ({ ...now, [key]: work(now[key]) }))} />;
  const changeField = (kind: AnyKind, work: (field: Field) => Partial<Field>) => onChange((now) => ({ ...now, fields: { ...now.fields, [kind]: { ...now.fields[kind], ...work(now.fields[kind]) } } }));
  return (
    <>
      <p className="hint">These are words or phrases of a job's title. With * at the end, any ending counts, so design* finds designer and designing. Capitals and accents don't matter.</p>
      {(Object.keys(TITLES) as AnyKind[]).map((kind) => {
        const title = TITLES[kind];
        const field = rules.fields[kind];
        return (
          <section key={kind} className="panel words">
            <h2>{title}</h2>
            {kind === 'other' && <p className="hint">They come from LinkedIn's alerts and the services, which can have any company.</p>}
            <h3>Only these titles</h3>
            <p className="hint">With none, every title counts.</p>
            <WordList label={`${title}, only these titles`} words={field.titles} onChange={(work) => changeField(kind, (now) => ({ titles: work(now.titles) }))} />
            <h3>Never these titles</h3>
            <WordList label={`${title}, never these titles`} words={field.not} onChange={(work) => changeField(kind, (now) => ({ not: work(now.not) }))} />
            <label className="check-field">
              <input type="checkbox" checked={field.unsure} onChange={(event) => {
                const { checked } = event.target;
                changeField(kind, () => ({ unsure: checked }));
              }} />
              Keep close matches that may not be possible from Brazil
            </label>
            <small className="hint">Without an alert. They're the ones on-site abroad with no word about a visa.</small>
          </section>
        );
      })}
      <section className="panel words">
        <h2>Close matches</h2>
        <p className="hint">The titles nearest to what I do. Any other title is only kept when the job is clearly possible.</p>
        {list('core', 'Close matches')}
      </section>
      <section className="panel words">
        <h2>Experience</h2>
        <h3>Flag as senior</h3>
        <p className="hint">Treated like any other job, with a warning on it.</p>
        {list('senior', 'Flag as senior')}
        <h3>Too senior to alert</h3>
        <p className="hint">Saved with the warning, without an alert.</p>
        {list('high', 'Too senior to alert')}
        <Years years={rules.years} onChange={(years) => onChange((now) => ({ ...now, years }))} />
      </section>
      <section className="panel words">
        <h2>Where the job can be done from</h2>
        <p className="hint">Every way a post can name home: the country, its cities, the region and the time zone. A job there, or remote from there, is clearly possible.</p>
        {list('home', 'Where the job can be done from')}
      </section>
    </>
  );
}

function Years({ years, onChange }: { years: number; onChange: (years: number) => void }) {
  const [text, setText] = useState(String(years));
  useEffect(() => setText(String(years)), [years]);
  const finish = () => {
    if (!/^\d{1,2}$/.test(text)) return setText(String(years));
    if (Number(text) !== years) onChange(Number(text));
  };
  return (
    <label className="field inline years">
      <span>Most years of experience asked that still alert</span>
      <input type="number" min={0} max={99} value={text} onChange={(event) => setText(event.target.value)} onBlur={finish} onKeyDown={keys(finish, () => setText(String(years)))} />
    </label>
  );
}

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

function AlertSettings({ alerts, onSendTo, onTest, onReadsLinkedIn, onConnected }: { alerts: Alerts; onSendTo: (change: WordsChange) => void; onTest: () => void; onReadsLinkedIn: (reads: boolean) => void; onConnected: () => void }) {
  const linkedIn = linkedInState(alerts);
  const [connecting, setConnecting] = useState(false);
  return (
    <>
      <section className="panel words">
        <h2>Who gets them</h2>
        <p className="hint">The best matches go out by email. Everyone here gets the same email, and sees the other addresses in it. With none, nothing is sent, and the jobs wait.</p>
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
        <p className="hint">The jobs in LinkedIn's own alerts go through the same filter, and the good ones come in the same email. LinkedIn only sends them daily or weekly.</p>
        <label className="check-field">
          <input type="checkbox" checked={alerts.reads_linkedin} disabled={!alerts.script_url} onChange={(event) => onReadsLinkedIn(event.target.checked)} />
          Read LinkedIn's job alerts
        </label>
        <p className={linkedIn.isBad ? 'error' : 'hint'}>{linkedIn.text}</p>
      </section>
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
