/**
 * The panel's frame: sign-in, asking for access, and the pages each role can open. Pages
 * live in the address after #, so the browser's back button and a shared link both work
 * without a server, which GitHub Pages doesn't have.
 */
import { useEffect, useState } from 'react';
import { requestAccess } from './api.ts';
import { useAuth } from './auth.tsx';
import { atLeast } from './content/paths.ts';
import { ChangesPage } from './ui/ChangesPage.tsx';
import { GameEditor } from './ui/GameEditor.tsx';
import { GamesPage } from './ui/GamesPage.tsx';
import { PeoplePage } from './ui/PeoplePage.tsx';
import { SitePage } from './ui/SitePage.tsx';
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
  const { loading, session, role, error, signIn, signOut } = useAuth();

  if (loading) return <p className="empty">Loading…</p>;
  if (!session) {
    return (
      <div className="gate">
        <h1>Portfolio admin</h1>
        <p>Sign in to edit roger-egito.github.io.</p>
        <button type="button" className="primary" onClick={signIn}>
          Sign in with Google
        </button>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }
  if (!role) return <RequestAccess onSignOut={signOut} />;

  return (
    <WorkspaceProvider>
      <Shell />
    </WorkspaceProvider>
  );
}

function RequestAccess({ onSignOut }: { onSignOut: () => void }) {
  const { session, refreshRole } = useAuth();
  const [name, setName] = useState((session?.user.user_metadata?.full_name as string | undefined) ?? '');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="gate">
      <h1>Portfolio admin</h1>
      <p>You're signed in as {session?.user.email}, but you don't have access yet.</p>
      {sent ? (
        <p>Asked. Once someone gives you a role, reload this page.</p>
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
        <button type="button" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    </div>
  );
}

function Shell() {
  const { role, session, signOut } = useAuth();
  const ws = useWorkspace();
  const hash = useHash();
  const game = /^\/games\/([a-z0-9-]+)$/.exec(hash)?.[1];

  const tabs = [
    { path: '/', label: 'Games', show: true },
    { path: '/site', label: 'Site', show: atLeast(role, 'admin') },
    { path: '/people', label: 'People', show: atLeast(role, 'moderator') },
    { path: '/changes', label: `Changes${ws.changes.length ? ` (${ws.changes.length})` : ''}`, show: true },
  ].filter((tab) => tab.show);

  let page;
  if (ws.loading && !ws.content) page = <p className="empty">Reading the site…</p>;
  else if (ws.error && !ws.content) page = <p className="error">{ws.error}</p>;
  else if (game) page = <GameEditor key={game} slug={game} />;
  else if (hash === '/site' && atLeast(role, 'admin')) page = <SitePage />;
  else if (hash === '/people' && atLeast(role, 'moderator')) page = <PeoplePage />;
  else if (hash === '/changes') page = <ChangesPage />;
  else page = <GamesPage open={(slug) => go(`/games/${slug}`)} />;

  return (
    <div className="shell">
      <header className="topbar">
        <strong className="brand">Portfolio admin</strong>
        <nav>
          {tabs.map((tab) => (
            <a key={tab.path} href={`#${tab.path}`} className={hash === tab.path || (tab.path === '/' && game) ? 'active' : ''}>
              {tab.label}
            </a>
          ))}
        </nav>
        <span className="who">
          {ws.content && <small title="The branch the panel reads and commits to">on {ws.content.branch}</small>}
          <small>{session?.user.email} · {role}</small>
          <button type="button" onClick={signOut}>
            Sign out
          </button>
        </span>
      </header>
      {ws.schemaError && <p className="banner-warning">{ws.schemaError} Tags and the preview's styles need it.</p>}
      <main>{page}</main>
    </div>
  );
}
