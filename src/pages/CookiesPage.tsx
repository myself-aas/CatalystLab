import React from 'react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { ENTITY_NAME, SUPPORT_MAILBOX } from '../config/site';

export const CookiesPage: React.FC = () => (
  <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
    <SEOHead
      title="Cookie Policy — The Short List of What Stores What"
      description="CatalystLab sets no advertising cookies. Here is the complete list of what is stored in your browser and what Amazon stores when you click a retail link."
      canonicalPath="/cookies"
    />
    <Crumbs trail={[['Cookie Policy', '/cookies']]} />
    <header className="mt-5">
      <p className="kicker kicker--amber">Cookies · Effective 2026-11-29</p>
      <h1 className="h-1 mt-2">Cookie policy</h1>
      <p className="lede mt-3">The complete list. There is no hidden row.</p>
    </header>

    <section className="mt-8">
      <h2 className="h-3">Set by {ENTITY_NAME}</h2>
      <div className="card overflow-hidden mt-3">
        <table className="spec-table">
          <thead>
            <tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Purpose</th><th scope="col">Lifetime</th></tr>
          </thead>
          <tbody>
            <tr>
              <td className="num">catalystlab.reading-prefs</td>
              <td>localStorage</td>
              <td>Remembers dismissed banners and UI preferences</td>
              <td>Until you clear site data</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="small mute mt-2">That is the entire first-party list. No analytics cookie, no advertising cookie, no A/B testing cookie, no session identifier.</p>
    </section>

    <section className="mt-8">
      <h2 className="h-3">Set by Amazon (only if you click through)</h2>
      <p className="mt-2 text-[0.92rem] leading-relaxed text-[var(--color-ink-soft)]">
        When you click a “View on Amazon” link, Amazon may set cookies under its own privacy notice — including the Associates cookie that credits this site for your purchase. Those cookies are Amazon\'s, governed by Amazon\'s policy, and they exist because affiliate programs require attribution. You can block them with your browser settings or a content blocker; purchases still work, we simply earn nothing.
      </p>
    </section>

    <section className="mt-8">
      <h2 className="h-3">Your controls</h2>
      <p className="mt-2 text-[0.92rem] leading-relaxed text-[var(--color-ink-soft)]">
        Clear site data any time; the site works fully without localStorage. For Amazon\'s cookies, see <a href="https://www.amazon.com/gp/help/customer/display.html?nodeId=GX7NJQ4ZB8MHFRNJ" className="underline underline-offset-2 font-semibold" rel="noopener noreferrer">Amazon\'s cookie help page</a>. Questions: <a href={`mailto:${SUPPORT_MAILBOX}`} className="underline underline-offset-2 font-semibold">{SUPPORT_MAILBOX}</a>.
      </p>
    </section>
  </div>
);
