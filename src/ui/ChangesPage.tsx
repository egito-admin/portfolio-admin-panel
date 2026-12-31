/**
 * The review board, like Decap CMS's editorial workflow: every saved change as a card, one per
 * game, setting, CV, letter or context file (groups.ts), in the column of where it stands.
 *
 *   Editing     saved, being worked on. Its author marks it ready for review.
 *   In review   an Admin approves it, or sends it back with a note.
 *   Approved    whoever publishes it moves it to Going live.
 *   Going live  one Publish makes everything there live.
 *
 * The steps are the same for every card, and only what's behind them differs (useMoves.ts). For
 * the site, moving to Going live commits to the draft branch, where the build gets checked, and
 * publishing merges that into main. The rest never leaves the database, and what Claude wants to
 * change about a job (jobs/proposals.ts) is final once it's approved. An edit takes a card
 * back (review.ts), except the site's files already on the draft, where it makes a new card.
 */
import { useCallback, useEffect, useState } from 'react';
import { draftStatus, type Change, type Member, type Status } from '../api.ts';
import { cardPath } from '../content/cardRoute.ts';
import { saverOf, type Subject } from '../content/claude.ts';
import { isAsking, type ClaudeNews } from '../content/claudeCards.ts';
import { coverFrom, coverOf } from '../content/cover.ts';
import { contextCards, editCards, editOfCard, filesOf, groupChanges, groupPaths, isSiteCard, kindOf, listDifference, proposalOfCard, withRequired, type CardFile, type CardKind, type Group } from '../content/groups.ts';
import { isHeavy, sizeLabel } from '../content/media.ts';
import { hasOtherMarkup, LINE_BREAK_FIELDS, pageTitle, readFields, splitBody, splitMdx } from '../content/mdx.ts';
import { newlyListed } from '../content/cvs.ts';
import { CVS_PATH, gameOf, GAME_PAGE, GAMES_DIR, HERO_PATH, ORDER_PATH, pagePath, TAGS_PATH } from '../content/paths.ts';
import { columnOf, sendBackOf, type Column } from '../content/review.ts';
import { emptyRolePages, pageMissingSections, readTags, tagProblems } from '../content/tags.ts';
import { ago } from '../content/time.ts';
import { companiesOf, type FoundWord } from '../content/avoid.ts';
import { isReady } from '../jobs/application.ts';
import { cardsOf } from '../jobs/proposals.ts';
import { useNews } from '../news.ts';
import { useMoves } from '../useMoves.ts';
import { BUILD_WAIT, useWorkspace } from '../workspace.tsx';
import { CardSteps, EditButton, RefusalBox, useMembers, useStep } from './CardSteps.tsx';
import { HistoryLink } from './ClaudeActions.tsx';
import { AnswerDialog, CardNews, ClaudeCard, PdfNotes, useBoardNews } from './ClaudeCards.tsx';
import { useHeld } from '../claude.ts';
import { HeldCard } from './ClaudeHolds.tsx';
import { Person } from './Person.tsx';
import { useConfirm } from './Confirm.tsx';
import { ApplicationCard } from './ApplicationCard.tsx';
import { JobProposalCard } from './JobProposals.tsx';
import { JobRatingsCard } from './JobRatings.tsx';
import { useCoverUrl } from './useCoverUrl.ts';
import { useNarrow } from './useNarrow.ts';
import { useUploadSizes } from './useUploadSizes.ts';
import { useWords } from './useWords.ts';
import { WordsButton } from './WordsToAvoid.tsx';

/** What the draft did to a file, as GitHub names it, with the color its label takes. */
const LIVE_KIND: Record<string, { label: string; tone: CardFile['tone'] }> = {
  added: { label: 'Added', tone: 'file' },
  modified: { label: 'Edited', tone: 'text' },
  removed: { label: 'Deleted', tone: 'delete' },
  renamed: { label: 'Renamed', tone: 'text' },
};

const COLUMNS: { id: Column; title: string; hint: string }[] = [
  { id: 'editing', title: 'Editing', hint: 'Saved edits being worked on show up here.' },
  { id: 'review', title: 'In review', hint: 'Cards marked ready wait here for an Admin.' },
  { id: 'approved', title: 'Approved', hint: 'Approved cards wait here to be moved to Going live.' },
  { id: 'live', title: 'Going live', hint: 'Cards here are ready to be published.' },
];

const when = (iso: string) => new Date(iso).toLocaleString();
const shortPath = (path: string) => (path.startsWith(`${GAMES_DIR}/`) ? path.slice(GAMES_DIR.length + 1) : path);

export function ChangesPage() {
  const ws = useWorkspace();
  const narrow = useNarrow();
  const { mayPublish, goLive, publish } = useMoves();
  const { roles, who } = useMembers();
  const { busy, error, step } = useStep();
  const uploadSizes = useUploadSizes();
  const wordCheck = useWords(ws.changes.filter((change) => change.kind !== 'delete').map(({ path, content }) => ({ path, content })));
  const wordsIn = (group: Group) => wordCheck.found.filter((word) => group.changes.some((change) => change.path === word.path));
  const [status, setStatus] = useState<Status | null>(null);
  /** Approved cards that were unticked, so they stay when the others move to Going live. */
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [confirmDialog, confirm] = useConfirm();
  const { shown, news, own } = useBoardNews();
  const waitingForYes = useHeld();
  /** The request whose answer is open over the board. */
  const [reading, setReading] = useState<string | null>(null);

  const refreshStatus = useCallback(() => {
    draftStatus().then(setStatus, () => setStatus(null));
  }, []);
  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useNews('site', refreshStatus);

  // While the draft's check runs, look again every so often. GitHub takes a moment to start
  // it, and a commit from before there was one never gets it, so it's not waited for forever.
  const draft = status?.files.length ? status.draft : null;
  const checks = status?.checks;
  useEffect(() => {
    if (!draft || (checks !== 'pending' && checks !== 'missing')) return;
    const since = Date.now();
    const timer = setInterval(() => {
      if (checks === 'missing' && Date.now() - since > BUILD_WAIT) clearInterval(timer);
      else refreshStatus();
    }, 10000);
    return () => clearInterval(timer);
  }, [draft, checks, refreshStatus]);

  const titleOf = (slug: string) => pageTitle(ws.textOf(pagePath(slug)) ?? ws.branchText(pagePath(slug))) ?? slug;

  const groups = groupChanges(ws.changes, titleOf);
  /** With what changes in the library and in the career context. */
  const allCards = [...groups, ...editCards(ws.cvEdits, (id) => news.get(id)?.undecided ?? []), ...contextCards(ws.proposals)];
  const inColumn = (column: Column) => {
    const cards = allCards.filter((group) => columnOf(group.changes) === column);
    // A card with a question from Claude comes first, so it isn't missed.
    return [...cards.filter(({ id }) => isAsking(news.get(id))), ...cards.filter(({ id }) => !isAsking(news.get(id)))];
  };
  /** Claude's own cards, which only have an answer to read. */
  const claudesIn = (column: Column) => (column === 'editing' ? own.map((id) => ({ id, news: news.get(id)! })) : []);
  /** What's on the draft branch. */
  const onDraft = status?.draft ? groupPaths(status.files.map((file) => file.path), titleOf) : [];
  const liveKinds = new Map(status?.files.map((file) => [file.path, file.status]));

  // What moves to Going live next: the approved cards left ticked, plus any card they can't go
  // without (a new or deleted game, the game order, the hero's games and the tags), which has to be approved too.
  const approved = inColumn('approved').filter(({ id }) => mayPublish(id));
  const siteTags = readTags(ws.branchText(TAGS_PATH));
  const listChanges = listDifference(ws.branchText(ORDER_PATH), ws.textOf(ORDER_PATH));
  const heroChanges = listDifference(ws.branchText(HERO_PATH), ws.textOf(HERO_PATH));
  const { ids, forced } = withRequired(new Set(approved.map((group) => group.id).filter((id) => !held.has(id))), groups, listChanges, heroChanges, ws.changeOf(TAGS_PATH) && siteTags && ws.tags ? { before: siteTags, after: ws.tags, branchText: ws.branchText } : undefined, newlyListed(ws.branchText(CVS_PATH), ws.textOf(CVS_PATH)));
  const moving = allCards.filter((group) => ids.has(group.id));
  const notApproved = moving.filter((group) => columnOf(group.changes) !== 'approved');
  const outgoing = moving.filter(({ id }) => isSiteCard(id)).flatMap((group) => group.changes);
  const say = (names: string[]) => (names.length === 1 ? names[0] : `${names.length} cards`);

  // What Publish takes: everything in Going live, the site's part once its build passed.
  const waitingLive = inColumn('live').filter(({ id }) => mayPublish(id));
  const draftCards = onDraft.filter(({ id }) => mayPublish(id));
  const isBuilt = status?.checks === 'success';
  const publishable = [...waitingLive, ...(isBuilt ? draftCards : [])].map(({ label }) => label);

  // The site as this leaves it: the pages it takes as saved, the others as they are on the branch.
  const outgoingPaths = new Map(outgoing.map((change) => [change.path, change]));
  const nextTags = outgoingPaths.has(TAGS_PATH) ? ws.tags : siteTags;
  const branchPages = (ws.content?.files ?? []).filter((file) => GAME_PAGE.test(file.path)).map((file) => file.path);
  const nextPages = new Map(
    [...new Set([...branchPages, ...outgoingPaths.keys()])].filter((path) => GAME_PAGE.test(path)).flatMap((path) => {
      const change = outgoingPaths.get(path);
      const text = change ? (change.kind === 'text' ? (change.content ?? '') : undefined) : ws.branchText(path);
      return text === undefined ? [] : [[path, text] as const];
    }),
  );

  // Pages that would stop the site from building. Their cards wait until they're fixed,
  // rather than making a draft that's sure to fail its checks. A page that isn't going out
  // can still break: one left with a tag that's deleted here.
  const broken = [...nextPages].flatMap(([path, text]) => {
    const slug = gameOf(path)!;
    const reasons: string[] = [];
    const gone = nextTags ? tagProblems(text, nextTags) : [];
    const unknown = gone.filter((id) => !Object.hasOwn(nextTags!, id));
    const notSole = gone.filter((id) => Object.hasOwn(nextTags!, id));
    if (unknown.length) reasons.push(`it still has ${unknown.join(', ')}, which won't be ${unknown.length === 1 ? 'a tag' : 'tags'} on the site`);
    if (notSole.length) reasons.push(`it marks ${notSole.join(', ')} as Sole, which only works for its own roles`);
    if (outgoingPaths.has(path)) {
      const page = splitMdx(text);
      const errors = ws.checkWriteUp(splitBody(page.body).text).filter((problem) => problem.severity === 'error').length;
      const fields = readFields(page.frontmatter);
      if (errors) reasons.push(`${errors} problem${errors === 1 ? '' : 's'} in its write-up`);
      const cover = coverFrom(fields.img);
      if (cover === null || !ws.exists(cover)) reasons.push("its cover (the img field) isn't a picture in the media");
      if (LINE_BREAK_FIELDS.some((field) => hasOtherMarkup(fields[field]))) reasons.push('HTML in its title or descriptions');
      for (const { role, section } of ws.schema ? pageMissingSections(text, ws.schema) : []) reasons.push(`its tags put it on /${role}/, and it has no "${section}" section`);
    }
    return reasons.length ? [{ path, slug, reasons }] : [];
  });
  const emptied = outgoing.length && ws.schema ? emptyRolePages([...nextPages.values()], ws.schema) : [];

  /** Cards with a private name in them, which the commit would refuse. */
  const exposed = moving.filter((group) => wordsIn(group).some((word) => word.company === null));

  const moveOn = () =>
    step('move', async () => {
      try {
        await goLive(moving);
        setHeld(new Set());
      } finally {
        refreshStatus();
      }
    });

  const release = async () => {
    const yes = await confirm({
      title: `Publish ${say(publishable)}?`,
      body: publishable.length > 1 ? <ul>{publishable.map((label) => <li key={label}>{label}</li>)}</ul> : <p>It goes live now.</p>,
      action: 'Publish',
    });
    if (!yes) return;
    await step('publish', () => publish(waitingLive, isBuilt && draftCards.length > 0).finally(refreshStatus));
  };

  const discard = async (change: Change) => {
    const yes = await confirm({ title: 'Discard this change?', body: <p>The saved change to <code>{change.path}</code> is thrown away, and the file goes back to how the draft branch has it. This can't be undone.</p>, action: 'Discard' });
    if (yes) await step(change.path, () => ws.discard(change));
  };

  return (
    <div className="page board-page">
      {confirmDialog}
      <div className="page-head">
        <h1>Changes</h1>
        <p>One card per game, CV, letter, setting or context file, and per application or change to a job. Anyone allowed can still edit a card until it's published.</p>
        <WordsButton onSaved={wordCheck.again} />
        <HistoryLink />
      </div>
      <RefusalBox error={error} />
      <AnswerDialog one={shown.find(({ request }) => request.id === reading)} onClose={() => setReading(null)} />
      {wordCheck.error && <p className="hint">The words to avoid couldn't be looked for: {wordCheck.error}</p>}

      <div className="board">
        {COLUMNS.map((column) => {
          const cards = inColumn(column.id);
          const claudes = claudesIn(column.id);
          const heldRequests = column.id === 'editing' ? waitingForYes : [];
          // They have only one step: approving one makes it so.
          const jobs = cardsOf(column.id === 'review' ? ws.jobProposals.filter((proposal) => !isReady(proposal)) : []);
          const applications = column.id === 'review' ? ws.applications : [];
          const count = applications.length + cards.length + claudes.length + heldRequests.length + jobs.count + (column.id === 'live' ? onDraft.length : 0);
          const claudeCards = (asking: boolean) => claudes.filter((card) => isAsking(card.news) === asking).map((card) => <ClaudeCard key={card.id} news={card.news} onRead={setReading} />);
          return (
            <details key={column.id} className={`board-column ${column.id}`} open={!narrow || count > 0}>
              <summary title={column.hint}>
                <span className="board-dot" />
                <strong>{column.title}</strong>
                <span className="count">{count}</span>
              </summary>

              {column.id === 'live' && <LiveStatus status={status} waiting={onDraft.map(({ label }) => label)} />}
              {count === 0 && <p className="board-empty">{column.hint}</p>}

              {heldRequests.map((request) => <HeldCard key={request.id} request={request} />)}
              {claudeCards(true)}
              {column.id !== 'live' && cards.map((group) => (
                <Card key={group.id} group={group} who={who} busy={busy} roles={roles} canPick={mayPublish(group.id)} held={held} setHeld={setHeld} forced={forced.get(group.id)} step={step} discard={discard} uploadSizes={uploadSizes} words={wordsIn(group)} news={news.get(group.id)} onRead={setReading} />
              ))}
              {applications.map((application) => <ApplicationCard key={application.job.id} application={application} />)}
              {jobs.ratings.length > 0 && <JobRatingsCard ratings={jobs.ratings} />}
              {jobs.others.map((proposal) => <JobProposalCard key={proposal.id} proposal={proposal} />)}
              {claudeCards(false)}
              {column.id === 'live' && cards.map((group) => <LiveCard key={group.id} id={group.id} label={group.label} what={group.what} files={filesOf(group)} />)}
              {column.id === 'live' &&
                onDraft.map(({ id, label, paths }) => (
                  <LiveCard
                    key={id}
                    id={id}
                    label={label}
                    files={paths.map((path) => {
                      const { label: what, tone } = LIVE_KIND[liveKinds.get(path) ?? ''] ?? LIVE_KIND.modified!;
                      return { file: path, name: path, what, tone };
                    })}
                  />
                ))}

              {column.id === 'approved' && approved.length > 0 && (
                <div className="board-publish">
                  {notApproved.length > 0 && (
                    <p className="board-callout warn">
                      Approve {notApproved.map((group) => group.label).join(', ')} too. {[...new Set(notApproved.map((group) => forced.get(group.id)))].join(' ')}
                    </p>
                  )}
                  {exposed.length > 0 && <p className="board-callout bad">Take the private names out of {exposed.map((group) => group.label).join(', ')} first. The draft is public too.</p>}
                  {outgoing.length > 0 && !wordCheck.listed && <p className="board-callout warn">No private names are listed, so nothing looks for them.</p>}
                  {emptied.length > 0 && <p className="board-callout bad">No game would be left on {emptied.map((role) => `/${role}/`).join(' or ')}, which stops the site from building. Give one of its tags back to a game.</p>}
                  {broken.length > 0 && (
                    <div className="board-callout bad">
                      <p>These pages would stop the site from building:</p>
                      <ul>
                        {broken.map((page) => (
                          <li key={page.path}>
                            <a href={`#/games/${page.slug}`}>{titleOf(page.slug)}</a>: {page.reasons.join(', and ')}.
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <button type="button" className="primary board-wide" disabled={busy !== null || moving.length === 0 || notApproved.length > 0 || exposed.length > 0 || broken.length > 0 || emptied.length > 0} onClick={moveOn}>
                    {busy === 'move' ? 'Moving…' : `Move ${say(moving.map(({ label }) => label))} to Going live`}
                  </button>
                </div>
              )}

              {column.id === 'live' && publishable.length > 0 && (
                <button type="button" className="primary board-wide" disabled={busy !== null} onClick={release}>
                  {busy === 'publish' ? 'Publishing…' : `Publish ${say(publishable)}`}
                </button>
              )}
            </details>
          );
        })}
      </div>
    </div>
  );
}

export const KIND_LABEL: Record<CardKind, string> = { game: 'Game', settings: 'Settings', cv: 'CV PDF', edit: 'CV', context: 'Context', code: 'Code' };

/** A card's colored label, left out where it would only repeat the title (Code). */
export const Label = ({ kind, title, what = KIND_LABEL[kind] }: { kind: CardKind; title: string; what?: string }) => (what === title ? null : <span className={`board-label ${kind}`}>{what}</span>);

/** The words of one company found in a card's files, or the private names, each once. */
const namesOf = (words: FoundWord[], company: string | null) => [...new Set(words.filter((word) => word.company === company).map((word) => `"${word.text}"`))].join(', ');

interface CardProps {
  group: Group;
  who: (id: string | null) => string;
  busy: string | null;
  roles: Map<string, Member['role']>;
  /** Whether this person moves it to Going live, so can leave it out. */
  canPick: boolean;
  held: Set<string>;
  setHeld: (next: Set<string>) => void;
  forced: string | undefined;
  step: (id: string, run: () => Promise<unknown>) => Promise<void>;
  discard: (change: Change) => Promise<void>;
  uploadSizes: ReadonlyMap<string, number>;
  /** The words to avoid found in its files. */
  words: FoundWord[];
  /** What Claude has to say on it, and opening an answer whole. */
  news: ClaudeNews | undefined;
  onRead: (request: string) => void;
}

/**
 * One game or setting on the board, laid out like a Trello card: cover, label, title, then
 * a footer of who and when. The column already says where it stands, so the card shows the
 * people as avatars (hover for names) and offers one main step, with the rest as quiet links.
 */
function Card({ group, who, busy, roles, canPick, held, setHeld, forced, step, discard, uploadSizes, words, news, onRead }: CardProps) {
  const [filesOpen, setFilesOpen] = useState(false);
  const column = columnOf(group.changes);
  const kind = kindOf(group.id);
  const latest = [...group.changes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const sent = sendBackOf(group.changes);
  const slug = kind === 'game' ? group.id.slice(5) : null;
  const picking = canPick && column === 'approved';
  const files = filesOf(group);
  const readyBy = group.changes.find((change) => change.readyBy)?.readyBy ?? null;
  const approvedBy = group.changes.find((change) => change.approvedBy)?.approvedBy ?? null;
  const saver = who(saverOf(latest));
  const cv = editOfCard(group.id);
  const proposal = useWorkspace().proposals.find(({ id }) => id === proposalOfCard(group.id));
  const subject: Subject | null = cv ? { documentId: cv } : slug ? { game: slug } : kind === 'settings' || kind === 'cv' ? { path: latest.path } : null;
  const heavy = group.changes.map(({ path }) => ({ path, size: uploadSizes.get(path) })).filter(isHeavy);

  return (
    <article className={`board-card ${column}${picking && held.has(group.id) && !forced ? ' held' : ''}${isAsking(news) ? ' asking' : ''}`}>
      {slug && <Cover slug={slug} />}
      <div className="board-card-body">
        <div className="board-card-top">
          <Label kind={kind} title={group.label} what={group.what} />
          {picking && (
            <label className="board-pick" title={forced ?? 'Moves to Going live with the others'}>
              <input
                type="checkbox"
                checked={!held.has(group.id) || forced !== undefined}
                disabled={forced !== undefined}
                onChange={() => {
                  const next = new Set(held);
                  if (next.has(group.id)) next.delete(group.id);
                  else next.add(group.id);
                  setHeld(next);
                }}
              />
              Move
            </label>
          )}
        </div>

        <div className="board-heading">
          <h3 className="board-title">
            <a href={`#${cardPath({ id: group.id })}`}>{group.label}</a>
          </h3>
          <EditButton group={group} />
        </div>

        {proposal?.note && <p className="board-why">{proposal.note}</p>}

        {sent && (
          <p className="board-note">
            <Person user={sent.by} note={`Sent back by ${who(sent.by)}`} />
            <span>{sent.note ?? `${who(sent.by)} sent this back.`}</span>
          </p>
        )}

        {(subject || proposal) && <CardNews card={group.id} name={group.label} subject={subject} from={proposal?.request_ids.at(-1)} news={news} onRead={onRead} />}

        {latest.cv && <PdfNotes path={latest.path} cv={latest.cv} />}
        {namesOf(words, null) && <p className="board-callout bad">Private: {namesOf(words, null)}. It can't be published until that's taken out.</p>}
        {companiesOf(words).map((company) => (
          <p key={company} className="board-callout warn">
            Left out by the rules for {company}: {namesOf(words, company)}
          </p>
        ))}
        {heavy.length > 0 && <p className="board-callout warn">Heavy: {heavy.map(({ path, size }) => `${path.split('/').pop()} (${sizeLabel(size!)})`).join(', ')}</p>}

        <footer className="board-card-foot">
          <span className="avatars">
            <Person user={saverOf(latest)} note={`Saved by ${saver}, ${when(latest.updatedAt)}`} />
            {column === 'review' && readyBy && <Person user={readyBy} note={`Marked ready by ${who(readyBy)}`} tone="ready" />}
            {column === 'approved' && approvedBy && <Person user={approvedBy} note={`Approved by ${who(approvedBy)}`} tone="approved" />}
          </span>
          <span title={when(latest.updatedAt)}>{ago(latest.updatedAt)}</span>
          <FilesChip count={files.length} open={filesOpen} setOpen={setFilesOpen} />
        </footer>

        {filesOpen && <FileList id={group.id} files={files} changes={group.changes} busy={busy} discard={discard} />}

        <CardSteps group={group} roles={roles} busy={busy} step={step} />
      </div>
    </article>
  );
}

const FilesChip = ({ count, open, setOpen }: { count: number; open: boolean; setOpen: (open: boolean) => void }) => (
  <button type="button" className="board-chip" aria-expanded={open} onClick={() => setOpen(!open)}>
    {count} change{count === 1 ? '' : 's'} {open ? '▴' : '▾'}
  </button>
);

/** Something a card changes, opening the comparison screen on it. */
function FileLink({ id, live, file: { file, name, what, tone } }: { id: string; live?: boolean; file: CardFile }) {
  return (
    <a className="board-file-open" href={`#${cardPath({ id, live, file })}`} title={`Compare ${name}`}>
      <span className={`board-kind ${tone}`}>{what}</span>
      <code>{shortPath(name)}</code>
    </a>
  );
}

/** What a card changes, each opening its comparison. With more than one of the site's files, each can be discarded on its own. */
function FileList({ id, files, changes, busy, discard }: { id: string; files: CardFile[]; changes: Change[]; busy: string | null; discard: (change: Change) => Promise<void> }) {
  return (
    <ul className="board-files">
      {files.map((file) => {
        const change = changes.length > 1 && changes.find(({ path }) => path === file.file);
        return (
          <li key={file.file}>
            <div className="board-file">
              <FileLink id={id} file={file} />
              {change && (
                <button type="button" className="ghost small danger" disabled={busy !== null} onClick={() => discard(change)}>
                  Discard file
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A game's cover, saved or committed, across the top of its card. */
function Cover({ slug }: { slug: string }) {
  const { textOf, urlOf, exists } = useWorkspace();
  const cover = coverOf(textOf(pagePath(slug)));
  const url = useCoverUrl(cover !== null && exists(cover) ? cover : null, urlOf);
  return url ? <img className="board-cover" src={url} alt="" /> : null;
}

/** Where the draft's build check stands, at the top of Going live. `waiting` are the cards that need it. */
function LiveStatus({ status, waiting }: { status: Status | null; waiting: string[] }) {
  if (!status || !waiting.length) return null;
  const log = status.checksUrl && (
    <a href={status.checksUrl} target="_blank" rel="noreferrer">
      Log
    </a>
  );
  const text = {
    pending: `Checking ${waiting.join(', ')} before publishing. It takes about a minute.`,
    failure: `The check failed, so this can't be published: ${waiting.join(', ')}.`,
    missing: `The check of ${waiting.join(', ')} hasn't started yet.`,
    success: 'The check passed.',
  }[status.checks];
  return (
    <p className={`board-status ${status.checks}`}>
      <span className="board-dot" />
      {text} {log}
    </p>
  );
}

/** A card in Going live. It and what it changes open the comparison with what's live. */
function LiveCard({ id, label, what, files }: { id: string; label: string; what?: string; files: CardFile[] }) {
  const [open, setOpen] = useState(false);
  const kind = kindOf(id);
  const live = isSiteCard(id);
  return (
    <article className="board-card live">
      {kind === 'game' && <Cover slug={id.slice(5)} />}
      <div className="board-card-body">
        <div className="board-card-top">
          <Label kind={kind} title={label} what={what} />
        </div>
        <h3 className="board-title">
          <a href={`#${cardPath({ id, live })}`}>{label}</a>
        </h3>
        <footer className="board-card-foot">
          <span />
          <FilesChip count={files.length} open={open} setOpen={setOpen} />
        </footer>
        {open && (
          <ul className="board-files">
            {files.map((file) => (
              <li key={file.file} className="board-file">
                <FileLink id={id} live={live} file={file} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}
