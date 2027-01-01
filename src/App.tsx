/**
 * The panel's frame: sign-in, asking for access, and the pages each role can open. Pages
 * live in the address after #, so the browser's back button and a shared link both work
 * without a server, which GitHub Pages doesn't have.
 */
import { useEffect, useState } from 'react';
import { requestAccess } from './api.ts';
import { useAuth } from './auth.tsx';
import { atLeast } from './content/paths.ts';
import { changeRoute } from './jobs/changes.ts';
import { answersRoute } from './jobs/route.ts';
import { AnalyticsPage } from './ui/AnalyticsPage.tsx';
import { AnswersPage } from './ui/AnswersPage.tsx';
import { JobChangePage } from './ui/JobChangePage.tsx';
import { CatchUpNotice } from './ui/CatchUpNotice.tsx';
import { UpdateNotice } from './ui/UpdateNotice.tsx';
import { ChangesPage } from './ui/ChangesPage.tsx';
import { ClaudeHistoryPage } from './ui/ClaudeActions.tsx';
import { ClaudePage } from './ui/ClaudePage.tsx';
import { ComparePage } from './ui/Compare.tsx';
import { CvEditPage } from './ui/CvEditCard.tsx';
import { ContextEditor } from './ui/ContextEditor.tsx';
import { ContextHistoryDrawer, ContextVersionPage } from './ui/ContextHistory.tsx';
import { ContextPage } from './ui/ContextPage.tsx';
import { ContextSidebar } from './ui/ContextSidebar.tsx';
import { LiveComparePage } from './ui/LiveCompare.tsx';
import { CvPairPage } from './ui/CvCompare.tsx';
import { CvEditor } from './ui/CvEditor.tsx';
import { CvsPage } from './ui/CvsPage.tsx';
import { GameEditor } from './ui/GameEditor.tsx';
import { GoogleButton } from './ui/GoogleButton.tsx';
import { GamesPage, type GamesFocus } from './ui/GamesPage.tsx';
import { CvComparePage, CvHistoryDrawer } from './ui/CvHistory.tsx';
import { CvSidebar } from './ui/CvSidebar.tsx';
import { GameSidebar } from './ui/GameSidebar.tsx';
import { SidebarProvider, useSidebar, useSidebarWidth } from './ui/Sidebar.tsx';
import { HistoryComparePage, HistoryDrawer, HistoryProvider, useHistory } from './ui/History.tsx';
import { cardRoute, contextRoute } from './content/cardRoute.ts';
import { editOfCard, proposalOfCard } from './content/groups.ts';
import { cvCompareRoute, cvHistoryRoute, cvRoute, historyRoute } from './content/history.ts';
import { useClaudeNews } from './claude.ts';
import { useClaudeChecks } from './useClaudeChecks.ts';
import { useClaudeErrands } from './useClaudeErrands.ts';
import { CLAUDE_HISTORY, claudeRoute } from './content/claude.ts';
import { usePresence } from './people.ts';
import { JobReportPage } from './ui/JobReportPage.tsx';
import { JobsPage, jobsRoute } from './ui/JobsPage.tsx';
import { MediaPage } from './ui/MediaPage.tsx';
import { MockPage } from './ui/MockPage.tsx';
import { PageGuard } from './ui/PageGuard.tsx';
import { TopBar } from './ui/TopBar.tsx';
import { PeoplePage } from './ui/PeoplePage.tsx';
import { ProposalPage } from './ui/ProposalCard.tsx';
import { SitePage } from './ui/SitePage.tsx';
import { TagsPage } from './ui/TagsPage.tsx';
import { useKeyboardClose } from './ui/useKeyboard.ts';
import { useSignOut } from './ui/useSignOut.tsx';
import { useWorkspace, WorkspaceProvider } from './workspace.tsx';

const useHash = () => {
  const [hash, setHash] = useState(window.location.hash.slice(1) || '/');
  useEffect(() => {
    const update = () => setHash(window.location.hash.slice(1) || '/');
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return hash;
};

const go = (path: string) => {
  window.location.hash = path;
};

export function App() {
  const { loading, session, role, error } = useAuth();

  if (loading) return <p className="empty">Loading…</p>;
  if (!session) {
    return (
      <div className="gate">
        <h1>Admin Panel</h1>
        <p>Sign in to edit roger-egito.github.io.</p>
        <GoogleButton />
        {error && <p className="error">{error}</p>}
      </div>
    );
  }
  if (!role) return <RequestAccess />;

  return (
    <WorkspaceProvider>
      <HistoryProvider>
        <SidebarProvider>
          <Shell />
        </SidebarProvider>
      </HistoryProvider>
    </WorkspaceProvider>
  );
}

/** How often someone waiting for a role looks for it. */
const ROLE_CHECK = 10_000;

function RequestAccess() {
  const { session, refreshRole } = useAuth();
  const [signOutDialog, signOut] = useSignOut();
  const [name, setName] = useState((session?.user.user_metadata?.full_name as string | undefined) ?? '');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Nothing tells someone without a role that they got one, so it's asked for.
  useEffect(() => {
    if (!sent) return;
    const timer = setInterval(() => !document.hidden && refreshRole(), ROLE_CHECK);
    return () => clearInterval(timer);
  }, [sent, refreshRole]);
  return (
    <div className="gate">
      <h1>Admin Panel</h1>
      <p>You're signed in as {session?.user.email}, but you don't have access yet.</p>
      {sent ? (
        <p>Asked. The panel opens here by itself once someone gives you a role.</p>
      ) : (
        <>
          <label className="field">
            <span>Your name, as the others will see it</span>
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <button
            type="button"
            className="primary"
            onClick={async () => {
              try {
                await requestAccess(name.trim());
                setSent(true);
              } catch (failure) {
                const message = (failure as Error).message;
                // Asked before: the request is already waiting.
                if (/duplicate|unique/i.test(message)) setSent(true);
                else setError(message);
              }
            }}
          >
            Ask for access
          </button>
        </>
      )}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" onClick={refreshRole}>
          Check again
        </button>
        <button type="button" className="danger" onClick={signOut}>
          Sign out
        </button>
      </div>
      {signOutDialog}
    </div>
  );
}

function Shell() {
  const { role } = useAuth();
  usePresence();
  useKeyboardClose();
  useClaudeNews();
  useClaudeChecks(atLeast(role, 'admin'));
  useClaudeErrands(atLeast(role, 'admin'));
  const ws = useWorkspace();
  const hash = useHash();
  const game = /^\/games\/([a-z0-9-]+)$/.exec(hash)?.[1];
  const cv = atLeast(role, 'admin') ? cvRoute(hash) : null;
  const compared = atLeast(role, 'admin') ? cvHistoryRoute(hash) : null;
  const pair = atLeast(role, 'admin') ? cvCompareRoute(hash) : null;
  const version = historyRoute(hash);
  const history = useHistory();
  const card = cardRoute(hash);
  const edits = card && editOfCard(card.id);
  const proposal = card && proposalOfCard(card.id);
  const jobs = jobsRoute(hash);
  const answers = answersRoute(hash);
  const change = changeRoute(hash);
  const context = atLeast(role, 'admin') ? contextRoute(hash) : null;
  const file = context?.version === null ? context.file : null;
  const claude = claudeRoute(hash);
  // The Site page opened at one of its parts, from a card's Edit button.
  const siteFocus = /^\/site(?:\?([a-zA-Z]+))?$/.exec(hash);
  // The Games page opened at the New game form or the Hero toggles, from the mock.
  const gamesFocus = /^\/games\?(new|hero)$/.exec(hash)?.[1] as GamesFocus | undefined;

  let page;
  if (ws.loading && !ws.content) page = <p className="empty">Reading the site…</p>;
  else if (ws.error && !ws.content) page = <p className="error">{ws.error}</p>;
  else if (game) page = <GameEditor key={game} slug={game} />;
  else if (cv) page = <CvEditor {...cv} />;
  else if (compared) page = <CvComparePage key={hash} {...compared} />;
  else if (claude) page = <ClaudePage key={claude.id} {...claude} />;
  else if (hash === CLAUDE_HISTORY) page = <ClaudeHistoryPage />;
  else if (pair) page = <CvPairPage {...pair} />;
  else if (hash === '/cvs' && atLeast(role, 'admin')) page = <CvsPage />;
  else if (answers && atLeast(role, 'admin')) page = <AnswersPage key={hash} {...answers} />;
  else if (change && atLeast(role, 'admin')) page = <JobChangePage key={hash} {...change} />;
  else if (jobs && atLeast(role, 'admin')) page = <JobsPage {...jobs} />;
  else if (file) page = <ContextEditor key={file} path={file} />;
  else if (context?.file) page = <ContextVersionPage key={hash} path={context.file} version={context.version!} />;
  else if (context) page = <ContextPage folder={context.folder} />;
  else if (siteFocus && atLeast(role, 'admin')) page = <SitePage focus={siteFocus[1]} />;
  else if (hash === '/tags' && atLeast(role, 'admin')) page = <TagsPage />;
  else if (hash === '/media' || hash === '/media?shared') page = <MediaPage key={hash} start={hash === '/media' ? 'Posts' : 'Shared'} />;
  else if (hash === '/analytics' && atLeast(role, 'admin')) page = <AnalyticsPage />;
  else if (hash === '/analytics/jobs' && atLeast(role, 'admin')) page = <JobReportPage />;
  else if (hash === '/people' && atLeast(role, 'moderator')) page = <PeoplePage />;
  else if (hash === '/changes') page = <ChangesPage />;
  else if (edits) page = <CvEditPage key={hash} id={edits} file={card.file} request={card.request} />;
  else if (proposal) page = <ProposalPage key={proposal} id={proposal} />;
  else if (card) page = card.live ? <LiveComparePage key={hash} id={card.id} file={card.file} /> : <ComparePage key={hash} id={card.id} file={card.file} />;
  else if (version) page = <HistoryComparePage key={hash} sha={version.sha} part={version.part} />;
  else if (hash === '/games' || gamesFocus) page = <GamesPage key={hash} focus={gamesFocus} open={(slug) => go(`/games/${slug}`)} />;
  else page = <MockPage openGame={(slug) => go(`/games/${slug}`)} openGames={(focus) => go(`/games?${focus}`)} />;

  const notices = (
    <>
      {ws.schemaError && ws.buildingSince === null && <p className="banner-warning">{ws.schemaError} Tags and the preview's styles need it.</p>}
      <CatchUpNotice />
      <UpdateNotice />
    </>
  );

  // The history drawer sits on the right of every page, the editor's included.
  const drawer = history.open && ws.content && (history.cv ? <CvHistoryDrawer key={history.cv} id={history.cv} hash={hash} /> : history.file ? <ContextHistoryDrawer key={history.file} path={history.file} hash={hash} /> : <HistoryDrawer hash={hash} />);
  // And on the left, the list of games beside an open one, the CVs beside an open CV and a comparison, or the context's files beside one.
  const [cvs, games, files] = [useSidebar('cvs'), useSidebar('games'), useSidebar('context')];
  const sidebarWidth = useSidebarWidth();
  const openCv = cv?.id ?? compared?.id ?? pair?.id;
  const sidebar = ws.content && ((game && games.open && <GameSidebar slug={game} />) || (openCv !== undefined && cvs.open && <CvSidebar id={openCv} other={pair?.other ?? null} />) || (context?.file && files.open && <ContextSidebar file={context.file} />));
  const shell = `shell${drawer ? ' history-open' : ''}${sidebar ? ' sidebar-open' : ''}`;

  // An editor brings its own bar, in place of the site-wide one.
  if ((game || cv || file) && ws.content) {
    return (
      <div className={shell} style={sidebarWidth}>
        {sidebar}
        <main className="editor-main-area">
          <PageGuard at={hash} around={(message) => <TopBar hash={hash}>{message}</TopBar>}>
            {page}
          </PageGuard>
        </main>
        {drawer}
      </div>
    );
  }
  return (
    <div className={shell} style={sidebarWidth}>
      {sidebar}
      <TopBar hash={hash}>
        {notices}
        <main>
          <PageGuard at={hash}>{page}</PageGuard>
        </main>
        {drawer}
      </TopBar>
    </div>
  );
}
