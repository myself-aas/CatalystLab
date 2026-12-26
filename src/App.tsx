import React, { Suspense, useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MaterialWebLoader } from './components/MaterialWebLoader';
import { BrandSplashMark } from './components/BrandSplashMark';
import { PublicFooter, PublicHeader } from './components/PublicChrome';
import { LabPage } from './pages/LabPage';
import { AuthPage } from './pages/AuthPage';
import { NotFoundPage } from './pages/NotFoundPage';

const PrivacyPage = React.lazy(() => import('./pages/PrivacyPage').then((module) => ({ default: module.PrivacyPage })));
const TermsPage = React.lazy(() => import('./pages/TermsPage').then((module) => ({ default: module.TermsPage })));
const BlogPage = React.lazy(() => import('./pages/PublicPages').then((module) => ({ default: module.BlogPage })));
const BlogArticlePage = React.lazy(() => import('./pages/PublicPages').then((module) => ({ default: module.BlogArticlePage })));
const AboutPage = React.lazy(() => import('./pages/PublicPages').then((module) => ({ default: module.AboutPage })));
const ContactPage = React.lazy(() => import('./pages/PublicPages').then((module) => ({ default: module.ContactPage })));
const ConversationPage = React.lazy(() =>
  import('./pages/ConversationPage').then((module) => ({ default: module.ConversationPage })),
);

const PageFallback: React.FC = () => (
  <div className="lab-loading" role="status" aria-label="Loading page">
    <BrandSplashMark />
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
    location.pathname === '/chat' ||
    location.pathname === '/login' ||
    location.pathname === '/signup';

  return (
    <div className={`app-shell flex min-h-screen flex-col ${isWorkspace ? 'lab-app-shell' : 'bg-[var(--color-paper)]'}`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:m-2 focus:rounded-lg focus:bg-[var(--color-ink)] focus:px-4 focus:py-3 focus:text-white">
        Skip to main content
      </a>
      <ScrollToTop />
      <MaterialWebLoader />
      {!isWorkspace && <PublicHeader />}

      <main id="main-content" tabIndex={-1} className={`flex-1 w-full ${isWorkspace ? 'lab-route-main' : ''}`}>
        <ErrorBoundary variant="route">
          <Suspense fallback={<PageFallback />}>
            <Routes location={location} key={location.pathname}>
              <Route path="/" element={<LabPage />} />
              <Route path="/lab" element={<LabPage />} />
              <Route path="/lab/:projectId" element={<LabPage />} />
              <Route path="/login" element={<AuthPage />} />
              <Route path="/signup" element={<AuthPage />} />
              <Route path="/chat" element={<ConversationPage />} />
              <Route path="/blog" element={<BlogPage />} />
              <Route path="/blog/:slug" element={<BlogArticlePage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
      {!isWorkspace && <PublicFooter />}
    </div>
  );
};

export default App;
