/**
 * Client entry point for blog content (MDX file-based, build-time compiled).
 *
 * - Metadata comes from `virtual:blog-index` (validated frontmatter of every
 *   published post, see `blogs/src/lib/vitePlugin.ts`), so listing posts is
 *   synchronous and costs no network request.
 * - Each post body is its own lazily loaded chunk compiled by `@mdx-js/rollup`.
 * - Drafts are never public: `getPostBySlug` returns `null` for them, and in
 *   production builds their chunks are empty stubs (see the plugin).
 */
import type { MDXContent } from 'mdx/types';
import { posts as indexedPosts } from 'virtual:blog-index';
import { resolveBlogAsset } from '@blogs/src/lib/assets';
import type { BlogPost, BlogPostMeta } from '@/types/blog';

const bodyModules = import.meta.glob<{ default: MDXContent }>('/blogs/posts/*.mdx');

const postFile = (slug: string) => `/blogs/posts/${slug}.mdx`;

/** Used when a post has no `coverImage` (served from `public/`). */
export const DEFAULT_BLOG_COVER = '/og-image.png';

const withAssets = (post: BlogPostMeta): BlogPostMeta => ({
  ...post,
  coverImage: resolveBlogAsset(post.coverImage),
  authorAvatar: resolveBlogAsset(post.authorAvatar),
});

const POSTS: BlogPostMeta[] = indexedPosts.map(withAssets);
const BY_SLUG = new Map(POSTS.map((post) => [post.slug, post]));

export function getAllPosts(): BlogPostMeta[] {
  return POSTS;
}

export function getPostMeta(slug: string): BlogPostMeta | undefined {
  return BY_SLUG.get(slug);
}

export async function getPostBySlug(
  slug: string,
): Promise<{ meta: BlogPostMeta; Content: MDXContent } | null> {
  const meta = BY_SLUG.get(slug);
  if (!meta) return null;
  const loader = bodyModules[postFile(slug)];
  if (!loader) return null;
  const mod = await loader();
  return { meta, Content: mod.default };
}
