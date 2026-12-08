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
