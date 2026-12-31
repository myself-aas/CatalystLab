import React from 'react';
import { Link } from 'react-router-dom';
import { SEOHead } from '../components/common/SEOHead';
import { ENTITY_NAME, LEGAL_MAILBOX, SUPPORT_MAILBOX } from '../config/site';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="mt-8">
    <h2 className="type-heading-3">{title}</h2>
    <div className="mt-2 space-y-3 text-[0.92rem] leading-relaxed text-[var(--color-ink-soft)]">{children}</div>
  </section>
);

export const PrivacyPage: React.FC = () => (
  <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
    <SEOHead title="Privacy Policy" description="How CatalystLab Agent Platform handles account, project, preview and browser data, and its current advertising disclosure." canonicalPath="/privacy" />
    <p className="kicker kicker--amber">Agent Platform · Effective 2026-12-24</p>
    <h1 className="type-heading-1 mt-2">Privacy policy</h1>
    <p className="lede mt-4">{ENTITY_NAME} operates a private coding workspace. This policy explains the information needed to provide accounts, project persistence and live previews.</p>

    <Section title="Account and project data">
      <p>Supabase Authentication manages sign-in credentials and account records, including email/password credentials, Google sign-in, and GitHub sign-in. CatalystLab does not store passwords or Supabase authentication sessions in Neon. Neon stores workspace project records associated with a server-verified Supabase user ID.</p>
      <p>Project names and source files are stored per account. Server-side authorization checks the signed-in user for every project read, update and delete. You may request access, export or deletion of account data by contacting us.</p>
      <p>Service logs may include IP address, user agent and requested paths for security and reliability. They are not used to create advertising profiles.</p>
    </Section>

    <Section title="Live preview processing">
      <p>When you open a live React preview, source needed to render the project is sent to CodeSandbox Sandpack&apos;s isolated preview runtime. Preview code is not executed by the CatalystLab origin or Express server. Do not put passwords, API keys or other secrets in project files.</p>
      <p>Neon stores account and project data. The hosting provider processes connection data needed to deliver the application.</p>
    </Section>

    <Section title="Cookies and browser storage">
      <p>Supabase Authentication manages browser sign-in persistence and may use browser storage for its session and sign-in verification. The workspace sends a Supabase access token in the Authorization header for private project operations; it does not use a CatalystLab session cookie. Google and GitHub sign-in open the provider through Supabase and may use provider-managed cookies according to each provider’s policies. GitHub sign-in requests basic profile/email identity only, not repository access.</p>
      <p>Browser session storage holds a pending project brief and starter choice during sign-in. Local browser storage may retain unsaved project names and source for recovery, scoped to your account and project; these drafts are removed after a successful save, when you discard them, or when you delete the project. Clearing site data also removes local copies. The workspace does not use advertising cookies or cross-site tracking pixels.</p>
    </Section>

    <Section title="Advertising and third-party data">
      <p>We do not currently load Google AdSense or other advertising scripts, and we do not use advertising cookies or cross-site tracking pixels. If advertising is enabled in the future, Google and other third-party vendors may place or read cookies, web beacons or similar identifiers on your browser and may receive IP addresses and page URLs to deliver and measure ads and help prevent fraud. Google may use advertising cookies, including the DoubleClick cookie, to serve ads based on prior visits to this or other websites. Other vendors may use similar technologies according to their own policies.</p>
      <p>We will update this policy before enabling advertising and implement applicable consent requirements. Learn more about <a href="https://www.google.com/policies/privacy/partners/" className="font-semibold underline underline-offset-2">how Google uses information from sites that use its services</a> and <a href="https://adssettings.google.com/" className="font-semibold underline underline-offset-2">Google ad settings</a>, including controls for personalized advertising. The current Google sign-in option is separate from advertising; any Google-managed sign-in cookies are described above.</p>
    </Section>

    <Section title="Your rights and contact">
      <p>Depending on where you live, you may request access, correction, export or deletion of personal data under applicable privacy laws. Contact <a href={`mailto:${LEGAL_MAILBOX}`} className="font-semibold underline underline-offset-2">{LEGAL_MAILBOX}</a>. General questions: <a href={`mailto:${SUPPORT_MAILBOX}`} className="font-semibold underline underline-offset-2">{SUPPORT_MAILBOX}</a>. More information is available on our <Link to="/contact" className="font-semibold underline underline-offset-2">contact page</Link>.</p>
    </Section>

    <Section title="Children and changes">
      <p>CatalystLab is not directed at children under 13. Material changes to this policy will be published here with an updated effective date.</p>
    </Section>

    <p className="mt-10 text-sm"><Link className="font-semibold underline underline-offset-2" to="/">Return to Agent Platform</Link></p>
  </div>
);
