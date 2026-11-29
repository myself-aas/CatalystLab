import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Search, Clock3, ArrowRight, NotebookPen } from 'lucide-react';
import { DEFAULT_BLOG_COVER, getAllPosts } from '../lib/blogLoader';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';

export const BlogsPage: React.FC = () => {
  const posts = getAllPosts();
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('All');

  const topics = useMemo(() => ['All', ...Array.from(new Set(posts.map((p) => p.category)))], [posts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((post) => {
      const matchesTopic = topic === 'All' || post.category === topic;
      const matchesQuery =
        !q ||
        post.title.toLowerCase().includes(q) ||
        post.excerpt.toLowerCase().includes(q) ||
        post.tags.some((tag) => tag.toLowerCase().includes(q));
      return matchesTopic && matchesQuery;
    });
  }, [posts, query, topic]);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
      <SEOHead
        title="The Lab Notebook — Field Notes from the CatalystLab Bench"
        description="Long-form bench notes: how we test, what we broke, what we learned. Methodology deep-dives, buying mistakes to avoid, and data behind the guides."
        canonicalPath="/blogs"
      />
      <Crumbs trail={[['Lab Notebook', '/blogs']]} />

      <header className="mt-5 max-w-3xl">
        <p className="kicker kicker--amber flex items-center gap-1.5"><NotebookPen size={12} aria-hidden="true" /> The Lab Notebook</p>
        <h1 className="h-1 mt-2">Bench notes, pricing mistakes, and the occasional solder burn</h1>
        <p className="lede mt-4">Field notes from the bench behind the guides — how we test, what failed, and what we would buy with our own money.</p>
      </header>

      <div className="mt-6 flex flex-col sm:flex-row sm:items-center gap-3">
        <label className="relative flex-1 max-w-md">
          <span className="sr-only">Search posts</span>
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--color-ink-mute)]" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the notebook…"
            className="w-full h-11 rounded-full border border-[var(--color-line-strong)] bg-white pl-11 pr-4 text-[0.95rem] focus:outline-none focus:ring-2 focus:ring-[var(--color-signal)]"
          />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by topic">
          {topics.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTopic(t)}
              aria-pressed={topic === t}
              className={`chip cursor-pointer transition-colors ${topic === t ? 'bg-[var(--color-ink)] text-white border-[var(--color-ink)]' : ''}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="mt-10 card p-8 text-center text-[var(--color-ink-soft)]">Nothing in the notebook matches “{query}”. Try a broader term — or check the <Link to="/best" className="underline underline-offset-2 font-semibold">buying guides</Link>.</p>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((post) => (
            <Link key={post.slug} to={`/blogs/${post.slug}`} className="card card--hover overflow-hidden group flex flex-col">
              <div className="aspect-[16/9] overflow-hidden bg-[var(--color-bench)]">
                <img
                  src={post.coverImage ?? DEFAULT_BLOG_COVER}
                  alt=""
                  loading="lazy"
                  className="w-full h-full object-cover opacity-95 group-hover:scale-[1.03] transition-transform duration-500"
                />
              </div>
              <div className="p-5 flex flex-col flex-1">
                <span className="chip w-fit">{post.category}</span>
                <h2 className="mt-2.5 font-bold leading-snug group-hover:text-[var(--color-signal-deep)] transition-colors">{post.title}</h2>
                <p className="mt-2 text-[0.85rem] text-[var(--color-ink-soft)] leading-snug line-clamp-2">{post.excerpt}</p>
                <div className="mt-auto pt-4 flex items-center gap-3 text-[0.72rem] font-mono-data text-[var(--color-ink-mute)]">
                  <span>{post.date}</span>
                  <span className="inline-flex items-center gap-1"><Clock3 size={11} aria-hidden="true" /> {post.readTime}</span>
                  <ArrowRight size={13} className="ml-auto text-[var(--color-signal-deep)]" aria-hidden="true" />
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};
