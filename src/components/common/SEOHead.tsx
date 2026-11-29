import React, { useEffect } from 'react';
import { SITE_ORIGIN, canonicalUrlFor, robotsDirectiveFor } from '../../config/site';

export interface SEOProps {
  title: string;
  description: string;
  /** Path-only canonical (e.g. '/best/nvme-enclosures'); composed with the site origin. */
  canonicalPath: string;
  ogType?: 'website' | 'article';
  ogImage?: string;
  /** Explicit robots override — used by the client-rendered 404 state. */
  robots?: string;
  /** When true, `title` is used exactly as given instead of appending the site suffix. */
  absoluteTitle?: boolean;
}

const setMeta = (selector: string, attr: 'name' | 'property', key: string, content: string) => {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
};

/**
 * Client-side head manager for SPA navigation. The prerendered HTML already
 * carries the right head for first paint; this keeps it correct as the user
 * navigates without a reload.
 */
export const SEOHead: React.FC<SEOProps> = ({
  title,
  description,
  canonicalPath,
  ogType = 'website',
  ogImage = '/og-image.png',
  robots,
  absoluteTitle = false,
}) => {
  useEffect(() => {
    const fullTitle = absoluteTitle ? title : `${title} | CatalystLab`;
    document.title = fullTitle;

    const url = canonicalUrlFor(canonicalPath);
    const image = ogImage.startsWith('http') ? ogImage : `${SITE_ORIGIN}${ogImage}`;

    setMeta('meta[name="description"]', 'name', 'description', description);
    setMeta('meta[property="og:title"]', 'property', 'og:title', fullTitle);
    setMeta('meta[property="og:description"]', 'property', 'og:description', description);
    setMeta('meta[property="og:url"]', 'property', 'og:url', url);
    setMeta('meta[property="og:type"]', 'property', 'og:type', ogType);
    setMeta('meta[property="og:image"]', 'property', 'og:image', image);
    setMeta('meta[property="og:site_name"]', 'property', 'og:site_name', 'CatalystLab');
    setMeta('meta[name="twitter:card"]', 'name', 'twitter:card', 'summary_large_image');
    setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', fullTitle);
    setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description);
    setMeta('meta[name="twitter:image"]', 'name', 'twitter:image', image);
    setMeta('meta[name="robots"]', 'name', 'robots', robots ?? robotsDirectiveFor(canonicalPath));

    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = url;
  }, [title, description, canonicalPath, ogType, ogImage, robots, absoluteTitle]);

  return null;
};
