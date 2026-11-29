import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FlaskConical, Wrench, GraduationCap, Home, Users } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { ENTITY_NAME, SUPPORT_MAILBOX, TIPS_MAILBOX } from '../config/site';

export const AboutPage: React.FC = () => (
  <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
    <SEOHead
      title="About CatalystLab — Who We Are and How We Work"
      description="CatalystLab is an independent buying guide for makers, students, remote workers and small labs. Funded by Amazon Associates — scored before we ever link."
      canonicalPath="/about"
    />
    <Crumbs trail={[['About', '/about']]} />

    <header className="mt-5">
      <p className="kicker kicker--amber">About</p>
      <h1 className="h-1 mt-2">A buying guide with an address, an inbox and a rubric</h1>
      <p className="lede mt-4">
        {ENTITY_NAME} publishes CatalystLab.tech because buying technical gear is full of rendered foam:
        "blazing fast", "pro grade", "perfect for everyone". We think a $40 USB-C hub deserves the same
        rigor as a $400 workstation — a published rubric and a score you can check.
      </p>
    </header>

    <section className="mt-8 prose-lab">
      <h2>Who we write for</h2>
    </section>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      {[
        { Icon: Wrench, title: 'Makers & hardware hackers', body: 'Soldering stations, lab meters, enclosures and dev boards — judged on evidence, not brand mythology.' },
        { Icon: GraduationCap, title: 'Students & educators', body: 'Microscopes, robotics and STEM kits that survive actual enthusiasm, from ages 6 to engineering school.' },
        { Icon: Home, title: 'Home-lab builders', body: 'Mini PCs, UPS units, NVMe storage, quiet networking — sized for a shelf, not a server room.' },
        { Icon: Users, title: 'Remote workers', body: 'Desk gear and connectivity that disappears when the call starts — hubs, arms, lighting, audio.' },
      ].map(({ Icon, title, body }) => (
        <div key={title} className="card p-5">
          <Icon size={20} className="text-[var(--color-signal-deep)]" aria-hidden="true" />
          <h2 className="h-3 mt-2">{title}</h2>
          <p className="mt-1 text-[0.88rem] leading-relaxed text-[var(--color-ink-soft)]">{body}</p>
        </div>
      ))}
    </div>

    <div className="prose-lab mt-8">
      <h2>How we\'re funded</h2>
      <p>
        CatalystLab is funded by the Amazon Associates program and, in future, clearly-labelled display ads.
        That means when you buy through a link on this site we may earn a small commission at no cost to you.
        It never means a product scored better because of it — scores are computed from published specs and third-party research via the published Catalyst Score rubric, locked in code, and the link hunt happens afterwards. Details: <Link to="/disclosure">full affiliate disclosure</Link>.
      </p>

      <h2>What we are not</h2>
      <ul>
        <li>Not a reseller — we hold no inventory and fulfil nothing.</li>
        <li>Not a sponsored-content mill — no sponsored posts, no paid placements, no "partner reviews" without a giant label.</li>
        <li>Not a coupon site — we would rather you pay full price for the right tool than half price for the wrong one.</li>
        <li>Not infallible — we publish our errata and update dates precisely so you can tell when to distrust a page.</li>
      </ul>

      <h2>Tip the bench</h2>
      <p>
        Product submissions, corrections, or "you scored the wrong thing": <a href={`mailto:${TIPS_MAILBOX}`}>{TIPS_MAILBOX}</a>.
        Everything else — orders, partnerships, legal: <a href={`mailto:${SUPPORT_MAILBOX}`}>{SUPPORT_MAILBOX}</a>.
      </p>
    </div>

    <p className="mt-8">
      <Link to="/methodology" className="btn btn--ink">Read the Catalyst Score methodology <ArrowRight size={16} aria-hidden="true" /></Link>
    </p>
  </div>
);
