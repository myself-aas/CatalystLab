import { useEffect } from 'react';
import { SITE_ORIGIN, canonicalUrlFor, robotsDirectiveFor } from '../../config/site';

interface SEOProps {
  title: string;
  description: string;
  canonicalPath: string;
  robots?: string;
  pageTitle?: string;
}

function setMeta(selector: string, attribute: 'name' | 'property', key: string, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
}

export function usePageSEO({ title, description, canonicalPath, robots, pageTitle }: SEOProps) {
  useEffect(() => {
    const fullTitle = pageTitle ?? `${title} | clab Agent Platform`;
    const canonical = canonicalUrlFor(canonicalPath);
    const image = `${SITE_ORIGIN}/icon-512.png`;

    document.title = fullTitle;
    setMeta('meta[name="description"]', 'name', 'description', description);
    setMeta('meta[property="og:title"]', 'property', 'og:title', fullTitle);
    setMeta('meta[property="og:description"]', 'property', 'og:description', description);
    setMeta('meta[property="og:url"]', 'property', 'og:url', canonical);
    setMeta('meta[property="og:type"]', 'property', 'og:type', 'website');
    setMeta('meta[property="og:image"]', 'property', 'og:image', image);
    setMeta('meta[property="og:site_name"]', 'property', 'og:site_name', 'clab Agent Platform');
    setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', fullTitle);
    setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description);
    setMeta('meta[name="robots"]', 'name', 'robots', robots ?? robotsDirectiveFor(canonicalPath));

    let canonicalLink = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = canonical;
  }, [title, description, canonicalPath, robots, pageTitle]);
}

export function SEOHead(props: SEOProps) {
  usePageSEO(props);
  return null;
}
