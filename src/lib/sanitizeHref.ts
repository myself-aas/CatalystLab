/**
 * Sanitize a URL from untrusted content (blog frontmatter, MDX bodies).
 *
 * Allowed: absolute http(s), mailto, and site-relative paths. Everything else —
 * `javascript:`, `data:`, `vbscript:`, protocol-relative `//host` — is refused,
 * and callers render plain text instead of the link.
 */
export function sanitizeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const trimmed = href.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return undefined;
    return trimmed;
  }
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (/^http:\/\//i.test(trimmed)) return trimmed.replace(/^http:/i, 'https:');
  if (/^mailto:/i.test(trimmed)) return trimmed;

  return undefined;
}
