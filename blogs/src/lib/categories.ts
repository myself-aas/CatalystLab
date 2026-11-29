/** Allowed `category` values. Dependency-free so list views can import it cheaply. */
export const BLOG_CATEGORIES = [
  'Buying Guides',
  'Home Lab',
  'Maker Lab',
  'STEM Lab',
  'Desk Lab',
  'Methodology',
  'Deals & Seasonal',
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];
