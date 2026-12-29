import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Routes, Route } from 'react-router-dom';
import AppProviders from './context/AppProviders';
import App from './App';
import { hydrateFromIdb } from './hooks/cacheStore';
import { startSyncEngine } from './sync/syncEngine';
import './index.css';

const HYDRATE_TIMEOUT_MS = 400;

function timeout(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function bootstrap(): Promise<void> {
  if (location.hash.startsWith('#/portal/') || new URLSearchParams(location.search).has('portal')) {
    const link = location.hash.split('/')[2] || '';
    history.replaceState(null, '', location.pathname + '?portal=1');
    const { default: Portal } = await import('./pages/Portal');
    createRoot(document.getElementById('root')!).render(<Portal link={link} />);
    return;
  }
  await Promise.race([hydrateFromIdb(), timeout(HYDRATE_TIMEOUT_MS)]);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <HashRouter>
        <AppProviders>
          <Routes>
            <Route path="/*" element={<App />} />
          </Routes>
        </AppProviders>
      </HashRouter>
    </StrictMode>
  );
  startSyncEngine();
}

void bootstrap();
