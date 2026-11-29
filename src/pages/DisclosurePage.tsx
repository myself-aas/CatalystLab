import React from 'react';
import { Link } from 'react-router-dom';
import { BadgeDollarSign, Eye, ShieldCheck, Info } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { LEGAL_MAILBOX } from '../config/site';

export const DisclosurePage: React.FC = () => (
  <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
    <SEOHead
      title="Affiliate Disclosure — How CatalystLab Makes Money"
      description="CatalystLab is funded by the Amazon Associates program. Here is exactly how links work, what we earn, what we refuse to do, and how to verify a price."
      canonicalPath="/disclosure"
    />
    <Crumbs trail={[['Affiliate Disclosure', '/disclosure']]} />

    <header className="mt-5">
      <p className="kicker kicker--amber">Disclosure · Last updated 2026-11-29</p>
      <h1 className="h-1 mt-2">Affiliate disclosure, in plain language</h1>
      <p className="lede mt-4">
        Short version: links that take you to Amazon are paid links. We earn a small commission when you buy
        through them, at no extra cost to you. That is the entire business model. Here is the long version.
      </p>
    </header>

    <div className="prose-lab mt-8">
      <h2><BadgeDollarSign className="inline -mt-1" size={18} aria-hidden="true" /> The Amazon Associates program</h2>
      <p>
        CatalystLab is a participant in the Amazon Services LLC Associates Program, an affiliate advertising
        program designed to provide a means for sites to earn advertising fees by advertising and linking to
        Amazon.com. When you click a “View on Amazon” button on this site and complete a purchase, Amazon may
        pay us a commission. The price you pay is identical to what you would pay going directly to Amazon.
      </p>
      <p>
        Our Associates store identification is embedded in every retail link on this site. We also add{' '}
        <code>rel="sponsored nofollow noopener"</code> to every one of those links, because paid links should
        be labelled as what they are, both to search engines and to you.
      </p>

      <h2><Eye className="inline -mt-1" size={18} aria-hidden="true" /> What we earn, roughly</h2>
      <p>
        Amazon commission rates vary by category and change periodically. Consumer electronics and computers
        typically sit in the low single digits. A $50 hub earns us somewhere between one and two dollars —<br />
        persuasive evidence that our incentive is recommending what is actually worth buying, not what pays best.
      </p>

      <h2><ShieldCheck className="inline -mt-1" size={18} aria-hidden="true" /> The rules we hold ourselves to</h2>
      <ul>
        <li>Scores are set from published specifications and third-party research under the published Catalyst Score rubric <em>before</em> any purchase link is considered. Links follow scores, never the reverse. Figures on this edition are editorial estimates, not instrumented readings; when a dated instrumented run is published it will be labelled as such.</li>
        <li>We do not accept free products, review units, sponsorships or “partner budgets” in exchange for placement or wording. Products on this edition are selected from published specs and third-party research and are labelled accordingly; nothing is presented as lab-verified unless a dated instrumented run says so.</li>
        <li>We do not fabricate measurements. Scores and figures on this edition are editorial estimates compiled from published specs and third-party testing; see /methodology for what that means and what changes when a dated run is published.</li>
        <li>Prices shown are typical street prices at the time of writing and change constantly; the live Amazon listing is always the source of truth.</li>
        <li>If we get something wrong, we correct it with a dated errata note — never silently.</li>
      </ul>

      <h2><Info className="inline -mt-1" size={18} aria-hidden="true" /> Availability, prices and trademarks</h2>
      <p>
        Amazon prices, stock and delivery estimates change without notice; treat anything on this site as a
        snapshot, not a quote. Amazon, and any mentioned manufacturer names, are trademarks of their respective
        owners. CatalystLab is not affiliated with any manufacturer listed here.
      </p>
      <p>
        Questions about this disclosure: <a href={`mailto:${LEGAL_MAILBOX}`}>{LEGAL_MAILBOX}</a>.<br />
        Methodology: <Link to="/methodology">how the Catalyst Score is computed</Link>.<br />
        Privacy: <Link to="/privacy">what we collect and why</Link>.
      </p>
    </div>

    <div className="disclosure mt-6" role="note">
      <span><strong>FTC short form:</strong> This site contains affiliate links. If you buy through them, we may earn a commission. You pay nothing more. We only recommend what the evidence supports.</span>
    </div>
  </div>
);
