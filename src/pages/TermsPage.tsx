import React from 'react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { ENTITY_NAME, SUPPORT_MAILBOX } from '../config/site';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="mt-6">
    <h2 className="h-3">{title}</h2>
    <div className="mt-2 text-[0.92rem] leading-relaxed text-[var(--color-ink-soft)] space-y-2">{children}</div>
  </section>
);

export const TermsPage: React.FC = () => (
  <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
    <SEOHead
      title="Terms of Use — The Rules for Using This Site"
      description="The terms on which CatalystLab provides its editorial content: not professional advice, prices change, trademarks belong to their owners, and links go to Amazon."
      canonicalPath="/terms"
    />
    <Crumbs trail={[['Terms of Use', '/terms']]} />
    <header className="mt-5">
      <p className="kicker kicker--amber">Terms · Effective 2026-11-29</p>
      <h1 className="h-1 mt-2">Terms of use</h1>
      <p className="lede mt-3">By using CatalystLab.tech you agree to these terms. They are short because the product is editorial, not transactional.</p>
    </header>

    <Section title="Editorial content, not professional advice">
      <p>Content on this site is general information from our editors, not professional, legal, electrical or safety advice for your specific situation. Working with mains electricity, batteries, soldering fumes or chemicals is your responsibility — follow the equipment manufacturer\'s instructions and local regulations. When in doubt, hire a qualified person.</p>
    </Section>

    <Section title="Accuracy, prices and availability">
      <p>Scores reflect our instruments and rubric at the time of writing and may change with firmware, hardware revisions or bench re-tests. Prices, stock and shipping terms on third-party sites (including Amazon) change without notice; the live Amazon listing is the only binding source for a purchase. We do not guarantee any price shown here.</p>
    </Section>

    <Section title="Affiliate links">
      <p>This site participates in the Amazon Associates program. Clicking a retail link takes you to Amazon under Amazon\'s own terms, including its returns and warranty policy. {ENTITY_NAME} is not a party to your purchase contract with Amazon and is not responsible for it. See the <a href="/disclosure" className="underline underline-offset-2 font-semibold">affiliate disclosure</a> for how we earn and how we score.</p>
    </Section>

    <Section title="Intellectual property">
      <p>Our text, photographs of bench setups, charts and the Catalyst Score rubric are © {ENTITY_NAME}. You may quote short excerpts with attribution and a link. You may not republish full articles, scrape the catalog in bulk, or present our scores as your own. Manufacturer names and marks belong to their owners; mention implies no endorsement.</p>
    </Section>

    <Section title="Acceptable use">
      <p>No scraping for re-publication, no framing that misrepresents affiliation, no abuse of the contact endpoints, and no use of the content to train a model claiming to be CatalystLab. Reasonable personal and educational use is welcome — link generously.</p>
    </Section>

    <Section title="Liability">
      <p>The site is provided “as is”. To the maximum extent permitted by law, {ENTITY_NAME} disclaims liability for purchases made based on this content, for interruptions, or for third-party sites. Nothing in these terms limits rights that cannot be limited under applicable law.</p>
    </Section>

    <Section title="Governing law and contact">
      <p>These terms are governed by the laws of the jurisdiction in which {ENTITY_NAME} is organized, without regard to conflict-of-law rules. Questions: <a href={`mailto:${SUPPORT_MAILBOX}`} className="underline underline-offset-2 font-semibold">{SUPPORT_MAILBOX}</a>.</p>
    </Section>
  </div>
);
