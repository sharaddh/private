import { Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import ErrorBoundary from './components/errors/ErrorBoundary';
import PageSkeleton from './components/PageSkeleton';
import RoleGuard from './components/RoleGuard';

import { pages } from './routes';

export default function App() {
  const { pathname } = useLocation();
  return (
    <Layout>
      <ErrorBoundary>
        <Routes>
          {pages.map(({ path, Page, skeleton, guarded }) => {
            const element = (
              <Suspense fallback={<PageSkeleton page={skeleton} />}>
                <ErrorBoundary key={pathname}>
                  <Page />
                </ErrorBoundary>
              </Suspense>
            );
            return (
              <Route
                key={path}
                path={path}
                element={guarded ? <RoleGuard path={path}>{element}</RoleGuard> : element}
              />
            );
          })}
          <Route path="/visits" element={<Navigate to="/customers" replace />} />
          <Route path="/prescriptions" element={<Navigate to="/customers" replace />} />
          <Route
            path="/announcements"
            element={<Navigate to="/communications?tab=campaigns" replace />}
          />
        </Routes>
      </ErrorBoundary>
    </Layout>
  );
}
