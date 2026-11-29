import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import type { MDXContent } from 'mdx/types';
import { ArrowLeft, Clock3, Share2, Check } from 'lucide-react';
import { getPostBySlug, getPostMeta } from '../lib/blogLoader';
import { mdxComponents } from '@blogs/src/components';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { logger } from '../lib/logger';
import { NotFoundPage } from './NotFoundPage';

export const BlogPostPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const post = getPostMeta(slug);
  const [body, setBody] = useState<{ slug: string; Content: MDXContent } | null>(null);
  const [bodyFailed, setBodyFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBodyFailed(false);
    window.scrollTo({ top: 0 });
    getPostBySlug(slug)
      .then((loaded) => {
        if (!cancelled && loaded) setBody({ slug, Content: loaded.Content });
      })
      .catch((error: unknown) => {
        logger.error('post body failed to load', error);
        if (!cancelled) setBodyFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);

  if (!post) return <NotFoundPage />;

  const Content = body?.slug === slug ? body.Content : null;
  const shareUrl = typeof window !== 'undefined' ? window.location.href : `/blogs/${slug}`;

  const onShare = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      /* clipboard unavailable — button just stays silent */
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-10">
      <SEOHead
        title={post.seoTitle ?? post.title}
        description={post.excerpt}
        canonicalPath={`/blogs/${post.slug}`}
        ogType="article"
        ogImage={post.coverImage}
        absoluteTitle
      />
      <Crumbs trail={[['Lab Notebook', '/blogs'], [post.title.length > 64 ? post.title.slice(0, 61) + '…' : post.title, `/blogs/${post.slug}`]]} />

      <article className="mt-6">
        <p className="kicker kicker--amber">{post.category}</p>
        <h1 className="h-1 mt-2">{post.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-4 text-[0.78rem] text-[var(--color-ink-mute)]">
          <span className="font-semibold text-[var(--color-ink-soft)]">{post.author}</span>
          <span>{post.date}</span>
          <span className="inline-flex items-center gap-1"><Clock3 size={12} aria-hidden="true" /> {post.readTime}</span>
          <button type="button" onClick={onShare} className="inline-flex items-center gap-1.5 font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4" aria-label="Copy link to this post">
            {copied ? <Check size={13} aria-hidden="true" /> : <Share2 size={13} aria-hidden="true" />}
            {copied ? 'Link copied' : 'Share'}
          </button>
        </div>

        <div className="mt-5"><DisclosureBanner /></div>

        <div className="prose-lab mt-6 [&_a]:text-[var(--color-signal-deep)] [&_a]:underline [&_a]:underline-offset-2">
          {Content ? (
            <Content components={mdxComponents} />
          ) : bodyFailed ? (
            <p role="alert">This notebook entry failed to load in your browser. The static version in the page shell still has the summary above.</p>
          ) : (
            <>
              <p>{post.excerpt}</p>
              <div className="skeleton h-4 w-3/4 my-3" />
              <div className="skeleton h-4 w-full my-3" />
              <div className="skeleton h-4 w-5/6 my-3" />
            </>
          )}
        </div>
      </article>

      <p className="mt-10">
        <Link to="/blogs" className="inline-flex items-center gap-1.5 text-[0.88rem] font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4">
          <ArrowLeft size={15} aria-hidden="true" /> All bench notes
        </Link>
      </p>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: post.title,
            description: post.excerpt,
            datePublished: post.publishedAt,
            dateModified: post.publishedAt,
            author: { '@type': 'Organization', name: post.author },
            publisher: { '@type': 'Organization', name: 'CatalystLab Inc.' },
          }),
        }}
      />
    </div>
  );
};
