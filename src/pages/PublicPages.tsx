import { useParams } from 'react-router-dom';
import { SEOHead } from '../components/common/SEOHead';
import { publicRouteFor } from '../config/site';
import { articleForSlug } from '../content/publicArticles';
import { AboutContent, ArticleContent, BlogIndex, ContactContent } from './PublicContent';
import { NotFoundPage } from './NotFoundPage';

function RouteSEO({ path }: { path: string }) {
  const route = publicRouteFor(path);
  if (!route) return null;
  return <SEOHead title={route.title} pageTitle={route.title} description={route.description} canonicalPath={route.path} />;
}

export function BlogPage() {
  return <><RouteSEO path="/blog" /><BlogIndex /></>;
}

export function BlogArticlePage() {
  const { slug } = useParams();
  const article = articleForSlug(slug);
  if (!article) return <NotFoundPage />;
  return <><RouteSEO path={`/blog/${article.slug}`} /><ArticleContent article={article} /></>;
}

export function AboutPage() {
  return <><RouteSEO path="/about" /><AboutContent /></>;
}

export function ContactPage() {
  return <><RouteSEO path="/contact" /><ContactContent /></>;
}
