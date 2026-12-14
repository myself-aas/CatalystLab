import React from 'react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { ENTITY_NAME, LEGAL_MAILBOX, SUPPORT_MAILBOX } from '../config/site';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="mt-6">
    <h2 className="h-3">{title}</h2>
    <div className="mt-2 text-[0.92rem] leading-relaxed text-[var(--color-ink-soft)] space-y-2">{children}</div>
  </section>
);

export const PrivacyPage: React.FC = () => (
  <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
    <SEOHead
      title="Privacy Policy — Data, Retention and Your Rights"
      description="What data CatalystLab collects for its publication and private Build Space, how it is used, and how to exercise your privacy rights."
      canonicalPath="/privacy"
    />
    <Crumbs trail={[['Privacy Policy', '/privacy']]} />
    <header className="mt-5">
      <p className="kicker kicker--amber">Privacy · Effective 2026-12-14</p>
      <h1 className="h-1 mt-2">Privacy policy</h1>
      <p className="lede mt-3">{ENTITY_NAME} operates CatalystLab.tech as a buying-guides publication and private coding workspace. We collect only what these services need, never sell personal information, and explain where project code is processed below.</p>
    </header>

    <Section title="What we collect">
      <p><strong>1. Newsletter subscribers.</strong> If you join The Lab Bench we store your email address and the date you joined. We use it to send one monthly email. We do not share it, enrich it, or use it for ad targeting. Unsubscribe removes you within one click and within 30 days from our stores.</p>
      <p><strong>2. Contact form messages.</strong> If you write to us we store your email address and message content to be able to reply and to keep a record of corrections and product submissions. We keep these for up to 24 months.</p>
      <p><strong>3. Workspace accounts and projects.</strong> If you create a Build Space account, we store your email address, display name, password hash, session data, project names and source files. Project records are scoped to your account. Passwords are handled by Better Auth and are not stored in plaintext.</p>
      <p><strong>4. Local storage.</strong> The site stores your theme-agnostic reading preferences (e.g. dismissed banners) in your browser. This never leaves your device.</p>
      <p><strong>5. Server logs.</strong> Like every web server, ours records IP address, user agent and requested paths for security and abuse prevention. Logs rotate and are not joined with newsletter data.</p>
    </Section>

    <Section title="What we do not collect">
      <p>No advertising identifiers, cross-site trackers, fingerprinting, checkout, or payment data. Workspace accounts are used only for private project access; we do not create analytics profiles or remarketing audiences.</p>
    </Section>

    <Section title="Third parties">
      <p><strong>Amazon.</strong> When you click a retail link you go to Amazon.com, which may set its own cookies under its own privacy notice. Purchases happen entirely on Amazon — we never see your order details or payment data.</p>
      <p><strong>Neon.</strong> Workspace account, session and project records are stored in the connected Neon database.</p>
      <p><strong>CodeSandbox Sandpack.</strong> When you open a live project preview, the project source needed to render it is sent to Sandpack&apos;s isolated preview runtime. Do not place credentials or secrets in project files.</p>
      <p><strong>Hosting and CDN.</strong> The site is served via Cloudflare Pages and a Node API host; both process connection data to deliver pages.</p>
    </Section>

    <Section title="Your rights">
      <p>Depending on where you live (GDPR, UK GDPR, CCPA/CPRA and similar), you may request access, correction, export or deletion of your personal data. Email <a href={`mailto:${LEGAL_MAILBOX}`} className="underline underline-offset-2 font-semibold">{LEGAL_MAILBOX}</a>. We respond within 30 days. We do not sell personal information, so there is nothing to opt out of — but we honour the request anyway.</p>
    </Section>

    <Section title="Children">
      <p>The site is not directed at children under 13, and we knowingly collect nothing from them. STEM kit guides are written for adults who buy for kids.</p>
    </Section>

    <Section title="Changes and contact">
      <p>Material changes to this policy are published with a new effective date at the top of this page. Questions: <a href={`mailto:${SUPPORT_MAILBOX}`} className="underline underline-offset-2 font-semibold">{SUPPORT_MAILBOX}</a>.</p>
    </Section>
  </div>
);
