/**
 * The jobs that were found, the applications to them, and the settings of the job search:
 * which studios' job boards are read, which
 * of their jobs count, and what only the Owner sees: the services that sell job posts, and who gets an email.
 * The top bar's way of showing pages: what's used most is in sight, and the rest is in a ... menu.
 * Each change is saved right away, and open panels see it. What's here is private, so it all comes
 * from the database and none of it is in the panel's code, which is public.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { faBell } from '@fortawesome/free-solid-svg-icons/faBell';
import { faBriefcase } from '@fortawesome/free-solid-svg-icons/faBriefcase';
import { faBuilding } from '@fortawesome/free-solid-svg-icons/faBuilding';
import { faChartLine } from '@fortawesome/free-solid-svg-icons/faChartLine';
import { faEllipsis } from '@fortawesome/free-solid-svg-icons/faEllipsis';
import { faMoon } from '@fortawesome/free-solid-svg-icons/faMoon';
import { faPaperPlane } from '@fortawesome/free-solid-svg-icons/faPaperPlane';
import { faPlug } from '@fortawesome/free-solid-svg-icons/faPlug';
import { faSliders } from '@fortawesome/free-solid-svg-icons/faSliders';
import { changeBoard, changeQuiet, changeRules, changeSendTo, changeService, changeTimes, loadSearch, removeBoard, searchNow, sendTest, setReadsLinkedIn, setSearching, type RulesChange } from '../jobs/api.ts';
import type { Board } from '../jobs/search.ts';
import { groupOf, isApplication } from '../jobs/stages.ts';
import { sourceName } from '../jobs/stats.ts';
import { isSearching, withTimes } from '../jobs/times.ts';
import { summaryOf } from '../jobs/track.ts';
import { jobIn } from '../jobs/route.ts';
import { useJobs } from '../jobs/useJobs.ts';
import { useNews } from '../news.ts';
import { useConfirm } from './Confirm.tsx';
import { JobAlerts } from './JobAlerts.tsx';
import { JobFilter } from './JobFilter.tsx';
import { JobPiles } from './JobPiles.tsx';
import { JobServices } from './JobServices.tsx';
import { JobStudios } from './JobStudios.tsx';
import { JobQuiet, type Runs } from './JobTimes.tsx';
import { JobTracker } from './JobTracker.tsx';
import { Menu, type Point } from './Menu.tsx';
import { Icon } from './Sidebar.tsx';

type Loaded = Awaited<ReturnType<typeof loadSearch>>;

const VIEWS = {
  jobs: { path: '/jobs', label: 'Jobs', icon: faBriefcase, isMore: false, about: 'The jobs that passed the filter. Open one to read its post and decide.' },
  applications: { path: '/jobs/applications', label: 'Applications', icon: faPaperPlane, isMore: false, about: 'What was sent, what to do next, and who to write to.' },
  studios: { path: '/jobs/studios', label: 'Studios', icon: faBuilding, isMore: false, about: 'Their own job boards are read twice a day, at random times.' },
  filter: { path: '/jobs/filter', label: 'Filter', icon: faSliders, isMore: false, about: 'Which jobs count. Changes save right away, for the jobs found from then on.' },
  services: { path: '/jobs/services', label: 'Services', icon: faPlug, isMore: true, about: 'They look for jobs on other sites. The ones with a limit stop there.' },
  alerts: { path: '/jobs/alerts', label: 'Alerts', icon: faBell, isMore: true, about: 'New jobs with 4 or 5 stars go out by email.' },
  quiet: { path: '/jobs/quiet', label: 'Quiet time', icon: faMoon, isMore: true, about: 'When no source is read.' },
};
type View = keyof typeof VIEWS;
/** How long what came of a search by hand stays in sight. */
const SHOWN_FOR = 10 * 60 * 1000;
const listOf = (names: string[]) => new Intl.ListFormat('en').format(names);
/** The view in an address, and the job to open in it, or undefined when it isn't one of this page's. */
export function jobsRoute(path: string): { view: View; job: string | null } | undefined {
  const job = jobIn(path);
  const view = (Object.keys(VIEWS) as View[]).find((id) => VIEWS[id].path === (job ? path.split('?')[0] : path));
  return view && { view, job };
}

export function JobsPage({ view: asked, job }: { view: View; job: string | null }) {
  const [confirmDialog, confirm] = useConfirm();
  const list = useJobs();
  /** One that a link opens, until its list did. */
  const [toOpen, setToOpen] = useState<string | null>(null);
  const isListed = list.jobs !== null;
  useEffect(() => {
    if (!job || !list.jobs) return;
    const found = list.jobs.find(({ id }) => id === job);
    setToOpen(found?.id ?? null);
    setError(found ? null : "That job isn't in the panel anymore.");
    // The address goes back to the list's own, so closing the job and the back button work as always.
    window.location.replace(`#${VIEWS[found && isApplication(found) ? 'applications' : 'jobs'].path}`);
    // The list changes often, and only has to be there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, isListed]);
  const opening = { id: job ? null : toOpen, onOpened: () => setToOpen(null) };
  const [search, setSearch] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What came of searches before this was closed. */
  const [closedAt, setClosedAt] = useState('');
  const [moreAt, setMoreAt] = useState<Point | null>(null);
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
  // Some reads bring no news, so after each planned one it looks for the next. The schedule takes up to 2 minutes.
  useEffect(() => {
    if (!search?.isOn) return;
    const isOff = new Set(search.services.filter(({ is_on, has_key }) => !is_on || !has_key).map(({ via }) => via));
    const next = Math.min(...search.times.flatMap(({ via, next_at }) => (next_at && !isOff.has(via) && (via !== 'linkedin' || search.alerts?.reads_linkedin) ? [Date.parse(next_at)] : [])));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(look, Math.max(next - Date.now(), 0) + 150_000);
    return () => clearTimeout(timer);
  }, [search, look]);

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

  const setLooking = (isOn: boolean) => save((now) => ({ ...now, isOn }), () => setSearching(isOn));

  const saveTimes = (via: string, runs: Runs) => save((now) => ({ ...now, times: withTimes(now.times, via, runs) }), () => changeTimes(via, runs.first_run, runs.last_run));
  /** Null for every source that's on. */
  const start = (via: string | null) => {
    setError(null);
    void searchNow(via).then(look, (failure: Error) => setError(failure.message));
  };
  const timesOf = (via: string) => search?.times.find((one) => one.via === via);
  const searching = search?.isOn ? search.times.filter((one) => isSearching(one, search.services.find(({ via }) => via === one.via))) : [];
  const results = (search?.times ?? []).filter(({ result, result_at }) => result && result_at! > closedAt && Date.now() - Date.parse(result_at!) < SHOWN_FOR);

  // The last three are only the Owner's.
  const canSee = (id: View) => (id !== 'alerts' || !!search?.alerts) && (id !== 'services' || !!search?.services.length) && (id !== 'quiet' || !!search?.alerts);
  const view = canSee(asked) ? asked : 'jobs';
  const views = (Object.keys(VIEWS) as View[]).filter(canSee).map((id) => ({ id, ...VIEWS[id] }));
  const counts: Partial<Record<View, number>> = { jobs: list.jobs?.filter(({ status }) => status === 'new').length, applications: list.jobs?.filter((job) => isApplication(job) && groupOf(job) !== 'ended').length, studios: search?.boards.length };
  const broken = search?.isOn ? search.services.filter((service) => service.is_on && service.error) : [];

  return (
    <div className="page list-page">
      {confirmDialog}
      <div className="page-head">
        <h1>Job search</h1>
        <nav className="mode-switch view-switch" aria-label="Job search">
          {views.map(
            ({ id, path, label, icon, isMore }) =>
              (!isMore || view === id) && (
                <a key={id} href={`#${path}`} className={view === id ? 'on' : ''} aria-current={view === id ? 'page' : undefined}>
                  <Icon of={icon} />
                  <span>
                    {label} {counts[id] !== undefined && <small>{counts[id]}</small>}
                  </span>
                </a>
              ),
          )}
          <button
            type="button"
            aria-label="More of the job search"
            aria-haspopup="menu"
            aria-expanded={moreAt !== null}
            title="More"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setMoreAt({ x: box.left, y: box.bottom });
            }}
          >
            <Icon of={faEllipsis} />
          </button>
        </nav>
        <p>{view === 'applications' && list.jobs ? summaryOf(list.jobs) : VIEWS[view].about}</p>
      </div>
      {moreAt && (
        <Menu
          label="More of the job search"
          at={moreAt}
          items={[
            ...views.filter(({ isMore }) => isMore).map(({ id, path, label, icon }) => ({ label, href: `#${path}`, icon, isCurrent: view === id })),
            { label: 'Analytics', href: '#/analytics/jobs', icon: faChartLine, isCurrent: false },
            ...(search ? [null, ...(search.alerts && search.isOn ? [{ label: 'Search all now', run: () => start(null) }] : []), { label: search.isOn ? 'Pause the search' : 'Resume the search', run: () => setLooking(!search.isOn) }] : []),
          ]}
          onClose={() => setMoreAt(null)}
        />
      )}
      {error && <p className="error">{error}</p>}
      {search && !search.isOn && (
        <div className="list-notice">
          <span>The search is paused, so no new jobs come in.</span>
          <button type="button" onClick={() => setLooking(true)}>
            Resume
          </button>
        </div>
      )}
      {(searching.length > 0 || results.length > 0) && (
        <div className="list-notice is-news" role="status">
          <span>
            {searching.length > 0 && <span>Searching {listOf(searching.map(({ via }) => sourceName(via)))}…{searching.some(({ via }) => via === 'studios') && ' The studios take up to 10 minutes.'}</span>}
            {results.map(({ via, result }) => (
              <span key={via}>
                {sourceName(via)}: {result}
              </span>
            ))}
          </span>
          {results.length > 0 && (
            <button type="button" onClick={() => setClosedAt(results.map(({ result_at }) => result_at!).sort().at(-1)!)}>
              Close
            </button>
          )}
        </div>
      )}
      {broken.length > 0 && view !== 'services' && (
        <div className="list-notice">
          <span>{broken.map(({ via }) => sourceName(via)).join(' and ')} stopped working.</span>
          <a className="button" href={`#${VIEWS.services.path}`}>
            See why
          </a>
        </div>
      )}
      {view === 'jobs' ? (
        <JobPiles list={list} asked={opening} />
      ) : view === 'applications' ? (
        <JobTracker list={list} asked={opening} />
      ) : !search ? (
        !error && <p className="empty">Loading…</p>
      ) : (
        <>
          {view === 'services' && (
            <JobServices services={search.services} times={search.times} quiet={search.quiet} onTimes={saveTimes} onSearch={search.isOn ? start : null} onChange={(via, part) => save((now) => ({ ...now, services: now.services.map((service) => (service.via === via ? { ...service, ...part } : service)) }), () => changeService(via, part))} onConnected={look} />
          )}
          {view === 'studios' && <JobStudios boards={search.boards} isOn={search.isOn} times={timesOf('studios')} quiet={search.quiet} onTimes={search.alerts ? (runs) => saveTimes('studios', runs) : null} onSearch={() => start('studios')} onChange={changeOne} onRemove={remove} onAdded={look} />}
          {view === 'filter' && (search.rules ? <JobFilter rules={search.rules} onChange={change} /> : <p className="empty">The first filter isn't loaded yet. The backend's README says how.</p>)}
          {view === 'quiet' && <JobQuiet quiet={search.quiet} times={search.times} onSave={(quiet) => save((now) => ({ ...now, quiet }), () => changeQuiet(quiet))} />}
          {view === 'alerts' && search.alerts && search.rater && (
            <JobAlerts
              alerts={search.alerts}
              rater={search.rater}
              times={timesOf('linkedin')}
              quiet={search.quiet}
              isOn={search.isOn}
              onTimes={(runs) => saveTimes('linkedin', runs)}
              onSearch={() => start('linkedin')}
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
