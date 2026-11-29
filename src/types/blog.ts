import type { BlogPostMeta } from '@blogs/src/lib/postSchema';

export type { BlogPostMeta };

/** A post with its asset URLs resolved for the client. */
export interface BlogPost extends BlogPostMeta {
  coverImage?: string;
  authorAvatar?: string;
}
