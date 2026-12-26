/**
 * The review board, like Decap CMS's editorial workflow: every saved change as a card, one
 * per game, CV or setting (groups.ts), in the column of where it stands.
 *
 *   Editing     saved, being worked on. Its author marks it ready for review.
 *   In review   an Admin approves it, or sends it back with a note.
 *   Approved    the Owner publishes it.
 *   Going live  committed to the draft, waiting for its build check, then merged into main.
 *
 * Until it's published, a card is a saved change anyone allowed can still edit, and an edit
 * takes it back to Editing (review.ts). Publish commits the chosen approved cards to the
 * draft, and once the draft's build check passes, merges it into main: the draft branch is
 * where the build gets checked, not a step anyone manages.
 */
import { useCallback, useEffect, useState } from 'react';
import { commitChanges, draftStatus, publishDraft, type Change, type Member, type Status } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { cardPath } from '../content/cardRoute.ts';
import { saverOf, type Subject } from '../content/claude.ts';
import { isAsking, type ClaudeNews } from '../content/claudeCards.ts';
import { contextCards, editCards, editOfCard, groupChanges, groupPaths, kindOf, listDifference, proposalOfCard, withRequired, type CardKind, type Group } from '../content/groups.ts';
import { isHeavy, sizeLabel } from '../content/media.ts';
import { hasOtherMarkup, LINE_BREAK_FIELDS, pageTitle, readFields, splitBody, splitMdx } from '../content/mdx.ts';
import { newlyListed } from '../content/cvs.ts';
import { coverPath, CVS_PATH, gameOf, GAME_PAGE, GAMES_DIR, HERO_PATH, ORDER_PATH, pagePath, TAGS_PATH } from '../content/paths.ts';
import { canPublish, columnOf, sendBackOf, type Column } from '../content/review.ts';
import { emptyRolePages, pageMissingSections, readTags, tagProblems } from '../content/tags.ts';
import { ago } from '../content/time.ts';
import { companiesOf, type FoundWord } from '../content/avoid.ts';
import { useNews } from '../news.ts';
import { BUILD_WAIT, useWorkspace } from '../workspace.tsx';
import { CardSteps, EditButton, RefusalBox, useMembers, useStep } from './CardSteps.tsx';
import { HistoryLink } from './ClaudeActions.tsx';
import { AnswerDialog, CardNews, ClaudeCard, useBoardNews } from './ClaudeCards.tsx';
import { Person } from './Person.tsx';
import { useConfirm } from './Confirm.tsx';
import { useNarrow } from './useNarrow.ts';
import { useUploadSizes } from './useUploadSizes.ts';
import { useWords } from './useWords.ts';
import { WordsButton } from './WordsToAvoid.tsx';

const KIND: Record<string, string> = { text: 'Edited', file: 'Uploaded', delete: 'Deleted' };
/** What the draft did to a file, as GitHub names it, with the color its label takes. */
const LIVE_KIND: Record<string, { label: string; tone: string }> = {
  added: { label: 'Added', tone: 'file' },
  modified: { label: 'Edited', tone: 'text' },
  removed: { label: 'Deleted', tone: 'delete' },
  renamed: { label: 'Renamed', tone: 'text' },
};

const COLUMNS: { id: Column | 'live'; title: string; hint: string }[] = [
  { id: 'editing', title: 'Editing', hint: 'Saved edits being worked on show up here.' },
  { id: 'review', title: 'In review', hint: 'Cards marked ready wait here for an Admin.' },
  { id: 'approved', title: 'Approved', hint: 'Approved cards wait here for the Owner to publish.' },
  { id: 'live', title: 'Going live', hint: 'Published cards wait here for the build check, then go live.' },
];

const when = (iso: string) => new Date(iso).toLocaleString();
const shortPath = (path: string) => (path.startsWith(`${GAMES_DIR}/`) ? path.slice(GAMES_DIR.length + 1) : path);

export function ChangesPage() {
  const ws = useWorkspace();
  const { role } = useAuth();
  const narrow = useNarrow();
  const owner = canPublish(role);
  const { roles, who } = useMembers();
  const { busy, error, step } = useStep();
  const uploadSizes = useUploadSizes();
  const wordCheck = useWords(ws.changes.filter((change) => change.kind !== 'delete').map(({ path, content }) => ({ path, content })));
  const wordsIn = (group: Group) => wordCheck.found.filter((word) => group.changes.some((change) => change.path === word.path));
  const [status, setStatus] = useState<Status | null>(null);
  /** The draft commit this tab published, merged into main by itself once its check passes. */
  const [publishing, setPublishing] = useState<string | null>(null);
  /** Approved cards the Owner unticked for the next publish. */
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [confirmDialog, confirm] = useConfirm();
  const { shown, news, own } = useBoardNews();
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
  /** With the edits to CVs' code and the changes to the career context, which are reviewed here and never published. */
  const allCards = [...groups, ...editCards(ws.cvEdits), ...contextCards(ws.proposals)];
  const inColumn = (column: Column) => {
    const cards = allCards.filter((group) => columnOf(group.changes) === column);
    // A card with a question from Claude comes first, so it isn't missed.
    return [...cards.filter(({ id }) => isAsking(news.get(id))), ...cards.filter(({ id }) => !isAsking(news.get(id)))];
  };
  /** Claude's own cards. The ones to keep or revert wait for a decision, like what's in review. */
  const claudesIn = (column: Column | 'live') => own.map((id) => ({ id, news: news.get(id)! })).filter((card) => column === (card.news.undecided.length ? 'review' : 'editing'));
  const live = status?.draft ? groupPaths(status.files.map((file) => file.path), titleOf) : [];
  const liveKinds = new Map(status?.files.map((file) => [file.path, file.status]));

  // What the next publish takes: the approved cards left ticked, plus any card they can't go
  // without (a new or deleted game, the game order, the hero's games and the tags), which has to be approved too.
  const approved = inColumn('approved');
  const siteTags = readTags(ws.branchText(TAGS_PATH));
  const listChanges = listDifference(ws.branchText(ORDER_PATH), ws.textOf(ORDER_PATH));
  const heroChanges = listDifference(ws.branchText(HERO_PATH), ws.textOf(HERO_PATH));
  const { ids, forced } = withRequired(new Set(approved.map((group) => group.id).filter((id) => !held.has(id))), groups, listChanges, heroChanges, ws.changeOf(TAGS_PATH) && siteTags && ws.tags ? { before: siteTags, after: ws.tags, branchText: ws.branchText } : undefined, newlyListed(ws.branchText(CVS_PATH), ws.textOf(CVS_PATH)));
  const publishingGroups = groups.filter((group) => ids.has(group.id));
  const notApproved = publishingGroups.filter((group) => columnOf(group.changes) !== 'approved');
  const outgoing = publishingGroups.flatMap((group) => group.changes);
  const publishLabel = publishingGroups.length === 1 ? publishingGroups[0].label : `${publishingGroups.length} cards`;

  // The site as this publish leaves it: the pages it takes as saved, the others as they are on the branch.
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

  // Pages that would stop the site from building. Publishing waits until they're fixed,
  // rather than sending a draft that's sure to fail its checks. A page that isn't going out
  // can still break: one left with a tag this publish deletes.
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
      if (LINE_BREAK_FIELDS.some((field) => hasOtherMarkup(fields[field]))) reasons.push('HTML in its title or descriptions');
      for (const { role, section } of ws.schema ? pageMissingSections(text, ws.schema) : []) reasons.push(`its tags put it on /${role}/, and it has no "${section}" section`);
    }
    return reasons.length ? [{ path, slug, reasons }] : [];
  });
  const emptied = outgoing.length && ws.schema ? emptyRolePages([...nextPages.values()], ws.schema) : [];

  /** Cards with a private name in them, which the commit would refuse. */
  const exposed = publishingGroups.filter((group) => wordsIn(group).some((word) => word.company === null));

  const goLive = () =>
    step('live', async () => {
      try {
        await publishDraft();
      } finally {
        setPublishing(null);
        refreshStatus();
      }
    });

  const publish = async () => {
    const yes = await confirm({
      title: `Publish ${publishLabel}?`,
      body: (
        <p>
          It goes to the draft, where the site gets built and checked, which takes about a minute. If the build passes, it goes live by itself while this page stays open.
          If it fails, nothing goes live. Anything else already on the draft goes live with it.
        </p>
      ),
      action: 'Publish',
    });
    if (!yes) return;
    await step('publish', async () => {
      const result = await commitChanges(outgoing.map((change) => change.path));
      setHeld(new Set());
      setPublishing(result.commit);
      await ws.reload();
      refreshStatus();
    });
  };

  // Once the commit this tab published passes its check, it goes live.
  useEffect(() => {
    if (!publishing || status?.draft !== publishing) return;
    if (status.checks === 'success') goLive();
    else if (status.checks === 'failure') setPublishing(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publishing, status]);

  const discard = async (change: Change) => {
    const yes = await confirm({ title: 'Discard this change?', body: <p>The saved change to <code>{change.path}</code> is thrown away, and the file goes back to how the draft branch has it. This can't be undone.</p>, action: 'Discard' });
    if (yes) await step(change.path, () => ws.discard(change));
  };

  return (
    <div className="page board-page">
      {confirmDialog}
      <div className="page-head">
        <h1>Changes</h1>
        <p>One card per game, CV, letter, setting or context file. Anyone allowed can still edit a card until it's published. A CV's code, a letter and the context are done once they're approved.</p>
        <WordsButton onSaved={wordCheck.again} />
        <HistoryLink />
      </div>
      <RefusalBox error={error} />
      <AnswerDialog one={shown.find(({ request }) => request.id === reading)} onClose={() => setReading(null)} />
      {wordCheck.error && <p className="hint">The words to avoid couldn't be looked for: {wordCheck.error}</p>}

      <div className="board">
        {COLUMNS.map((column) => {
          const cards = column.id === 'live' ? [] : inColumn(column.id);
          const claudes = claudesIn(column.id);
          const count = (column.id === 'live' ? live.length : cards.length) + claudes.length;
          const claudeCards = (asking: boolean) => claudes.filter((card) => isAsking(card.news) === asking).map((card) => <ClaudeCard key={card.id} news={card.news} onRead={setReading} />);
          return (
            <details key={column.id} className={`board-column ${column.id}`} open={!narrow || count > 0}>
              <summary title={column.hint}>
                <span className="board-dot" />
                <strong>{column.title}</strong>
                <span className="count">{count}</span>
              </summary>

              {column.id === 'live' && <LiveStatus status={status} publishing={publishing !== null} empty={count === 0} />}
              {count === 0 && <p className="board-empty">{column.hint}</p>}

              {claudeCards(true)}
              {cards.map((group) => (
                <Card key={group.id} group={group} who={who} busy={busy} roles={roles} held={held} setHeld={setHeld} forced={forced.get(group.id)} step={step} discard={discard} uploadSizes={uploadSizes} words={wordsIn(group)} news={news.get(group.id)} onRead={setReading} />
              ))}
              {claudeCards(false)}
              {column.id === 'live' && live.map((group) => <LiveCard key={group.id} id={group.id} label={group.label} paths={group.paths} kinds={liveKinds} />)}

              {column.id === 'approved' && owner && cards.length > 0 && (
                <div className="board-publish">
                  {notApproved.length > 0 && (
                    <p className="board-callout warn">
                      Approve {notApproved.map((group) => group.label).join(', ')} too. {[...new Set(notApproved.map((group) => forced.get(group.id)))].join(' ')}
                    </p>
                  )}
                  {exposed.length > 0 && <p className="board-callout bad">Take the private names out of {exposed.map((group) => group.label).join(', ')} first. The draft is public too.</p>}
                  {!wordCheck.listed && <p className="board-callout warn">No private names are listed, so nothing looks for them.</p>}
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
                  <button type="button" className="primary board-wide" disabled={busy !== null || publishing !== null || outgoing.length === 0 || notApproved.length > 0 || exposed.length > 0 || broken.length > 0 || emptied.length > 0} onClick={publish}>
                    {busy === 'publish' ? 'Publishing…' : `Publish ${publishLabel}`}
                  </button>
                </div>
              )}

              {column.id === 'live' && owner && status?.checks === 'success' && count > 0 && publishing === null && (
                <button type="button" className="primary board-wide" disabled={busy !== null} onClick={goLive}>
                  {busy === 'live' ? 'Going live…' : 'Go live'}
                </button>
              )}
            </details>
          );
        })}
      </div>
    </div>
  );
}

export const KIND_LABEL: Record<CardKind, string> = { game: 'Game', settings: 'Settings', cv: 'CV PDF', edit: 'CV code', context: 'Context', code: 'Code' };

/** A card's colored label, left out where it would only repeat the title (Code). */
export const Label = ({ kind, title, what = KIND_LABEL[kind] }: { kind: CardKind; title: string; what?: string }) => (what === title ? null : <span className={`board-label ${kind}`}>{what}</span>);

/** The words of one company found in a card's files, or the private names, each once. */
const namesOf = (words: FoundWord[], company: string | null) => [...new Set(words.filter((word) => word.company === company).map((word) => `"${word.text}"`))].join(', ');

interface CardProps {
  group: Group;
  who: (id: string | null) => string;
  busy: string | null;
  roles: Map<string, Member['role']>;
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
function Card({ group, who, busy, roles, held, setHeld, forced, step, discard, uploadSizes, words, news, onRead }: CardProps) {
  const { role } = useAuth();
  const [filesOpen, setFilesOpen] = useState(false);
  const column = columnOf(group.changes);
  const kind = kindOf(group.id);
  const latest = [...group.changes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const sent = sendBackOf(group.changes);
  const slug = kind === 'game' ? group.id.slice(5) : null;
  const picking = canPublish(role) && column === 'approved';
  const readyBy = group.changes.find((change) => change.readyBy)?.readyBy ?? null;
  const approvedBy = group.changes.find((change) => change.approvedBy)?.approvedBy ?? null;
  const saver = who(saverOf(latest));
  const cv = editOfCard(group.id);
  const why = useWorkspace().proposals.find(({ id }) => id === proposalOfCard(group.id))?.note;
  const subject: Subject | null = cv ? { documentId: cv } : slug ? { game: slug } : null;
  const heavy = group.changes.map(({ path }) => ({ path, size: uploadSizes.get(path) })).filter(isHeavy);

  return (
    <article className={`board-card ${column}${picking && held.has(group.id) && !forced ? ' held' : ''}${isAsking(news) ? ' asking' : ''}`}>
      {slug && <Cover slug={slug} />}
      <div className="board-card-body">
        <div className="board-card-top">
          <Label kind={kind} title={group.label} what={group.what} />
          {picking && (
            <label className="board-pick" title={forced ?? 'Goes in the next publish'}>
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
              Publish
            </label>
          )}
        </div>

        <div className="board-heading">
          <h3 className="board-title">
            <a href={`#${cardPath({ id: group.id })}`}>{group.label}</a>
          </h3>
          <EditButton group={group} />
        </div>

        {why && <p className="board-why">{why}</p>}

        {sent && (
          <p className="board-note">
            <Person user={sent.by} note={`Sent back by ${who(sent.by)}`} />
            <span>{sent.note ?? `${who(sent.by)} sent this back.`}</span>
          </p>
        )}

        {subject && <CardNews card={group.id} subject={subject} news={news} onRead={onRead} />}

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
          {kind !== 'edit' && kind !== 'context' && (
            <button type="button" className="board-chip" aria-expanded={filesOpen} onClick={() => setFilesOpen(!filesOpen)}>
              {group.changes.length} file{group.changes.length === 1 ? '' : 's'} {filesOpen ? '▴' : '▾'}
            </button>
          )}
        </footer>

        {filesOpen && <FileList id={group.id} changes={group.changes} busy={busy} discard={discard} />}

        <CardSteps group={group} roles={roles} busy={busy} step={step} />
      </div>
    </article>
  );
}

/** A file on a card, opening the comparison screen on it. */
function FileLink({ href, path, label, tone }: { href: string; path: string; label: string; tone: string }) {
  return (
    <a className="board-file-open" href={href} title={`Compare ${path}`}>
      <span className={`board-kind ${tone}`}>{label}</span>
      <code>{shortPath(path)}</code>
    </a>
  );
}

/** A card's files, each opening its comparison. With more than one, each can be discarded on its own. */
function FileList({ id, changes, busy, discard }: { id: string; changes: Change[]; busy: string | null; discard: (change: Change) => Promise<void> }) {
  return (
    <ul className="board-files">
      {changes.map((change) => (
        <li key={change.path}>
          <div className="board-file">
            <FileLink href={`#${cardPath({ id, file: change.path })}`} path={change.path} label={KIND[change.kind]} tone={change.kind} />
            {changes.length > 1 && (
              <button type="button" className="ghost small danger" disabled={busy !== null} onClick={() => discard(change)}>
                Discard file
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A game's cover, saved or committed, across the top of its card. */
function Cover({ slug }: { slug: string }) {
  const { urlOf, exists } = useWorkspace();
  const [url, setUrl] = useState<string | null>(null);
  const path = coverPath(slug);
  const there = exists(path);
  useEffect(() => {
    let current = true;
    if (there) urlOf(path).then((next) => current && setUrl(next));
    return () => {
      current = false;
    };
  }, [path, there, urlOf]);
  return url ? <img className="board-cover" src={url} alt="" /> : null;
}

/** Where the draft's build check stands, at the top of Going live. */
function LiveStatus({ status, publishing, empty }: { status: Status | null; publishing: boolean; empty: boolean }) {
  if (!status) return <p className="board-empty">Loading…</p>;
  if (empty) return null;
  const log = status.checksUrl && (
    <a href={status.checksUrl} target="_blank" rel="noreferrer">
      Log
    </a>
  );
  const text = {
    pending: 'Checking the build…',
    failure: 'The build failed. Nothing went live.',
    missing: "The build check hasn't started.",
    success: publishing ? 'The build passed. Going live…' : 'The build passed.',
  }[status.checks];
  return (
    <p className={`board-status ${status.checks}`}>
      <span className="board-dot" />
      {text} {log}
    </p>
  );
}

/** Something on the draft and not live yet: a game, a setting or code. It and its files open the comparison with the live site. */
function LiveCard({ id, label, paths, kinds }: { id: string; label: string; paths: string[]; kinds: Map<string, string> }) {
  const [open, setOpen] = useState(false);
  const kind = kindOf(id);
  return (
    <article className="board-card live">
      <div className="board-card-body">
        {KIND_LABEL[kind] !== label && (
          <div className="board-card-top">
            <Label kind={kind} title={label} />
          </div>
        )}
        <h3 className="board-title">
          <a href={`#${cardPath({ id, live: true })}`}>{label}</a>
        </h3>
        <footer className="board-card-foot">
          <span />
          <button type="button" className="board-chip" aria-expanded={open} onClick={() => setOpen(!open)}>
            {paths.length} file{paths.length === 1 ? '' : 's'} {open ? '▴' : '▾'}
          </button>
        </footer>
        {open && (
          <ul className="board-files">
            {paths.map((path) => {
              const kind = LIVE_KIND[kinds.get(path) ?? ''] ?? LIVE_KIND.modified;
              return (
                <li key={path} className="board-file">
                  <FileLink href={`#${cardPath({ id, live: true, file: path })}`} path={path} label={kind.label} tone={kind.tone} />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </article>
  );
}
