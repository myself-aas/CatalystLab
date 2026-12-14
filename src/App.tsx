import React, { useEffect, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MaterialWebLoader } from './components/MaterialWebLoader';

import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';

// Lazy-load everything below the fold to keep first paint tiny.
const BestIndexPage = React.lazy(() => import('./pages/BestIndexPage').then((m) => ({ default: m.BestIndexPage })));
const GuideDetailPage = React.lazy(() => import('./pages/GuideDetailPage').then((m) => ({ default: m.GuideDetailPage })));
const ReviewsIndexPage = React.lazy(() => import('./pages/ReviewsIndexPage').then((m) => ({ default: m.ReviewsIndexPage })));
const ReviewDetailPage = React.lazy(() => import('./pages/ReviewDetailPage').then((m) => ({ default: m.ReviewDetailPage })));
const KitsIndexPage = React.lazy(() => import('./pages/KitsIndexPage').then((m) => ({ default: m.KitsIndexPage })));
const KitDetailPage = React.lazy(() => import('./pages/KitDetailPage').then((m) => ({ default: m.KitDetailPage })));
const ProjectsIndexPage = React.lazy(() => import('./pages/ProjectsIndexPage').then((m) => ({ default: m.ProjectsIndexPage })));
const ProjectDetailPage = React.lazy(() => import('./pages/ProjectDetailPage').then((m) => ({ default: m.ProjectDetailPage })));
const ExperimentsIndexPage = React.lazy(() => import('./pages/ExperimentsIndexPage').then((m) => ({ default: m.ExperimentsIndexPage })));
const ExperimentDetailPage = React.lazy(() => import('./pages/ExperimentDetailPage').then((m) => ({ default: m.ExperimentDetailPage })));
const DealsPage = React.lazy(() => import('./pages/DealsPage').then((m) => ({ default: m.DealsPage })));
const MethodologyPage = React.lazy(() => import('./pages/MethodologyPage').then((m) => ({ default: m.MethodologyPage })));
const AboutPage = React.lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ContactPage = React.lazy(() => import('./pages/ContactPage').then((m) => ({ default: m.ContactPage })));
const DisclosurePage = React.lazy(() => import('./pages/DisclosurePage').then((m) => ({ default: m.DisclosurePage })));
const PrivacyPage = React.lazy(() => import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })));
const TermsPage = React.lazy(() => import('./pages/TermsPage').then((m) => ({ default: m.TermsPage })));
const CookiesPage = React.lazy(() => import('./pages/CookiesPage').then((m) => ({ default: m.CookiesPage })));
const BlogsPage = React.lazy(() => import('./pages/BlogsPage').then((m) => ({ default: m.BlogsPage })));
const BlogPostPage = React.lazy(() => import('./pages/BlogPostPage').then((m) => ({ default: m.BlogPostPage })));
const LabPage = React.lazy(() => import('./pages/LabPage').then((m) => ({ default: m.LabPage })));

const PageFallback: React.FC = () => (
  <div className="mx-auto max-w-6xl px-4 sm:px-6 py-24" role="status" aria-label="Loading page">
    <div className="skeleton h-6 w-48" />
    <div className="skeleton h-12 w-3/4 mt-4" />
    <div className="skeleton h-4 w-full mt-6" />
    <div className="skeleton h-4 w-5/6 mt-2" />
    <div className="skeleton h-4 w-4/6 mt-2" />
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
  const isLab = location.pathname === '/lab' || location.pathname.startsWith('/lab/');

  return (
    <div className={`app-shell flex flex-col min-h-screen bg-[var(--color-paper)] ${isLab ? 'lab-app-shell' : ''}`}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:top-0 focus:left-0 focus:m-2 focus:rounded-lg focus:bg-[var(--color-ink)] focus:px-4 focus:py-3 focus:text-white font-semibold"
      >
        Skip to main content
      </a>
      <ScrollToTop />
      {isLab && <MaterialWebLoader />}
      {!isLab && <Navbar />}

      <main id="main-content" className={`flex-1 w-full ${isLab ? 'lab-route-main' : ''}`}>
        <ErrorBoundary variant="route">
          <Suspense fallback={<PageFallback />}>
            <Routes location={location} key={location.pathname}>
              <Route path="/" element={<HomePage />} />

              {/* Buying guides */}
              <Route path="/best" element={<BestIndexPage />} />
              <Route path="/best/:slug" element={<GuideDetailPage />} />

              {/* Reviews */}
              <Route path="/reviews" element={<ReviewsIndexPage />} />
              <Route path="/reviews/:slug" element={<ReviewDetailPage />} />

              {/* Catalyst Kits */}
              <Route path="/kits" element={<KitsIndexPage />} />
              <Route path="/kits/:slug" element={<KitDetailPage />} />

              {/* Weekend builds */}
              <Route path="/projects" element={<ProjectsIndexPage />} />
              <Route path="/projects/:slug" element={<ProjectDetailPage />} />

              {/* Bench experiments */}
              <Route path="/experiments" element={<ExperimentsIndexPage />} />
              <Route path="/experiments/:slug" element={<ExperimentDetailPage />} />

              {/* Deals calendar */}
              <Route path="/deals" element={<DealsPage />} />

              {/* Editorial & trust */}
              <Route path="/methodology" element={<MethodologyPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/disclosure" element={<DisclosurePage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/cookies" element={<CookiesPage />} />
              {/* /security is a permanent 301 to /methodology (see src/config/routeAliases.ts) */}

              {/* Private coding workspace */}
              <Route path="/lab" element={<LabPage />} />
              <Route path="/lab/:projectId" element={<LabPage />} />

              {/* Lab Notebook (MDX blog) */}
              <Route path="/blogs" element={<BlogsPage />} />
              <Route path="/blogs/:slug" element={<BlogPostPage />} />

              {/* Legacy aliases that still render (single canonical target) */}
              <Route path="/methodology.html" element={<Navigate to="/methodology" replace />} />

              {/* 404 */}
              <Route path="/404" element={<NotFoundPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>

      {!isLab && <Footer />}
    </div>
  );
};

export default App;
