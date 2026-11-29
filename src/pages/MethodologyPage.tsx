import React from 'react';
import { Link } from 'react-router-dom';
import { FlaskConical, Scale, ShieldCheck, Eye, ArrowRight, Mail } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { SCORE_WEIGHTS, CATALYST_SCORE_VERSION } from '../data';

const ANCHORS = [
  { range: '9.0 – 10', label: 'Exceptional', meaning: 'Best in class at this price. Buy with confidence.' },
  { range: '8.0 – 8.9', label: 'Excellent', meaning: 'The smart default for most buyers; minor tradeoffs named in the review.' },
  { range: '7.0 – 7.9', label: 'Good with tradeoffs', meaning: 'Right for a specific job; read the cons before buying.' },
  { range: '6.0 – 6.9', label: 'Below the bar', meaning: 'Only buy at a deep discount, knowing exactly what you give up.' },
  { range: '< 6.0', label: 'Not recommended', meaning: 'We would not take this home ourselves.' },
];

const PROTOCOL = [
  { step: '01', title: 'Unbox and inspect', body: 'Condition, contents, manual quality, first impressions — photographed and noted before power is applied.' },
  { step: '02', title: 'Calibrate the bench', body: 'Firmware or BIOS noted, test files generated, instruments checked against known references (PSU rail check, meter sanity read).' },
  { step: '03', title: 'Run the standard loop', body: 'Every category has a fixed workload: copy loops for storage and hubs, all-core compiles for compute, continuous beam for irons, discharge cycles for UPS units.' },
  { step: '04', title: 'Log the instruments', body: 'Throughput per minute, IR-thermometer surface temps every 5 minutes, wall power, and dBA at 50 cm where fans exist. Three runs; medians reported, variance noted.' },
  { step: '05', title: 'Score before linking', body: 'The Catalyst Score is assigned from the rubric and locked — only then do we look at current Amazon pricing to sanity-check Value.' },
  { step: '06', title: 'Re-check quarterly', body: 'Price, stock and firmware drift. Each guide carries an "Updated" date; if a pick dies, we replace it and say so in the errata line.' },
];

export const MethodologyPage: React.FC = () => (
  <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
    <SEOHead
      title="The Catalyst Score — How We Test and Score Every Product"
      description="The published Catalyst Score v1.2 rubric: seven weighted axes, a fixed bench protocol, median-of-three runs, and prices checked only after the score is locked."
      canonicalPath="/methodology"
    />
    <Crumbs trail={[['Methodology', '/methodology']]} />

    <header className="mt-5">
      <p className="kicker kicker--amber">Methodology · {CATALYST_SCORE_VERSION}</p>
      <h1 className="h-1 mt-2">How the Catalyst Score works</h1>
      <p className="lede mt-4">
        A score you cannot audit is marketing. This page publishes every weight, every step of the bench protocol,
        and every thing we refuse to do — so you can disagree with our numbers on evidence, not vibes.
      </p>
      <div className="disclosure mt-5" role="note">
        <FlaskConical size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          <strong>Editorial state of this edition:</strong> the rubric, weights and protocol below are final. The
          product scores shown across the site in this edition are{' '}
          <strong>editorial estimates compiled from published specifications, third-party testing and category
          research — not instrumented readings from our bench</strong>. Where a page does carry a dated bench run
          with instruments named, it will say so explicitly; until then, treat every figure as an informed
          editorial estimate. We are not willing to print invented measurements.
        </p>
      </div>
    </header>

    {/* Rubric */}
    <section className="mt-10" aria-label="Scoring rubric">
      <h2 className="h-2 flex items-center gap-2"><Scale size={20} aria-hidden="true" /> The rubric — seven weighted axes</h2>
      <div className="card overflow-hidden mt-4">
        <table className="spec-table">
          <thead>
            <tr><th scope="col">Axis</th><th scope="col">Weight</th><th scope="col">What it measures</th></tr>
          </thead>
          <tbody>
            {SCORE_WEIGHTS.map(({ label, weight }) => (
              <tr key={label}>
                <th scope="row" className="font-semibold">{label}</th>
                <td className="num font-bold">{Math.round(weight * 100)}%</td>
                <td className="text-[var(--color-ink-soft)]">
                  {label === 'Performance' && 'Sustained throughput, speed, capability under the category\'s standard workload.'}
                  {label === 'Value for money' && 'Street price against measured capability — scored after the benchmark, never before.'}
                  {label === 'Build quality' && 'Materials, fit, finish, serviceability and expected lifespan.'}
                  {label === 'Ease of use' && 'Setup friction, drivers, app quality, manual quality, daily ergonomics.'}
                  {label === 'Noise / heat / power' && 'dBA at desk distance, surface and core temps under load, watts at idle and load.'}
                  {label === 'Upgrade potential' && 'User-serviceable parts, standard connectors, ecosystem health.'}
                  {label === 'Beginner friendliness' && 'Forgiveness for first-time builders: clarity, safety edges, community help.'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small mute mt-2">The score shown on every product page is the weighted sum, rounded to one decimal. It is computed by code from the per-axis ratings, never hand-typed.</p>
    </section>

    {/* Anchors */}
    <section className="mt-8" aria-label="Score anchors">
      <h2 className="h-2">What the numbers mean</h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {ANCHORS.map((anchor) => (
          <div key={anchor.range} className="card p-4">
            <div className="font-mono-data text-lg font-bold">{anchor.range}</div>
            <div className="font-bold text-[0.85rem] mt-0.5">{anchor.label}</div>
            <p className="small text-[var(--color-ink-soft)] mt-1 leading-snug">{anchor.meaning}</p>
          </div>
        ))}
      </div>
    </section>

    {/* Protocol */}
    <section className="mt-8" aria-label="The bench protocol">
      <h2 className="h-2 flex items-center gap-2"><FlaskConical size={20} aria-hidden="true" /> The bench protocol</h2>
      <ol className="mt-4 grid gap-3">
        {PROTOCOL.map(({ step, title, body }) => (
          <li key={step} className="card p-4 grid grid-cols-[auto_1fr] gap-4">
            <span className="font-mono-data text-lg font-bold text-[var(--color-amber-deep)]">{step}</span>
            <span>
              <strong className="text-[0.95rem]">{title}.</strong>{' '}
              <span className="text-[0.9rem] leading-relaxed text-[var(--color-ink-soft)]">{body}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>

    {/* What we refuse */}
    <section className="mt-8" aria-label="What we refuse to do">
      <h2 className="h-2 flex items-center gap-2"><ShieldCheck size={20} aria-hidden="true" /> What we refuse to do</h2>
      <ul className="mt-3 grid gap-2 text-[0.92rem] text-[var(--color-ink-soft)]">
        {[
          'No pay-to-play. A vendor cannot buy a slot, a score, a guide position or friendlier wording — pre- or post-publication.',
          'No unverified claims. Every figure is either a spec-sheet claim labelled as such, or an editorial estimate compiled from published specs and third-party testing.',
          'No price anchoring. "Was $199, now $89" marketing is ignored; we score against 90-day street price.',
          'No fake urgency. No countdown timers, no invented stock warnings, no "last chance" copy.',
          'No review forgery — we never claim a human opinion that does not exist. Editorial voice is the bench team\'s, attributed to CatalystLab Inc.',
        ].map((rule) => (
          <li key={rule} className="card px-4 py-3 flex items-start gap-3"><Eye size={15} className="mt-1 shrink-0 text-[var(--color-signal-deep)]" aria-hidden="true" />{rule}</li>
        ))}
      </ul>
    </section>

    {/* Corrections */}
    <section className="mt-8 card p-6" aria-label="Corrections and errata">
      <h2 className="h-3">Corrections</h2>
      <p className="mt-1.5 text-[0.9rem] leading-relaxed text-[var(--color-ink-soft)]">
        Found a number that drifted, or a firmware update that changed the story? Email{' '}
        <a href="mailto:tips@catalystlab.tech" className="underline underline-offset-2 font-semibold inline-flex items-center gap-1">tips@catalystlab.tech <Mail size={12} aria-hidden="true" /></a>.
        Material corrections are appended to the guide with a dated errata note — never silently edited.
      </p>
      <p className="mt-3 text-[0.9rem]">
        <Link to="/disclosure" className="inline-flex items-center gap-1.5 font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4">
          How CatalystLab makes money <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </p>
    </section>
  </div>
);
