import React, { Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MaterialWebLoader } from './components/MaterialWebLoader';
import { BrandSplashMark } from './components/BrandSplashMark';
import { PublicFooter, PublicHeader } from './components/PublicChrome';
import { RouteNavigation } from './components/RouteNavigation';
import { canonicalRoutePath, isWorkspaceRoute } from './config/site';
import { WorkspacePage } from './pages/WorkspacePage';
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
const StudioPage = React.lazy(() =>
  import('./pages/studio/StudioPage').then((module) => ({ default: module.StudioPage })),
);
const IntegrationHubPage = React.lazy(() =>
  import('./pages/studio/IntegrationHubPage').then((module) => ({ default: module.IntegrationHubPage })),
);
const DeploymentCenterPage = React.lazy(() =>
  import('./pages/studio/DeploymentCenterPage').then((module) => ({ default: module.DeploymentCenterPage })),
);

const PageFallback: React.FC = () => (
  <div className="workspace-loading" role="status" aria-label="Loading page">
    <BrandSplashMark />
    <p>Loading your workspace…</p>
  </div>
);

export const App: React.FC = () => {
  const location = useLocation();
  const canonical = canonicalRoutePath(location.pathname);
  const redirect = canonical && canonical !== location.pathname;
  const isWorkspace = isWorkspaceRoute(canonical ?? location.pathname);

  return (
    <div className={`app-shell flex min-h-screen flex-col ${isWorkspace ? 'workspace-app-shell' : 'bg-[var(--color-paper)]'}`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:m-2 focus:rounded-lg focus:bg-[var(--color-ink)] focus:px-4 focus:py-3 focus:text-white">
        Skip to main content
      </a>
      <RouteNavigation />
      <MaterialWebLoader />
      {!isWorkspace && <PublicHeader />}

      <main id="main-content" tabIndex={-1} className={`flex-1 w-full ${isWorkspace ? 'workspace-route-main' : ''}`}>
        <ErrorBoundary key={location.pathname} variant="route">
          <Suspense fallback={<PageFallback />}>
            {redirect ? <Navigate to={{ pathname: canonical, search: location.search, hash: location.hash }} replace state={location.state} /> : (
              <Routes location={location} key={location.pathname}>
                <Route path="/" element={<WorkspacePage />} />
                <Route path="/workspace" element={<WorkspacePage />} />
                <Route path="/workspace/:projectId" element={<WorkspacePage />} />
                <Route path="/studio" element={<StudioPage />} />
                <Route path="/studio/integrations" element={<IntegrationHubPage />} />
                <Route path="/studio/deployments" element={<DeploymentCenterPage />} />
                <Route path="/studio/:agentId" element={<StudioPage />} />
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
            )}
          </Suspense>
        </ErrorBoundary>
      </main>
      {!isWorkspace && <PublicFooter />}
    </div>
  );
};

export default App;
