/**
 * Amazon Associates link builder. Every outbound retail link on the site goes
 * through `amazonLink`, which guarantees the store tag is present and the
 * URL is a well-formed amazon.com search link. We deliberately use
 * `amazon.com/s?k=<terms>` search URLs rather than hard-coded /dp/ ASINs:
 * they never 404 when Amazon re-lists a product under a new ASIN, and they
 * keep working when a listing goes out of stock.
 */
import { AMAZON_ASSOCIATE_TAG } from '../config/site';

export const AMAZON_BASE = 'https://www.amazon.com';

/** Build a tagged Amazon search URL for a product query. */
export function amazonLink(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new Error('amazonLink: query must not be empty');
  }
  return `${AMAZON_BASE}/s?k=${encodeURIComponent(trimmed)}&tag=${AMAZON_ASSOCIATE_TAG}`;
}

/** The Associates tag in use, for disclosure copy and tests. */
export function amazonAssociateTag(): string {
  return AMAZON_ASSOCIATE_TAG;
}

/**
 * Standard rel attribute for every outbound retail link. `sponsored` is the
 * signal Google asks for on affiliate links; `nofollow` keeps us on the safe
 * side of the paid-link guidance; `noopener` for the new tab.
 */
export const AFFILIATE_REL = 'sponsored nofollow noopener';
