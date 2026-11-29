import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Hammer, Hourglass, BarChart3, ShoppingCart } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { KitItemRow } from '../components/affiliate/ProductBox';
import { PROJECT_BY_SLUG, getProduct } from '../data';
import { NotFoundPage } from './NotFoundPage';

export const ProjectDetailPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const project = PROJECT_BY_SLUG.get(slug);

  if (!project) return <NotFoundPage />;

  const total = project.productIds.reduce((sum, id) => sum + getProduct(id).price, 0);

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
      <SEOHead
        title={`${project.title} — Build Guide | CatalystLab`}
        description={project.dek}
        canonicalPath={`/projects/${project.slug}`}
        ogType="article"
      />
      <Crumbs trail={[['Projects', '/projects'], [project.title, `/projects/${project.slug}`]]} />

      <header className="mt-5">
        <p className="kicker kicker--amber">Build this in a weekend</p>
        <h1 className="h-1 mt-2">{project.title}</h1>
        <p className="lede mt-3">{project.dek}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="chip chip--amber"><Hammer size={11} aria-hidden="true" /> {project.difficulty}</span>
          <span className="chip"><BarChart3 size={11} aria-hidden="true" /> {project.cost}</span>
          <span className="chip"><Hourglass size={11} aria-hidden="true" /> {project.time}</span>
        </div>
      </header>

      <div className="mt-5"><DisclosureBanner /></div>

      <div className="prose-lab mt-6">
        {project.intro.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
      </div>

      {/* Shop the project */}
      <section className="mt-8" aria-label="Shop this project">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="h-2 flex items-center gap-2"><ShoppingCart size={20} aria-hidden="true" /> Shop the project</h2>
          <p className="font-mono-data text-sm text-[var(--color-ink-mute)]">Scored hardware subtotal: <strong className="text-[var(--color-ink)]">~${total}</strong></p>
        </div>
        <div className="card overflow-hidden mt-3">
          <div className="overflow-x-auto">
            <table className="spec-table">
              <caption className="sr-only">{project.title} — parts list</caption>
              <thead>
                <tr><th scope="col">Part</th><th scope="col">Price</th><th scope="col">Score</th><th scope="col">Note</th><th scope="col"><span className="sr-only">Link</span></th></tr>
              </thead>
              <tbody>
                {project.productIds.map((id) => {
                  const p = getProduct(id);
                  return <KitItemRow key={id} product={p} qty={1} note={p.bestFor} />;
                })}
              </tbody>
            </table>
          </div>
          <p className="small mute px-4 py-2 border-t border-[var(--color-line)] bg-[var(--color-paper)]">
            Aux parts (wire, solder, case screws, breadboard) add ~$15 depending on the parts you already own. Prices are typical street and change hourly.
          </p>
        </div>
      </section>

      {/* Steps */}
      <section className="mt-8" aria-label="Build steps">
        <h2 className="h-2">The build, in order</h2>
        <ol className="mt-4 grid gap-4">
          {project.steps.map((step, i) => (
            <li key={i} className="card p-5 grid grid-cols-[auto_1fr] gap-4">
              <span className="font-mono-data text-2xl font-bold text-[var(--color-amber-deep)] leading-none">{String(i + 1).padStart(2, '0')}</span>
              <span>
                <h3 className="font-bold">{step.heading}</h3>
                <p className="mt-1.5 text-[0.92rem] leading-relaxed text-[var(--color-ink-soft)]">{step.body}</p>
              </span>
            </li>
          ))}
        </ol>
      </section>

      {/* FAQs */}
      {project.faqs.length > 0 && (
        <section className="mt-8" aria-label="Frequently asked questions">
          <h2 className="h-2">Before you start</h2>
          <dl className="mt-3 divide-y divide-[var(--color-line)] card">
            {project.faqs.map((faq) => (
              <div key={faq.question} className="p-5">
                <dt className="font-bold text-[0.95rem]">{faq.question}</dt>
                <dd className="mt-1.5 text-[0.9rem] leading-relaxed text-[var(--color-ink-soft)]">{faq.answer}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {project.related.length > 0 && (
        <section className="mt-8" aria-label="Related reading">
          <h2 className="kicker mb-2">Keep going</h2>
          <ul className="grid gap-2">
            {project.related.map((item) => (
              <li key={item.to}>
                <Link to={item.to} className="card card--hover px-4 py-3 flex items-center justify-between gap-4 font-semibold text-[0.9rem] hover:text-[var(--color-signal-deep)]">
                  {item.label}
                  <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-8">
        <Link to="/projects" className="inline-flex items-center gap-1.5 text-[0.88rem] font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4">
          <ArrowLeft size={15} aria-hidden="true" /> All weekend builds
        </Link>
      </p>
    </div>
  );
};
