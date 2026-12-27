/**
 * The jobs in piles: new, favorites, applied, rejected, and the ones that didn't match, which are there
 * to see whether the filter is too strict. The first two have a folder for each number of stars. A row only has what decides whether to open the job. The rest is in
 * its window (JobDetails.tsx) and its menu.
 */
import { useEffect, useState } from 'react';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { faFilter } from '@fortawesome/free-solid-svg-icons/faFilter';
import { faHeart } from '@fortawesome/free-solid-svg-icons/faHeart';
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark';
import { orderBy } from '../content/order.ts';
import { ago, madeOn } from '../content/time.ts';
import { loadCategories, type Category } from '../cv/api.ts';
import { keepMiss, markApplied, rejectJob, setCategory, setFavorite, takeBack } from '../jobs/api.ts';
import { DAYS, editedLater, FITS, NO_FILTERS, NOT_RATED, passes, pileOf, rolesOf, sourcesOf, type JobFilters, type Pile } from '../jobs/filters.ts';
import { STATUS, type ShownJob } from '../jobs/proposals.ts';
import { isAnswered, REACH, REASONS, type Job, type Miss, type Reason } from '../jobs/stats.ts';
import type { useJobs } from '../jobs/useJobs.ts';
import { useMisses } from '../jobs/useMisses.ts';
import { usePeople } from '../people.ts';
import { Choices } from './Choices.tsx';
import { useConfirm } from './Confirm.tsx';
import { CategoryIcon } from './CvList.tsx';
import { isUndecided, JobDetails, recruitersAt } from './JobDetails.tsx';
import { KindIcon } from './KindIcon.tsx';
import { Cells, ListRow, ListTable, type Column, type Sort } from './ListTable.tsx';
import { useMenu, type MenuItem } from './Menu.tsx';
import { Modal } from './Modal.tsx';
import { Place } from './Place.tsx';
import { Popover } from './Popover.tsx';
import { RateJobs } from './RateJobs.tsx';
import { Icon } from './Sidebar.tsx';
import { useNarrow } from './useNarrow.ts';
import { useStored } from './useStored.ts';

const MISSED = "Didn't match";
type Shown = Pile | typeof MISSED;
const PILES: Shown[] = ['New', 'Favorites', 'Applied', 'Rejected', MISSED];
/** Where nobody decided yet, so what fits best matters. */
const isUndecidedPile = (pile: Shown) => pile === 'New' || pile === 'Favorites';
type SortBy = 'title' | 'company' | 'reach' | 'posted' | 'when' | 'status';
const NEWEST: Sort<SortBy> = { by: 'when', down: true };
const PAGE = 100;
const REACH_LOOK: Record<string, string> = { open: 'good', helps: 'info' };
const EMPTY: Record<Pile, string> = {
  New: 'No new jobs. What the search finds shows up here by itself.',
  Favorites: 'No favorites yet. The heart on a new job puts it here.',
  Applied: 'No applications yet. "I applied" on a new job puts it here.',
  Rejected: 'Nothing was rejected.',
};

/** From the ones that are surely possible to the ones nobody can tell. */
const REACH_ORDER = ['open', 'helps', 'ask'];
/** What's this new stands out. */
const FRESH = 2 * 24 * 60 * 60 * 1000;

/** How long ago, with the day under it. */
export function When({ at, by, isMarked }: { at: string | null; by?: string; isMarked?: boolean }) {
  if (!at) return <span className="none">Not said</span>;
  const isFresh = isMarked && Date.now() - Date.parse(at) < FRESH;
  const [short, day] = [ago(at), madeOn(at)];
  return (
    <>
      <span className={isFresh ? 'fresh' : ''}>{day.startsWith(short) ? day : short}</span>
      {by ? <small>by {by}</small> : !day.startsWith(short) && <small>{day}</small>}
    </>
  );
}

/** When it was posted, and under it when it was last edited. */
export function Posted({ job, isMarked }: { job: Pick<Job, 'posted_at' | 'edited_at'>; isMarked?: boolean }) {
  const edited = editedLater(job);
  return (
    <>
      <When at={job.posted_at} isMarked={isMarked} />
      {edited && <small className="edited" title={madeOn(edited)}>Edited {ago(edited)}</small>}
    </>
  );
}

const openPage = (url: string) => void window.open(url, '_blank', 'noopener');
const sumOf = (counts: Partial<Record<Reason, number>>) => Object.values(counts).reduce((sum, count) => sum + count, 0);
const visit = (label: string, url: string): MenuItem => ({ label, run: () => openPage(url) });

export function JobPiles({ list: { jobs, error: failure, read } }: { list: ReturnType<typeof useJobs> }) {
  const [confirmDialog, confirm] = useConfirm();
  const [menu, menuOf] = useMenu();
  const [pile, setPile] = useStored<Shown>('job-pile', 'New');
  const [filters, setFilters] = useState<JobFilters>(NO_FILTERS);
  const [filtering, setFiltering] = useState<DOMRect | null>(null);
  const [text, setText] = useState('');
  const [missed, setMissed] = useState<{ reason: Reason | null; many: number }>({ reason: null, many: PAGE });
  const misses = useMisses(text.trim(), missed.reason, pile === MISSED ? missed.many : 0);
  const [sort, setSort] = useState(NEWEST);
  const [shown, setShown] = useState(PAGE);
  const [opened, setOpened] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Job | null>(null);
  const [filing, setFiling] = useState<Job | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(usePeople().map(({ userId, displayName }) => [userId, displayName]));
  const nameOf = (user: string | null) => names.get(user ?? '');
  const [categories, setCategories] = useState<Category[]>([]);
  useEffect(() => void loadCategories().then(setCategories, (problem: Error) => setError(problem.message)), []);

  const act = async (job: Pick<Job, 'id'> | null, work: () => Promise<void>) => {
    setBusy(job?.id ?? null);
    setError(null);
    setOpened(null);
    try {
      await work();
    } catch (problem) {
      setError((problem as Error).message);
    }
    await read();
    setBusy(null);
  };
  const applied = async (job: Job) => {
    const yes = await confirm({ title: 'Did you send this application?', body: <p>{job.title} at {job.company} goes to Applied under your name, from today. It can't go back to New.</p>, action: 'I sent it' });
    if (yes) await act(job, () => markApplied(job));
  };
  const reject = (job: Job) => (setOpened(null), setRejecting(job));
  const putBack = (job: Job) => void act(job, () => takeBack(job));
  const favor = (job: Job) => void act(job, () => setFavorite(job, !job.is_favorite));
  const keep = (miss: Miss) => void act(null, () => keepMiss(miss).then(misses.read));

  const wanted = text.trim().toLowerCase();
  const isWanted = ({ title, company, location }: Pick<Job, 'title' | 'company' | 'location'>) => `${title} ${company} ${location}`.toLowerCase().includes(wanted);
  const found = (jobs ?? []).filter(isWanted);
  const inPile = found.filter((job) => pileOf(job) === pile);
  const whenOf = (job: Job) => (isUndecidedPile(pile) ? job.found_at : pile === 'Applied' ? job.applied_at : job.status_at);
  const valueOf: Record<SortBy, (job: Job) => string | null> = {
    title: ({ title }) => title,
    company: ({ company }) => company,
    reach: ({ reach }) => String(REACH_ORDER.indexOf(reach ?? '') + 1 || 9),
    posted: ({ posted_at }) => posted_at,
    when: whenOf,
    status: ({ status }) => STATUS[status] ?? status,
  };
  const now = Date.now();
  const list = orderBy(inPile.filter((job) => passes(job, filters, now)), sort.down, valueOf[sort.by]);
  /** One that waits to be added isn't there for Claude to rate yet. */
  const isUnrated = (job: ShownJob) => job.fit === null && isUndecidedPile(pileOf(job)) && job.waiting !== 'add';
  // How many a category or a folder would show, with everything else that's picked.
  const countWith = (more: Partial<JobFilters>) => inPile.filter((job) => passes(job, { ...filters, ...more }, now)).length;
  const { category, fit, ...others } = filters;
  const isNarrowed = filterCountOf(others) > 0 || category !== null || fit !== null;
  const filterCount = filterCountOf(others);

  const columns: Column<ShownJob, SortBy>[] = [
    {
      label: 'Company',
      sort: 'company',
      show: ({ id, company, location }) => (
        <>
          {company}
          {location && <Place location={location} onOpen={() => setOpened(id)} />}
        </>
      ),
    },
    ...(pile === 'Applied'
      ? [{ label: 'Status', sort: 'status' as const, show: (job: ShownJob) => <span className={`badge${isAnswered(job) && job.status !== 'rejected' ? ' good' : ''}`}>{STATUS[job.status] ?? job.status}</span> }]
      : pile === 'Rejected'
        ? [{ label: 'Why', show: ({ status_note }: ShownJob) => status_note || <span className="none">Not said</span> }]
        : [
            {
              label: 'Can I take it',
              sort: 'reach' as const,
              show: ({ reach, blockers }: ShownJob) => (
                <>
                  <span className={`badge ${REACH_LOOK[reach ?? ''] ?? ''}`}>
                    {REACH[reach ?? ''] ?? 'Not checked'}
                  </span>
                  {blockers.length > 0 && (
                    <small className="warning">
                      {blockers.length === 1 ? blockers[0] : `${blockers.length} things to check`}
                    </small>
                  )}
                </>
              ),
            },
          ]),
    { label: 'Posted', sort: 'posted', isNewestFirst: true, show: (job) => <Posted job={job} isMarked={isUndecidedPile(pile)} /> },
    { label: { New: 'Found', Favorites: 'Found', Applied: 'Sent', Rejected: 'Rejected', [MISSED]: '' }[pile], sort: 'when', isNewestFirst: true, show: (job) => <When at={whenOf(job)} by={isUndecidedPile(pile) ? undefined : nameOf(pile === 'Applied' ? job.applied_by : job.rejected_by)} /> },
  ];
  const badges = (job: ShownJob) =>
    [
      job.fit !== null && (
        <span key="fit" className="badge stars" title={`Fits ${job.fit} of 5`}>
          {job.fit}★
        </span>
      ),
      job.waiting && (
        <span key="waiting" className="badge info">
          Waiting in Changes
        </span>
      ),
      job.status === 'ready' && (
        <span key="ready" className="badge info">
          {STATUS.ready}
        </span>
      ),
      job.category && (
        <span key="category" className="badge">
          {job.category}
        </span>
      ),
    ].filter(Boolean);
  const canDecide = (job: ShownJob) => busy !== job.id && !isUndecided(job);
  const canFavor = (job: ShownJob) => busy !== job.id && job.waiting !== 'add' && isUndecidedPile(pileOf(job));
  const favorLabel = (job: Job) => (job.is_favorite ? 'Take out of favorites' : 'Add to favorites');
  const itemsOf = (job: ShownJob) => (): MenuItem[] => [
    { label: 'Open', run: () => setOpened(job.id) },
    ...(job.url ? [visit('Go to the post ↗', job.url)] : []),
    ...(job.waiting === 'add' ? [] : [{ label: 'Category', run: () => setFiling(job) }]),
    ...(canFavor(job) ? [{ label: favorLabel(job), run: () => favor(job) }] : []),
    ...(pile === 'Rejected' ? [] : [null, ...job.people.map(({ name, url }) => visit(`See ${name}, who posted it ↗`, url)), visit('Find recruiters there ↗', recruitersAt(job.company))]),
    ...(isUndecidedPile(pile) && canDecide(job) ? [null, { label: 'I applied', run: () => void applied(job) }, { label: 'Reject', danger: true, run: () => reject(job) }] : []),
    ...(pile === 'Rejected' && canDecide(job) ? [null, { label: 'Put back', run: () => putBack(job) }] : []),
  ];
  const open = jobs?.find((job) => job.id === opened);

  return (
    <>
      {confirmDialog}
      {menu}
      <div className="list-tools">
        <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search titles, companies and places" aria-label="Search jobs" />
        {pile !== MISSED && (
          <button type="button" className={`with-icon${filterCount ? ' on' : ''}`} aria-haspopup="dialog" onClick={(event) => setFiltering(event.currentTarget.getBoundingClientRect())}>
            <Icon of={faFilter} />
            Filters {filterCount > 0 && <small>{filterCount}</small>}
          </button>
        )}
      </div>
      <Choices
        label="Which jobs to show"
        chosen={pile}
        onChoose={(id) => (setPile(id), setShown(PAGE), setFilters(NO_FILTERS), setSort(NEWEST), setMissed({ reason: null, many: PAGE }))}
        options={PILES.map((id) => ({
          id,
          label: id,
          count: id === MISSED ? misses.found && sumOf(misses.found.counts) : jobs && found.filter((job) => pileOf(job) === id).length,
          isAside: id === 'Rejected' || id === MISSED,
        }))}
      >
        <RateJobs unrated={jobs && jobs.filter(isUnrated).length} />
      </Choices>
      {(error ?? failure) && <p className="error">{error ?? failure}</p>}
      {pile === MISSED ? (
        <MissList {...misses} {...missed} onAsk={setMissed} onKeep={keep} />
      ) : !jobs ? (
        !failure && <p className="empty">Loading…</p>
      ) : (
        <>
          {isUndecidedPile(pile) && inPile.length > 0 && (
            <Choices
              isSmall
              label="How well they fit"
              chosen={String(fit ?? '')}
              onChoose={(id) => (setFilters({ ...filters, fit: id ? Number(id) : null }), setShown(PAGE))}
              options={[
                { id: '', label: 'All', count: countWith({ fit: null }) },
                ...FITS.map((stars) => ({ id: String(stars), label: <span aria-label={stars === 1 ? '1 star' : `${stars} stars`}>{stars}★</span>, count: countWith({ fit: stars }) })),
                { id: String(NOT_RATED), label: 'Not rated', count: countWith({ fit: NOT_RATED }) },
              ]}
            />
          )}
          {inPile.length > 0 && categories.length > 0 && (
            <Choices
              isSmall
              label="Categories"
              chosen={category}
              onChoose={(id) => setFilters({ ...filters, category: category === id ? null : id })}
              options={[
                ...categories.map((one) => ({ id: one.name, label: <><CategoryIcon category={one} /> {one.name}</>, count: countWith({ category: one.name }) })),
                { id: '', label: 'No category', count: countWith({ category: '' }) },
              ]}
            />
          )}
          {list.length === 0 ? (
            <p className="empty">
              {wanted || isNarrowed ? 'Nothing here matches. ' : EMPTY[pile]}
              {isNarrowed && (
                <button type="button" className="ghost" onClick={() => setFilters(NO_FILTERS)}>
                  Clear the filters
                </button>
              )}
            </p>
          ) : (
            <ListTable headings={[{ label: 'Job', sort: 'title' }, ...columns]} sort={sort} onSort={setSort}>
              {list.slice(0, shown).map((job) => (
                <ListRow
                  key={job.id}
                  icon={job.category ? <CategoryIcon category={categories.find(({ name }) => name === job.category)} /> : <KindIcon kind={job.field} />}
                  name={
                    <button type="button" className="list-open" onClick={() => setOpened(job.id)}>
                      {job.title}
                    </button>
                  }
                  badges={badges(job)}
                  menuFor={`${job.title} at ${job.company}`}
                  onMenu={menuOf(job.title, itemsOf(job))}
                  quick={
                    isUndecidedPile(pile) && (
                      <>
                        {canFavor(job) && (
                          <button type="button" className={`icon-button quick heart${job.is_favorite ? ' on' : ''}`} title={favorLabel(job)} aria-label={`${favorLabel(job)}: ${job.title} at ${job.company}`} onClick={() => favor(job)}>
                            <Icon of={faHeart} />
                          </button>
                        )}
                        {canDecide(job) && (
                          <>
                            <button type="button" className="icon-button quick" title="I applied" aria-label={`I applied to ${job.title} at ${job.company}`} onClick={() => void applied(job)}>
                              <Icon of={faCheck} />
                            </button>
                            <button type="button" className="icon-button quick" title="Reject" aria-label={`Reject ${job.title} at ${job.company}`} onClick={() => reject(job)}>
                              <Icon of={faXmark} />
                            </button>
                          </>
                        )}
                      </>
                    )
                  }
                >
                  <Cells item={job} columns={columns} />
                </ListRow>
              ))}
            </ListTable>
          )}
          {list.length > shown && (
            <button type="button" className="list-next" onClick={() => setShown(shown + PAGE)}>
              Show more
            </button>
          )}
        </>
      )}
      {open && (
        <JobDetails job={open} nameOf={nameOf} onClose={() => setOpened(null)}>
          {canFavor(open) && (
            <button type="button" className="with-icon" onClick={() => favor(open)}>
              <Icon of={faHeart} />
              {open.is_favorite ? 'Not a favorite' : 'Favorite'}
            </button>
          )}
          {isUndecidedPile(pileOf(open)) && canDecide(open) && (
            <>
              <button type="button" className="danger" onClick={() => reject(open)}>
                Reject
              </button>
              <button type="button" onClick={() => void applied(open)}>
                I applied
              </button>
            </>
          )}
          {pileOf(open) === 'Rejected' && canDecide(open) && (
            <button type="button" onClick={() => putBack(open)}>
              Put back
            </button>
          )}
        </JobDetails>
      )}
      {filtering && <Filters jobs={inPile} filters={filters} anchor={filtering} onChange={setFilters} onClose={() => setFiltering(null)} />}
      {filing && <ChooseCategory job={filing} categories={categories} onClose={() => setFiling(null)} onChoose={(id) => (setFiling(null), void act(filing, () => setCategory(filing, id)))} />}
      {rejecting && <Reject job={rejecting} onClose={() => setRejecting(null)} onReject={(why) => (setRejecting(null), void act(rejecting, () => rejectJob(rejecting, why)))} />}
    </>
  );
}

/** How many of them are picked. */
const filterCountOf = (filters: Partial<JobFilters>) => Object.values(filters).filter((one) => one !== null).length;

/** The filters that matter less than the piles, the stars and the categories. */
function Filters({ jobs, filters, anchor, onChange, onClose }: { jobs: Job[]; filters: JobFilters; anchor: DOMRect; onChange: (filters: JobFilters) => void; onClose: () => void }) {
  const narrow = useNarrow();
  const pick = (label: string, value: string | number | null, options: [string, string][], change: (value: string | null) => Partial<JobFilters>) => (
    <label className="field">
      <span>{label}</span>
      <select value={value ?? ''} onChange={(event) => onChange({ ...filters, ...change(event.target.value || null) })}>
        <option value="">Any</option>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  const same = (names: string[]) => names.map((name): [string, string] => [name, name]);
  return (
    <Popover title="Filters" anchor={anchor} sheet={narrow} onClose={onClose}>
      {pick('Posted', filters.days, Object.entries(DAYS), (value) => ({ days: value ? Number(value) : null }))}
      {pick('Posted or edited', filters.editedDays, Object.entries(DAYS), (value) => ({ editedDays: value ? Number(value) : null }))}
      {pick('Can I take it', filters.reach, Object.entries(REACH), (reach) => ({ reach }))}
      {pick('Kind of work, from its title', filters.role, same(rolesOf(jobs)), (role) => ({ role }))}
      {pick('Found on', filters.source, same(sourcesOf(jobs)), (source) => ({ source }))}
      <div className="row modal-actions">
        <button type="button" onClick={() => onChange({ ...NO_FILTERS, category: filters.category, fit: filters.fit })}>
          Clear
        </button>
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Popover>
  );
}

function ChooseCategory({ job, categories, onClose, onChoose }: { job: Job; categories: Category[]; onClose: () => void; onChoose: (id: string | null) => void }) {
  return (
    <Modal title={`Category of ${job.title}`} onClose={onClose}>
      <p className="hint">The same categories as in Documents.</p>
      <Choices
        label="Categories"
        chosen={categories.find(({ name }) => name === job.category)?.id ?? ''}
        onChoose={(id) => onChoose(id || null)}
        options={[...categories.map((one) => ({ id: one.id, label: <><CategoryIcon category={one} /> {one.name}</> })), { id: '', label: 'None' }]}
      />
      <div className="row modal-actions">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

const WHYS = ['Not what I want to do', 'Asks for too much experience', 'The place or the visa', 'The pay', 'The company'];

function Reject({ job, onClose, onReject }: { job: Job; onClose: () => void; onReject: (why: string) => void }) {
  const [why, setWhy] = useState('');
  return (
    <Modal title={`Reject ${job.title} at ${job.company}?`} onClose={onClose}>
      <form onSubmit={(event) => (event.preventDefault(), onReject(why.trim()))}>
        <p className="hint">It goes to Rejected, and can come back from there. Pick why, or write it.</p>
        <div className="media-filter">
          {WHYS.map((one) => (
            <button key={one} type="button" onClick={() => onReject(one)}>
              {one}
            </button>
          ))}
        </div>
        <label className="field">
          <span>Another reason</span>
          <input autoFocus maxLength={300} value={why} onChange={(event) => setWhy(event.target.value)} />
        </label>
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="danger" disabled={!why.trim()}>
            Reject
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface MissProps extends Omit<ReturnType<typeof useMisses>, 'read'> {
  reason: Reason | null;
  many: number;
  onAsk: (ask: { reason: Reason | null; many: number }) => void;
  onKeep: (miss: Miss) => void;
}

function MissList({ found, error, reason, many, onAsk, onKeep }: MissProps) {
  const [menu, menuOf] = useMenu();
  const [sort, setSort] = useState(NEWEST);
  const valueOf: Record<SortBy, (miss: Miss) => string | null> = { title: ({ title }) => title, company: ({ company }) => company, reach: ({ reason }) => REASONS[reason], posted: ({ posted_at }) => posted_at, when: ({ found_at }) => found_at, status: ({ reason }) => REASONS[reason] };
  const all = found && (reason ? (found.counts[reason] ?? 0) : sumOf(found.counts));
  const list = found?.list && orderBy(found.list, sort.down, valueOf[sort.by]);
  const columns: Column<Miss, SortBy>[] = [
    {
      label: 'Company',
      sort: 'company',
      show: ({ company, location, url }) => (
        <>
          {company}
          {location && <Place location={location} onOpen={() => openPage(url)} />}
        </>
      ),
    },
    {
      label: "Why it didn't match",
      sort: 'status',
      show: ({ reason, why }) => (
        <>
          {REASONS[reason]}
          {why && <small>{why}</small>}
        </>
      ),
    },
    { label: 'Posted', sort: 'posted', isNewestFirst: true, show: (miss) => <Posted job={miss} /> },
    {
      label: 'Found',
      sort: 'when',
      isNewestFirst: true,
      show: ({ found_at }) => <When at={found_at} />,
    },
  ];
  return (
    <>
      {menu}
      <Choices isSmall label="Why they didn't match" chosen={reason} onChoose={(id) => onAsk({ reason: reason === id ? null : id, many: PAGE })} options={(Object.keys(REASONS) as Reason[]).map((id) => ({ id, label: REASONS[id], count: found && (found.counts[id] ?? 0) }))} />
      <p className="hint">What the filter left out. If good jobs end up here, some of its words are too strict.</p>
      {error && <p className="error">{error}</p>}
      {!list ? (
        !error && <p className="empty">Loading…</p>
      ) : list.length === 0 ? (
        <p className="empty">No job here.</p>
      ) : (
        <ListTable headings={[{ label: 'Job', sort: 'title' }, ...columns]} sort={sort} onSort={setSort}>
          {list.map((miss) => (
            <ListRow
              key={miss.id}
              icon={<KindIcon />}
              name={
                <a className="list-open" href={miss.url} target="_blank" rel="noreferrer">
                  {miss.title}
                </a>
              }
              menuFor={`${miss.title} at ${miss.company}`}
              onMenu={menuOf(miss.title, () => [visit('Go to the post ↗', miss.url), { label: 'Keep it', run: () => onKeep(miss) }])}
              quick={
                <button type="button" className="small quick" aria-label={`Keep ${miss.title} at ${miss.company}`} onClick={() => onKeep(miss)}>
                  Keep it
                </button>
              }
            >
              <Cells item={miss} columns={columns} />
            </ListRow>
          ))}
        </ListTable>
      )}
      {list && all! > list.length && (
        <button type="button" className="list-next" onClick={() => onAsk({ reason, many: many + PAGE })}>
          Show more
        </button>
      )}
    </>
  );
}
