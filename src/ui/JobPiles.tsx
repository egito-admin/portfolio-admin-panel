/**
 * The jobs in piles: new, favorites, rejected, and the ones that didn't match, which are there to see
 * whether the filter is too strict. The applications have a list of their own (JobTracker.tsx).
 * A row only has what decides whether to open the job. The rest is in
 * its window (JobDetails.tsx) and its menu.
 */
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { stop } from '../claude.ts';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { faChevronDown } from '@fortawesome/free-solid-svg-icons/faChevronDown';
import { faFilter } from '@fortawesome/free-solid-svg-icons/faFilter';
import { faHeart } from '@fortawesome/free-solid-svg-icons/faHeart';
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus';
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark';
import { orderBy } from '../content/order.ts';
import { ago, madeOn } from '../content/time.ts';
import { loadCategories, type Category } from '../cv/api.ts';
import { keepMiss, rejectJob, setCategory, setFavorite, takeBack } from '../jobs/api.ts';
import { loadGoing, sendJob } from '../jobs/tracker.ts';
import { DAYS, editedLater, FITS, NO_FILTERS, NOT_RATED, passes, pileOf, rolesOf, sourcesOf, type JobFilters, type Pile } from '../jobs/filters.ts';
import { ASK, MOST } from '../jobs/draft.ts';
import { isByFilter, type ShownJob } from '../jobs/proposals.ts';
import { isUndecided } from '../jobs/track.ts';
import { PLACES, REACH, REASONS, weightOf, type Job, type Miss, type Reason } from '../jobs/stats.ts';
import { useAskedJob, type AskedJob } from '../jobs/route.ts';
import { useAsks, type useJobs } from '../jobs/useJobs.ts';
import { useMisses } from '../jobs/useMisses.ts';
import { usePeople } from '../people.ts';
import { Choices } from './Choices.tsx';
import { useConfirm } from './Confirm.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { CategoryIcon } from './CvList.tsx';
import { DraftJobs } from './DraftJobs.tsx';
import { JobDetails, recruitersAt } from './JobDetails.tsx';
import { AddJob, EditJob } from './JobForm.tsx';
import { KindIcon } from './KindIcon.tsx';
import { Cells, ListRow, ListTable, type Column, type Heading, type Sort } from './ListTable.tsx';
import { FilterField, ListTools, sortGroup, type FilterGroup } from './ListTools.tsx';
import { useMenu, type MenuItem } from './Menu.tsx';
import { Modal } from './Modal.tsx';
import { Obstacles } from './Obstacles.tsx';
import { Company } from './Place.tsx';
import { Popover } from './Popover.tsx';
import { useRateJobs } from './RateJobs.tsx';
import { Icon } from './Sidebar.tsx';
import { BarActions } from './TopBar.tsx';
import { useNarrow } from './useNarrow.ts';
import { useStored } from './useStored.ts';

const MISSED = "Didn't match";
type Shown = Pile | typeof MISSED;
const PILES: Shown[] = ['New', 'Favorites', 'Rejected', MISSED];
/** Where nobody decided yet, so what fits best matters. */
const isUndecidedPile = (pile: Shown | null) => pile === 'New' || pile === 'Favorites';
type SortBy = 'title' | 'company' | 'fit' | 'obstacles' | 'posted' | 'when';
const NEWEST: Sort<SortBy> = { by: 'when', down: true };
const PAGE = 100;
const EMPTY: Record<Pile, string> = {
  New: 'No new jobs. What the search finds shows up here by itself.',
  Favorites: 'No favorites yet. The heart on a new job puts it here.',
  Rejected: 'Nothing was rejected. Posts older than a month, and on-site ones with no word about a visa, come here by themselves.',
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

export function JobPiles({ list: { jobs, error: failure, read }, asked }: { list: ReturnType<typeof useJobs>; asked: AskedJob }) {
  const [confirmDialog, confirm] = useConfirm();
  const [menu, menuOf] = useMenu();
  const [kept, setPile] = useStored<Shown>('job-pile', 'New');
  // The one that was chosen before can be gone.
  const pile = PILES.includes(kept) ? kept : 'New';
  const [filters, setFilters] = useState<JobFilters>(NO_FILTERS);
  const [filtering, setFiltering] = useState<DOMRect | null>(null);
  const [text, setText] = useState('');
  const [missed, setMissed] = useState<{ reason: Reason | null; many: number }>({ reason: null, many: PAGE });
  const misses = useMisses(text.trim(), missed.reason, pile === MISSED ? missed.many : 0);
  const [sort, setSort] = useState(NEWEST);
  const [missSort, setMissSort] = useState<Sort<MissSort>>({ by: 'when', down: true });
  const isPhone = useNarrow();
  const [shown, setShown] = useState(PAGE);
  const [opened, setOpened] = useState<string | null>(null);
  useAskedJob(asked, setOpened);
  const [rejecting, setRejecting] = useState<Job | null>(null);
  const [filing, setFiling] = useState<Job | null>(null);
  const { asks, readAsks } = useAsks();
  const [isClaudeOnly, setIsClaudeOnly] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [isAdding, setIsAdding] = useState(false);
  const [editing, setEditing] = useState<Job | null>(null);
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
    const yes = await confirm({ title: 'Did you send this application?', body: <p>{job.title} at {job.company} goes to Applications under your name, from today. It can't go back to New.</p>, action: 'I sent it' });
    if (yes) await act(job, async () => sendJob(job, await loadGoing(job)));
  };
  const reject = (job: Job) => (setOpened(null), setRejecting(job));
  const putBack = (job: Job) => void act(job, () => takeBack(job));
  const edit = (job: Job) => (setOpened(null), setEditing(job));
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
  const whenOf = (job: Job) => (isUndecidedPile(pile) ? job.found_at : job.status_at);
  const valueOf: Record<SortBy, (job: Job) => string | null> = {
    title: ({ title }) => title,
    company: ({ company }) => company,
    fit: ({ fit }) => (fit === null ? null : String(fit)),
    // The least in the way first.
    obstacles: ({ blockers }) => weightOf(blockers),
    posted: ({ posted_at }) => posted_at,
    when: whenOf,
  };
  const now = Date.now();
  // Among equals, like the ones with 5 stars, the newest go first.
  const list = orderBy(orderBy(inPile.filter((job) => passes(job, filters, now)), true, whenOf), sort.down, valueOf[sort.by]);
  const isUnrated = (job: ShownJob) => job.fit === null && isUndecidedPile(pileOf(job));
  // How many a category or a folder would show, with everything else that's picked.
  const countWith = (more: Partial<JobFilters>) => inPile.filter((job) => passes(job, { ...filters, ...more }, now)).length;
  const { category, fit, days, ...more } = filters;
  const isNarrowed = filterCountOf(filters) > 0 || isOnlyClaude;
  const clear = () => (setFilters(NO_FILTERS), setIsClaudeOnly(false));
  const moreCount = filterCountOf(more);
  const narrow = (change: Partial<JobFilters>) => (setFilters((now) => ({ ...now, ...change })), setShown(PAGE));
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
    pile === 'Rejected'
      ? { label: 'Why', show: ({ status_note }: ShownJob) => status_note || <span className="none">Not said</span> }
      : { label: 'Obstacles', sort: 'obstacles' as const, show: ({ blockers }: ShownJob) => (blockers.length ? <Obstacles all={blockers} most={3} /> : <span className="none">None found</span>) },
    { label: 'Posted', sort: 'posted', isNewestFirst: true, show: (job) => <Posted job={job} isMarked={isUndecidedPile(pile)} /> },
    { label: { New: 'Found', Favorites: 'Found', Rejected: 'Rejected', [MISSED]: '' }[pile], sort: 'when', isNewestFirst: true, show: (job) => <When at={whenOf(job)} by={isUndecidedPile(pile) ? undefined : isByFilter(job) ? 'the filter' : nameOf(job.rejected_by)} /> },
  ];
  const headings = [{ label: 'Job', sort: 'title' as const }, ...columns];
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
      job.category && (
        <span key="category" className="badge">
          {job.category}
        </span>
      ),
    ].filter(Boolean);
  const canDecide = (job: ShownJob) => busy !== job.id && !isUndecided(job);
  const canFavor = (job: ShownJob) => busy !== job.id && isUndecidedPile(pileOf(job));
  const favorLabel = (job: Job) => (job.is_favorite ? 'Not a favorite' : 'Favorite');
  /** One that Claude is at has its request already. */
  const canDraft = (job: ShownJob) => canFavor(job) && asks.get(job.id)?.state !== 'working';
  const draft = (jobs: ShownJob[]) => (setOpened(null), setDrafting(jobs));
  const pickable = list.filter(canDraft);
  const chosen = pickable.filter(({ id }) => picked.has(id));
  const firsts = pickable.slice(0, MOST);
  const pickOne = (id: string, isOn: boolean) => setPicked(new Set(isOn ? [...picked, id] : [...picked].filter((other) => other !== id)));
  const itemsOf = (job: ShownJob) => (): MenuItem[] => [
    { label: 'Open', run: () => setOpened(job.id) },
    ...(job.url ? [visit('Go to the post ↗', job.url)] : []),
    { label: 'Edit', run: () => edit(job) },
    { label: 'Category', run: () => setFiling(job) },
    ...(pile === 'Rejected' ? [] : [null, ...job.people.flatMap(({ name, url }) => (url ? [visit(`See ${name} ↗`, url)] : [])), visit('Find recruiters there ↗', recruitersAt(job.company))]),
    ...(canFavor(job) || (isUndecidedPile(pile) && canDecide(job)) ? [null] : []),
    ...(canDraft(job) ? [{ label: 'Draft with Claude', run: () => draft([job]) }] : []),
    ...(asks.get(job.id)?.state === 'asked' ? [{ label: "Don't draft it", run: () => void act(job, () => stop(asks.get(job.id)!.id).then(readAsks)) }] : []),
    ...(canFavor(job) ? [{ label: favorLabel(job), color: 'gold' as const, icon: faHeart, run: () => favor(job) }] : []),
    ...(isUndecidedPile(pile) && canDecide(job) ? [{ label: 'I applied', color: 'green' as const, icon: faCheck, run: () => void applied(job) }, { label: 'Reject', color: 'red' as const, icon: faXmark, run: () => reject(job) }] : []),
    ...(pile === 'Rejected' && canDecide(job) ? [null, { label: 'Put back', run: () => putBack(job) }] : []),
  ];
  const open = jobs?.find((job) => job.id === opened);
  const { canRate, about, rate, rateBox } = useRateJobs(jobs && jobs.filter(isUnrated).length);

  const openPile = (id: Shown) => (setPile(id), setPicked(new Set()), setShown(PAGE), clear(), setSort(NEWEST), setMissed({ reason: null, many: PAGE }));
  const piles = PILES.map((id) => ({
    id,
    label: id,
    count: id === MISSED ? misses.found && sumOf(misses.found.counts) : jobs && found.filter((job) => pileOf(job) === id).length,
    isAside: id === 'Rejected' || id === MISSED,
  }));
  const needsYou = withClaude.some(({ id }) => asks.get(id)!.state === 'needs');
  const claudeChip = (
    <button type="button" className={`chip${isOnlyClaude ? ' on' : needsYou ? ' needs-you' : ''}`} aria-pressed={isOnlyClaude} onClick={() => (setIsClaudeOnly(!isOnlyClaude), setShown(PAGE))}>
      <ClaudeIcon />
      With Claude <small>{withClaude.length}</small>
    </button>
  );
  /** One of the filters, with how many each of its options would leave. */
  const groupOf = <Name extends keyof JobFilters>(label: string, name: Name, options: { id: string; value: JobFilters[Name]; label: string; icon?: ReactNode }[]): FilterGroup => ({
    label,
    options: options.map(({ value, ...option }) => ({ ...option, count: countWith({ [name]: value }) })),
    chosen: options.find(({ value }) => value === filters[name])?.id ?? null,
    usual: null,
    onChoose: (id) => narrow({ [name]: options.find((option) => option.id === id)?.value ?? null }),
  });
  const groupsOnPhone = (): FilterGroup[] => [
    { label: 'Show', options: piles, chosen: pile, usual: 'New', onChoose: openPile },
    ...(pile === MISSED
      ? [{ label: "Why it didn't match", options: reasonsOf(misses.found), chosen: missed.reason, usual: null, onChoose: (reason: Reason | null) => setMissed({ reason, many: PAGE }) }, sortGroup(MISS_HEADINGS, missSort, setMissSort)]
      : [
          ...(categories.length ? [groupOf('Category', 'category', [...categories.map((one) => ({ id: one.id, value: one.name, label: one.name, icon: <CategoryIcon category={one} /> })), { id: 'none', value: '', label: 'No category' }])] : []),
          groupOf('Posted', 'days', Object.entries(DAYS).map(([days, label]) => ({ id: days, value: Number(days), label }))),
          groupOf('Rating', 'fit', [...FITS, NOT_RATED].map((stars) => ({ id: String(stars), value: stars, label: ratingName(stars) }))),
          ...(withClaude.length ? [{ label: 'Claude', options: [{ id: 'on', label: 'With Claude', icon: <ClaudeIcon />, count: withClaude.length }], chosen: isOnlyClaude ? 'on' : null, usual: null, onChoose: (id: string | null) => (setIsClaudeOnly(id !== null), setShown(PAGE)) }] : []),
          ...moreFilters(inPile, filters, narrow),
          sortGroup(headings, sort, setSort),
        ]),
  ];

  return (
    <>
      {confirmDialog}
      {menu}
      {rateBox}
      {isPhone ? (
        <>
          <BarActions>
            <button type="button" className="primary" onClick={() => setIsAdding(true)}>
              Add job
            </button>
          </BarActions>
          <ListTools label="Search jobs" text={text} onText={setText} groups={groupsOnPhone()} more={canRate ? [{ label: 'Rate with Claude', run: rate }] : []}>
          {/* What waits for someone isn't left behind a button. */}
          {needsYou && !isOnlyClaude && claudeChip}
          </ListTools>
        </>
      ) : (
        <>
          <div className="list-tools">
            <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search titles, companies and places" aria-label="Search jobs" />
            <button type="button" className="with-icon" onClick={() => setIsAdding(true)}>
              <Icon of={faPlus} />
              Add job
            </button>
          </div>
          <Choices label="Which jobs to show" chosen={pile} onChoose={openPile} options={piles}>
            <button type="button" className="claude-button" disabled={!canRate} title={about} onClick={rate}>
              <ClaudeIcon />
              Rate ★ with Claude
            </button>
          </Choices>
        </>
      )}
      {(error ?? failure) && <p className="error">{error ?? failure}</p>}
      {pile === MISSED ? (
        <MissList {...misses} {...missed} sort={missSort} isPhone={isPhone} onSort={setMissSort} onAsk={setMissed} onKeep={keep} />
      ) : !jobs ? (
        !failure && <p className="empty">Loading…</p>
      ) : (
        <>
          {!isPhone && inPile.length > 0 && (
            <div className="chips list-chips" role="group" aria-label="Filters">
              {chip('Posted', days === null ? null : DAYS[days]!, menuOf('Posted', () => [pick('Any time', { days: null }), ...Object.entries(DAYS).map(([days, label]) => pick(label, { days: Number(days) }))]))}
              {chip('Rating', fit === null ? null : ratingName(fit), menuOf('Rating', () => [pick('Any rating', { fit: null }), ...[...FITS, NOT_RATED].map((stars) => pick(ratingName(stars), { fit: stars }))]))}
              <button type="button" className={`chip${moreCount ? ' on' : ''}`} aria-haspopup="dialog" onClick={(event) => setFiltering(event.currentTarget.getBoundingClientRect())}>
                <Icon of={faFilter} />
                More filters {moreCount > 0 && <small>{moreCount}</small>}
              </button>
              {withClaude.length > 0 && claudeChip}
              {isNarrowed && (
                <button type="button" className="chip ghost" onClick={clear}>
                  Clear
                </button>
              )}
            </div>
          )}
          {!isPhone && inPile.length > 0 && categories.length > 0 && (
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
            <ListTable headings={headings} sort={sort} onSort={setSort} isSortedElsewhere={isPhone} pick={firsts.length > 0 ? { isOn: chosen.length > 0 && firsts.every(({ id }) => picked.has(id)), label: pickable.length > MOST ? `Pick the first ${MOST}` : 'Pick all of them', onChange: (isOn) => setPicked(new Set(isOn ? firsts.map(({ id }) => id) : [])) } : undefined}>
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
        <JobDetails job={open} nameOf={nameOf} onClose={() => setOpened(null)} onEdit={() => edit(open)}>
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
      {isAdding && <AddJob onClose={() => setIsAdding(false)} onAdded={(id) => (setIsAdding(false), void read().then(() => setOpened(id)))} />}
      {editing && <EditJob key={editing.id} job={editing} onClose={() => (setEditing(null), setOpened(editing.id))} onSaved={() => (setEditing(null), void read().then(() => setOpened(editing.id)))} />}
      {filtering && <Filters jobs={inPile} filters={filters} anchor={filtering} onChange={narrow} onClose={() => setFiltering(null)} />}
      {filing && <ChooseCategory job={filing} categories={categories} onClose={() => setFiling(null)} onChoose={(id) => (setFiling(null), void act(filing, () => setCategory(filing, id)))} />}
      {rejecting && <Reject job={rejecting} onClose={() => setRejecting(null)} onReject={(why) => (setRejecting(null), void act(rejecting, () => rejectJob(rejecting, why)))} />}
    </>
  );
}

/** How many of them are picked. */
const filterCountOf = (filters: Partial<JobFilters>) => Object.values(filters).filter((one) => one !== null).length;

/** The filters that matter less than the ones with a button of their own. */
function moreFilters(jobs: Job[], filters: JobFilters, onChange: (change: Partial<JobFilters>) => void): FilterGroup[] {
  const field = (label: string, value: string | number | null, options: [string, string][], change: (value: string | null) => Partial<JobFilters>, inBubble = (name: string) => name): FilterGroup => ({
    label,
    options: options.map(([id, name]) => ({ id, label: name, bubble: inBubble(name) })),
    chosen: value === null ? null : String(value),
    usual: null,
    isField: true,
    onChoose: (id) => onChange(change(id)),
  });
  const same = (names: string[]) => names.map((name): [string, string] => [name, name]);
  return [
    field('Posted or edited', filters.editedDays, Object.entries(DAYS), (value) => ({ editedDays: value ? Number(value) : null }), (name) => `Posted or edited: ${name}`),
    field('On-site or remote', filters.isRemote === null ? null : String(filters.isRemote), Object.entries(PLACES), (value) => ({ isRemote: value ? value === 'true' : null })),
    field('Eligibility', filters.reach, Object.entries(REACH), (reach) => ({ reach })),
    field('Kind of work, from its title', filters.role, same(rolesOf(jobs)), (role) => ({ role })),
    field('Found on', filters.source, same(sourcesOf(jobs)), (source) => ({ source }), (name) => `Found on ${name}`),
  ];
}

/** Those filters, beside the button that opens them on a computer. */
function Filters({ jobs, filters, anchor, onChange, onClose }: { jobs: Job[]; filters: JobFilters; anchor: DOMRect; onChange: (change: Partial<JobFilters>) => void; onClose: () => void }) {
  return (
    <Popover title="More filters" anchor={anchor} onClose={onClose}>
      {moreFilters(jobs, filters, onChange).map((group) => (
        <FilterField key={group.label} {...group} />
      ))}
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

const WHYS = ['Not what I want to do', 'Asks for too much experience', 'The place or the visa', 'Too old', 'The pay', 'The company'];

export function Reject({ job, onClose, onReject }: { job: Job; onClose: () => void; onReject: (why: string) => void }) {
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

type MissSort = 'title' | 'company' | 'why' | 'posted' | 'when';
const MISS_HEADINGS: Heading<MissSort>[] = [
  { label: 'Job', sort: 'title' },
  { label: 'Company', sort: 'company' },
  { label: "Why it didn't match", sort: 'why' },
  { label: 'Posted', sort: 'posted', isNewestFirst: true },
  { label: 'Found', sort: 'when', isNewestFirst: true },
];
const reasonsOf = (found: ReturnType<typeof useMisses>['found']) => (Object.keys(REASONS) as Reason[]).map((id) => ({ id, label: REASONS[id], count: found && (found.counts[id] ?? 0) }));

interface MissProps extends Omit<ReturnType<typeof useMisses>, 'read'> {
  reason: Reason | null;
  many: number;
  sort: Sort<MissSort>;
  isPhone: boolean;
  onSort: (sort: Sort<MissSort>) => void;
  onAsk: (ask: { reason: Reason | null; many: number }) => void;
  onKeep: (miss: Miss) => void;
}

function MissList({ found, error, reason, many, sort, isPhone, onSort, onAsk, onKeep }: MissProps) {
  const [menu, menuOf] = useMenu();
  const valueOf: Record<MissSort, (miss: Miss) => string | null> = { title: ({ title }) => title, company: ({ company }) => company, posted: ({ posted_at }) => posted_at, when: ({ found_at }) => found_at, why: ({ reason }) => REASONS[reason] };
  const all = found && (reason ? (found.counts[reason] ?? 0) : sumOf(found.counts));
  const list = found?.list && orderBy(found.list, sort.down, valueOf[sort.by]);
  const cells: Record<MissSort, ((miss: Miss) => ReactNode) | null> = {
    title: null,
    company: ({ company, location, url }) => <Company name={company} location={location} onOpen={() => openPage(url)} />,
    why: ({ reason, why }) => (
      <>
        {REASONS[reason]}
        {why && <small>{why}</small>}
      </>
    ),
    posted: (miss) => <Posted job={miss} />,
    when: ({ found_at }) => <When at={found_at} />,
  };
  const columns = MISS_HEADINGS.flatMap((heading): Column<Miss, MissSort>[] => {
    const show = cells[heading.sort!];
    return show ? [{ ...heading, show }] : [];
  });
  return (
    <>
      {menu}
      {!isPhone && <Choices isSmall label="Why they didn't match" chosen={reason} onChoose={(id) => onAsk({ reason: reason === id ? null : id, many: PAGE })} options={reasonsOf(found)} />}
      <p className="hint">What the filter left out. If good jobs end up here, some of its words are too strict.</p>
      {error && <p className="error">{error}</p>}
      {!list ? (
        !error && <p className="empty">Loading…</p>
      ) : list.length === 0 ? (
        <p className="empty">No job here.</p>
      ) : (
        <ListTable headings={MISS_HEADINGS} sort={sort} onSort={onSort} isSortedElsewhere={isPhone}>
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
