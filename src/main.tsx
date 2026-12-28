import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { AuthProvider } from './auth.tsx';
import { ConnectPage } from './ui/ConnectPage.tsx';
import { PageGuard } from './ui/PageGuard.tsx';
import './styles.css';
import './comments.css';
import './cursors.css';
import './tracker.css';

/** Set when Supabase sent the browser here to allow Claude's connector, and not to use the panel. */
const authorizationId = new URLSearchParams(window.location.search).get('authorization_id');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PageGuard>
      <AuthProvider>
        {authorizationId ? <ConnectPage authorizationId={authorizationId} /> : <App />}
      </AuthProvider>
    </PageGuard>
  </StrictMode>,
);
