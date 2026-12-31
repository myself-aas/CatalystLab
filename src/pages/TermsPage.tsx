import React from 'react';
import { Link } from 'react-router-dom';
import { SEOHead } from '../components/common/SEOHead';
import { ENTITY_NAME, SUPPORT_MAILBOX } from '../config/site';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="mt-8">
    <h2 className="type-heading-3">{title}</h2>
    <div className="mt-2 space-y-3 text-[0.92rem] leading-relaxed text-[var(--color-ink-soft)]">{children}</div>
  </section>
);

export const TermsPage: React.FC = () => (
  <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
    <SEOHead title="Terms of Use" description="Terms for using CatalystLab Agent Platform, accounts, project code and live previews." canonicalPath="/terms" />
    <p className="kicker kicker--amber">Agent Platform · Effective 2026-12-14</p>
    <h1 className="type-heading-1 mt-2">Terms of use</h1>
    <p className="lede mt-4">By using CatalystLab Agent Platform, you agree to these terms. The service provides authenticated project storage, editing tools and isolated previews.</p>

    <Section title="Accounts and projects">
      <p>Keep your credentials secure and provide accurate account details. Projects are private to your account unless a sharing feature is explicitly provided. You retain responsibility for source code and other content you add.</p>
      <p>Do not upload credentials, personal data you are not authorized to share, or content that violates another person&apos;s rights. Review your code before exporting, publishing or deploying it elsewhere.</p>
    </Section>

    <Section title="Preview and acceptable use">
      <p>Live React previews are provided by CodeSandbox Sandpack. Project source needed for a preview is sent to its isolated runtime. Do not put secrets in project files. Next.js and Angular runtimes are not available yet.</p>
      <p>Do not use the service to attack systems, run malicious code, evade security controls or interfere with the platform or other users.</p>
    </Section>

    <Section title="Availability and liability">
      <p>The service is provided on an “as is” and “as available” basis. Features may change or be suspended for safety, maintenance or reliability. To the maximum extent permitted by law, {ENTITY_NAME} disclaims liability for indirect losses arising from use of the service. Nothing in these terms limits rights that cannot be limited under applicable law.</p>
    </Section>

    <Section title="Governing law and contact">
      <p>These terms are governed by the laws of the jurisdiction in which {ENTITY_NAME} is organized, without regard to conflict-of-law rules. Questions: <a href={`mailto:${SUPPORT_MAILBOX}`} className="font-semibold underline underline-offset-2">{SUPPORT_MAILBOX}</a>.</p>
    </Section>

    <p className="mt-10 text-sm"><Link className="font-semibold underline underline-offset-2" to="/">Return to Agent Platform</Link></p>
  </div>
);
