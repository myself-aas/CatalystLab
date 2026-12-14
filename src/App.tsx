import React, { Suspense, useEffect } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LabIcon } from './components/LabIcon';
import { MaterialWebLoader } from './components/MaterialWebLoader';
import { LabPage } from './pages/LabPage';
import { NotFoundPage } from './pages/NotFoundPage';

const PrivacyPage = React.lazy(() => import('./pages/PrivacyPage').then((module) => ({ default: module.PrivacyPage })));
const TermsPage = React.lazy(() => import('./pages/TermsPage').then((module) => ({ default: module.TermsPage })));
const ConversationPage = React.lazy(() =>
  import('./pages/ConversationPage').then((module) => ({ default: module.ConversationPage })),
);

const PageFallback: React.FC = () => (
  <div className="lab-loading" role="status" aria-label="Loading page">
    <span className="lab-loading-mark"><span className="font-mono-data">&gt;_</span></span>
    <p>Loading your workspace…</p>
  </div>
);

const ScrollToTop: React.FC = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname]);
  return null;
};

export const App: React.FC = () => {
  const location = useLocation();
  const isWorkspace =
    location.pathname === '/' ||
    location.pathname === '/lab' ||
    location.pathname.startsWith('/lab/') ||
    location.pathname === '/chat';

  return (
    <div className={`app-shell flex min-h-screen flex-col ${isWorkspace ? 'lab-app-shell' : 'bg-[var(--color-paper)]'}`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:m-2 focus:rounded-lg focus:bg-[var(--color-ink)] focus:px-4 focus:py-3 focus:text-white">
        Skip to main content
      </a>
      <ScrollToTop />
      <MaterialWebLoader />
      {!isWorkspace && (
        <header className="lab-legal-header">
          <Link to="/" className="lab-brand" aria-label="CatalystLab Build Space home">
            <span className="lab-brand-mark"><LabIcon name="terminal" /></span>
            <span><strong>CatalystLab</strong><small>BUILD SPACE</small></span>
          </Link>
          <Link to="/" className="lab-legal-back">Back to workspace</Link>
        </header>
      )}

      <main id="main-content" className={`flex-1 w-full ${isWorkspace ? 'lab-route-main' : ''}`}>
        <ErrorBoundary variant="route">
          <Suspense fallback={<PageFallback />}>
            <Routes location={location} key={location.pathname}>
              <Route path="/" element={<LabPage />} />
              <Route path="/lab" element={<LabPage />} />
              <Route path="/lab/:projectId" element={<LabPage />} />
              <Route path="/chat" element={<ConversationPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  );
};

export default App;
