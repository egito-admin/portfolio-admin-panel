/**
 * The jobs in piles: new, favorites, applied, rejected, and the ones that didn't match, which are there
 * to see whether the filter is too strict. A row only has what decides whether to open the job. The rest is in
 * its window (JobDetails.tsx) and its menu.
 */
import { useEffect, useState, type MouseEvent } from 'react';
import { stop } from '../claude.ts';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { faChevronDown } from '@fortawesome/free-solid-svg-icons/faChevronDown';
import { faFilter } from '@fortawesome/free-solid-svg-icons/faFilter';
import { faHeart } from '@fortawesome/free-solid-svg-icons/faHeart';
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark';
import { orderBy } from '../content/order.ts';
import { ago, madeOn } from '../content/time.ts';
import { loadCategories, type Category } from '../cv/api.ts';
import { keepMiss, markApplied, rejectJob, setCategory, setFavorite, takeBack } from '../jobs/api.ts';
import { DAYS, editedLater, FITS, NO_FILTERS, NOT_RATED, passes, pileOf, rolesOf, sourcesOf, type JobFilters, type Pile } from '../jobs/filters.ts';
import { ASK, MOST } from '../jobs/draft.ts';
import { STATUS, type ShownJob } from '../jobs/proposals.ts';
import { isAnswered, PLACES, REACH, REASONS, weightOf, type Job, type Miss, type Reason } from '../jobs/stats.ts';
import { useAsks, type useJobs } from '../jobs/useJobs.ts';
import { useMisses } from '../jobs/useMisses.ts';
import { usePeople } from '../people.ts';
import { Choices } from './Choices.tsx';
import { useConfirm } from './Confirm.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { CategoryIcon } from './CvList.tsx';
import { DraftJobs } from './DraftJobs.tsx';
import { isUndecided, JobDetails, recruitersAt } from './JobDetails.tsx';
import { KindIcon } from './KindIcon.tsx';
import { Cells, ListRow, ListTable, type Column, type Sort } from './ListTable.tsx';
import { useMenu, type MenuItem } from './Menu.tsx';
import { Modal } from './Modal.tsx';
import { Obstacles } from './Obstacles.tsx';
import { Company } from './Place.tsx';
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
type SortBy = 'title' | 'company' | 'fit' | 'obstacles' | 'posted' | 'when' | 'status';
const NEWEST: Sort<SortBy> = { by: 'when', down: true };
const PAGE = 100;
const EMPTY: Record<Pile, string> = {
  New: 'No new jobs. What the search finds shows up here by itself.',
  Favorites: 'No favorites yet. The heart on a new job puts it here.',
  Applied: 'No applications yet. "I applied" on a new job puts it here.',
  Rejected: 'Nothing was rejected.',
};

const ratingName = (fit: number) => (fit === NOT_RATED ? 'Not rated' : `${fit}★`);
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
  const { asks, readAsks } = useAsks();
  const [isClaudeOnly, setIsClaudeOnly] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [drafting, setDrafting] = useState<ShownJob[] | null>(null);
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
  const whole = found.filter((job) => pileOf(job) === pile);
  const withClaude = whole.filter(({ id }) => asks.has(id));
  // Once Claude has none left, all of them show again.
  const isOnlyClaude = isClaudeOnly && withClaude.length > 0;
  const inPile = isOnlyClaude ? withClaude : whole;
  const whenOf = (job: Job) => (isUndecidedPile(pile) ? job.found_at : pile === 'Applied' ? job.applied_at : job.status_at);
  const valueOf: Record<SortBy, (job: Job) => string | null> = {
    title: ({ title }) => title,
    company: ({ company }) => company,
    fit: ({ fit }) => (fit === null ? null : String(fit)),
    // The least in the way first.
    obstacles: ({ blockers }) => weightOf(blockers),
    posted: ({ posted_at }) => posted_at,
    when: whenOf,
    status: ({ status }) => STATUS[status] ?? status,
  };
  const now = Date.now();
  // Among equals, like the ones with 5 stars, the newest go first.
  const list = orderBy(orderBy(inPile.filter((job) => passes(job, filters, now)), true, whenOf), sort.down, valueOf[sort.by]);
  /** One that waits to be added isn't there for Claude to rate yet. */
  const isUnrated = (job: ShownJob) => job.fit === null && isUndecidedPile(pileOf(job)) && job.waiting !== 'add';
  // How many a category or a folder would show, with everything else that's picked.
  const countWith = (more: Partial<JobFilters>) => inPile.filter((job) => passes(job, { ...filters, ...more }, now)).length;
  const { category, fit, days, ...more } = filters;
  const isNarrowed = filterCountOf(filters) > 0 || isOnlyClaude;
  const clear = () => (setFilters(NO_FILTERS), setIsClaudeOnly(false));
  const moreCount = filterCountOf(more);
  const narrow = (change: Partial<JobFilters>) => (setFilters({ ...filters, ...change }), setShown(PAGE));
  /** One of a filter's values, with how many it would leave. */
  const pick = (label: string, change: Partial<JobFilters>): MenuItem => ({ label: `${label} (${countWith(change)})`, isOn: Object.entries(change).every(([name, value]) => filters[name as keyof JobFilters] === value), run: () => narrow(change) });
  const chip = (label: string, picked: string | null, onOpen: (event: MouseEvent) => void) => (
    <button type="button" className={`chip${picked ? ' on' : ''}`} aria-haspopup="menu" onClick={onOpen}>
      {label}
      {picked && `: ${picked}`}
      <Icon of={faChevronDown} />
    </button>
  );

  const columns: Column<ShownJob, SortBy>[] = [
    {
      label: 'Company',
      sort: 'company',
      show: ({ id, company, location, is_remote }) => <Company name={company} location={location} workplace={PLACES[String(is_remote)]} onOpen={() => setOpened(id)} />,
    },
    { label: 'Rating', sort: 'fit', isNewestFirst: true, show: ({ fit }) => (fit === null ? <span className="none">Not rated</span> : ratingName(fit)) },
    ...(pile === 'Applied'
      ? [{ label: 'Status', sort: 'status' as const, show: (job: ShownJob) => <span className={`badge${isAnswered(job) && job.status !== 'rejected' ? ' good' : ''}`}>{STATUS[job.status] ?? job.status}</span> }]
      : pile === 'Rejected'
        ? [{ label: 'Why', show: ({ status_note }: ShownJob) => status_note || <span className="none">Not said</span> }]
        : [
            { label: 'Obstacles', sort: 'obstacles' as const, show: ({ blockers }: ShownJob) => (blockers.length ? <Obstacles all={blockers} most={3} /> : <span className="none">None found</span>) },
          ]),
    { label: 'Posted', sort: 'posted', isNewestFirst: true, show: (job) => <Posted job={job} isMarked={isUndecidedPile(pile)} /> },
    { label: { New: 'Found', Favorites: 'Found', Applied: 'Sent', Rejected: 'Rejected', [MISSED]: '' }[pile], sort: 'when', isNewestFirst: true, show: (job) => <When at={whenOf(job)} by={isUndecidedPile(pile) ? undefined : nameOf(pile === 'Applied' ? job.applied_by : job.rejected_by)} /> },
  ];
  const badges = (job: ShownJob) =>
    [
      job.waiting && (
        <span key="waiting" className="badge info">
          Waiting in Changes
        </span>
      ),
      asks.has(job.id) && (
        <span key="claude" className={`badge ${ASK[asks.get(job.id)!.state].look}`}>
          {ASK[asks.get(job.id)!.state].label}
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
  const favorLabel = (job: Job) => (job.is_favorite ? 'Not a favorite' : 'Favorite');
  /** One that waits to be added isn't there for Claude yet, and one it's at has its request. */
  const canDraft = (job: ShownJob) => canFavor(job) && asks.get(job.id)?.state !== 'working';
  const draft = (jobs: ShownJob[]) => (setOpened(null), setDrafting(jobs));
  const pickable = list.filter(canDraft);
  const chosen = pickable.filter(({ id }) => picked.has(id));
  const firsts = pickable.slice(0, MOST);
  const pickOne = (id: string, isOn: boolean) => setPicked(new Set(isOn ? [...picked, id] : [...picked].filter((other) => other !== id)));
  const itemsOf = (job: ShownJob) => (): MenuItem[] => [
    { label: 'Open', run: () => setOpened(job.id) },
    ...(job.url ? [visit('Go to the post ↗', job.url)] : []),
    ...(job.waiting === 'add' ? [] : [{ label: 'Category', run: () => setFiling(job) }]),
    ...(pile === 'Rejected' ? [] : [null, ...job.people.map(({ name, url }) => visit(`See ${name}, who posted it ↗`, url)), visit('Find recruiters there ↗', recruitersAt(job.company))]),
    ...(canFavor(job) || (isUndecidedPile(pile) && canDecide(job)) ? [null] : []),
    ...(canDraft(job) ? [{ label: 'Draft with Claude', run: () => draft([job]) }] : []),
    ...(asks.get(job.id)?.state === 'asked' ? [{ label: "Don't draft it", run: () => void act(job, () => stop(asks.get(job.id)!.id).then(readAsks)) }] : []),
    ...(canFavor(job) ? [{ label: favorLabel(job), color: 'gold' as const, icon: faHeart, run: () => favor(job) }] : []),
    ...(isUndecidedPile(pile) && canDecide(job) ? [{ label: 'I applied', color: 'green' as const, icon: faCheck, run: () => void applied(job) }, { label: 'Reject', color: 'red' as const, icon: faXmark, run: () => reject(job) }] : []),
    ...(pile === 'Rejected' && canDecide(job) ? [null, { label: 'Put back', run: () => putBack(job) }] : []),
  ];
  const open = jobs?.find((job) => job.id === opened);

  return (
    <>
      {confirmDialog}
      {menu}
      <div className="list-tools">
        <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search titles, companies and places" aria-label="Search jobs" />
      </div>
      <Choices
        label="Which jobs to show"
        chosen={pile}
        onChoose={(id) => (setPile(id), setPicked(new Set()), setShown(PAGE), clear(), setSort(NEWEST), setMissed({ reason: null, many: PAGE }))}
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
          {inPile.length > 0 && (
            <div className="chips list-chips" role="group" aria-label="Filters">
              {chip('Posted', days === null ? null : DAYS[days]!, menuOf('Posted', () => [pick('Any time', { days: null }), ...Object.entries(DAYS).map(([days, label]) => pick(label, { days: Number(days) }))]))}
              {chip('Rating', fit === null ? null : ratingName(fit), menuOf('Rating', () => [pick('Any rating', { fit: null }), ...[...FITS, NOT_RATED].map((stars) => pick(ratingName(stars), { fit: stars }))]))}
              <button type="button" className={`chip${moreCount ? ' on' : ''}`} aria-haspopup="dialog" onClick={(event) => setFiltering(event.currentTarget.getBoundingClientRect())}>
                <Icon of={faFilter} />
                More filters {moreCount > 0 && <small>{moreCount}</small>}
              </button>
              {withClaude.length > 0 && (
                <button type="button" className={`chip${isOnlyClaude ? ' on' : withClaude.some(({ id }) => asks.get(id)!.state === 'needs') ? ' needs-you' : ''}`} aria-pressed={isOnlyClaude} onClick={() => (setIsClaudeOnly(!isOnlyClaude), setShown(PAGE))}>
                  <ClaudeIcon />
                  With Claude <small>{withClaude.length}</small>
                </button>
              )}
              {isNarrowed && (
                <button type="button" className="chip ghost" onClick={clear}>
                  Clear
                </button>
              )}
            </div>
          )}
          {inPile.length > 0 && categories.length > 0 && (
            <Choices
              isSmall
              label="Categories"
              chosen={category}
              onChoose={(id) => narrow({ category: category === id ? null : id })}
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
                <button type="button" className="ghost" onClick={clear}>
                  Clear the filters
                </button>
              )}
            </p>
          ) : (
            <ListTable headings={[{ label: 'Job', sort: 'title' }, ...columns]} sort={sort} onSort={setSort} pick={firsts.length > 0 ? { isOn: chosen.length > 0 && firsts.every(({ id }) => picked.has(id)), label: pickable.length > MOST ? `Pick the first ${MOST}` : 'Pick all of them', onChange: (isOn) => setPicked(new Set(isOn ? firsts.map(({ id }) => id) : [])) } : undefined}>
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
                  pick={firsts.length > 0 ? { isOn: canDraft(job) && picked.has(job.id), isOff: !canDraft(job), label: `${canDraft(job) ? 'Pick' : "Can't pick"} ${job.title} at ${job.company}`, onChange: (isOn) => pickOne(job.id, isOn) } : undefined}
                  menuFor={`${job.title} at ${job.company}`}
                  onMenu={menuOf(job.title, itemsOf(job))}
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
          {chosen.length > 0 && (
            <div className="list-bar" role="status">
              <strong>{chosen.length} picked</strong>
              <button type="button" className="claude-button primary" disabled={chosen.length > MOST} onClick={() => draft(chosen)}>
                <ClaudeIcon />
                Draft with Claude
              </button>
              <button type="button" className="ghost" onClick={() => setPicked(new Set())}>
                Clear
              </button>
              {chosen.length > MOST && <small className="warning">{MOST} at most</small>}
            </div>
          )}
        </>
      )}
      {drafting && <DraftJobs key={drafting.map(({ id }) => id).join()} jobs={drafting} onAsked={() => (setPicked(new Set()), void readAsks())} onClose={() => setDrafting(null)} />}
      {open && (
        <JobDetails job={open} nameOf={nameOf} onClose={() => setOpened(null)}>
          {canDraft(open) && (
            <button type="button" className="claude-button" onClick={() => draft([open])}>
              <ClaudeIcon />
              Draft with Claude
            </button>
          )}
          {canFavor(open) && (
            <button type="button" className="with-icon solid gold" onClick={() => favor(open)}>
              <Icon of={faHeart} />
              {favorLabel(open)}
            </button>
          )}
          {isUndecidedPile(pileOf(open)) && canDecide(open) && (
            <>
              <button type="button" className="with-icon solid green" onClick={() => void applied(open)}>
                <Icon of={faCheck} />
                I applied
              </button>
              <button type="button" className="with-icon solid red" onClick={() => reject(open)}>
                <Icon of={faXmark} />
                Reject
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
      {filtering && <Filters jobs={inPile} filters={filters} anchor={filtering} onChange={narrow} onClose={() => setFiltering(null)} />}
      {filing && <ChooseCategory job={filing} categories={categories} onClose={() => setFiling(null)} onChoose={(id) => (setFiling(null), void act(filing, () => setCategory(filing, id)))} />}
      {rejecting && <Reject job={rejecting} onClose={() => setRejecting(null)} onReject={(why) => (setRejecting(null), void act(rejecting, () => rejectJob(rejecting, why)))} />}
    </>
  );
}

/** How many of them are picked. */
const filterCountOf = (filters: Partial<JobFilters>) => Object.values(filters).filter((one) => one !== null).length;

/** The filters that matter less than the ones with a button of their own. */
function Filters({ jobs, filters, anchor, onChange, onClose }: { jobs: Job[]; filters: JobFilters; anchor: DOMRect; onChange: (change: Partial<JobFilters>) => void; onClose: () => void }) {
  const narrow = useNarrow();
  const pick = (label: string, value: string | number | null, options: [string, string][], change: (value: string | null) => Partial<JobFilters>) => (
    <label className="field">
      <span>{label}</span>
      <select value={value ?? ''} onChange={(event) => onChange(change(event.target.value || null))}>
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
    <Popover title="More filters" anchor={anchor} sheet={narrow} onClose={onClose}>
      {pick('Posted or edited', filters.editedDays, Object.entries(DAYS), (value) => ({ editedDays: value ? Number(value) : null }))}
      {pick('On-site or remote', filters.isRemote === null ? null : String(filters.isRemote), Object.entries(PLACES), (value) => ({ isRemote: value ? value === 'true' : null }))}
      {pick('Eligibility', filters.reach, Object.entries(REACH), (reach) => ({ reach }))}
      {pick('Kind of work, from its title', filters.role, same(rolesOf(jobs)), (role) => ({ role }))}
      {pick('Found on', filters.source, same(sourcesOf(jobs)), (source) => ({ source }))}
      <div className="row modal-actions">
        <button type="button" onClick={() => onChange({ ...NO_FILTERS, category: filters.category, fit: filters.fit, days: filters.days })}>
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
  const valueOf: Record<SortBy, (miss: Miss) => string | null> = { title: ({ title }) => title, company: ({ company }) => company, fit: () => null, obstacles: () => null, posted: ({ posted_at }) => posted_at, when: ({ found_at }) => found_at, status: ({ reason }) => REASONS[reason] };
  const all = found && (reason ? (found.counts[reason] ?? 0) : sumOf(found.counts));
  const list = found?.list && orderBy(found.list, sort.down, valueOf[sort.by]);
  const columns: Column<Miss, SortBy>[] = [
    {
      label: 'Company',
      sort: 'company',
      show: ({ company, location, url }) => <Company name={company} location={location} onOpen={() => openPage(url)} />,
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
