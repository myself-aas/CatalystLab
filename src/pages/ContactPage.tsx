import React, { useState } from 'react';
import { Mail, Send, AlertCircle, CheckCircle2, PackageSearch, Wrench, Scale } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { SUPPORT_MAILBOX, TIPS_MAILBOX, LEGAL_MAILBOX } from '../config/site';

const TOPICS = [
  { id: 'support', label: 'Something\u2019s broken with the site', Icon: Wrench },
  { id: 'product', label: 'Suggest a product to test', Icon: PackageSearch },
  { id: 'correction', label: 'Correct something we published', Icon: Scale },
  { id: 'other', label: 'Something else', Icon: Mail },
] as const;

export const ContactPage: React.FC = () => {
  const [topic, setTopic] = useState<string>('product');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState(''); // honeypot
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === 'sending') return;
    setStatus('sending');
    setError('');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, email, message, website }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setStatus('error');
        setError(data.error ?? 'Failed to send — please email us directly.');
        return;
      }
      setStatus('sent');
    } catch {
      setStatus('error');
      setError('Network error — please email us directly.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
      <SEOHead
        title="Contact CatalystLab — Support, Tips and Corrections"
        description="Reach the bench: support for site issues, tips for product testing, corrections for published numbers, and the legal mailbox for privacy requests."
        canonicalPath="/contact"
      />
      <Crumbs trail={[['Contact', '/contact']]} />

      <header className="mt-5">
        <p className="kicker kicker--amber">Contact</p>
        <h1 className="h-1 mt-2">Talk to the bench</h1>
        <p className="lede mt-4">We read everything. We answer most things. We test what you send us — fairly and in public.</p>
      </header>

      <div className="mt-8 grid gap-8 md:grid-cols-5">
        {/* Mailboxes */}
        <div className="md:col-span-2 space-y-3">
          {[
            { label: 'Support', address: SUPPORT_MAILBOX, note: 'Site bugs, broken pages, account-ish things' },
            { label: 'Tips & product submissions', address: TIPS_MAILBOX, note: '"You should test X" — yes, please' },
            { label: 'Legal & privacy', address: LEGAL_MAILBOX, note: 'Data requests, legal notices, corrections of fact' },
          ].map(({ label, address, note }) => (
            <div key={label} className="card p-4">
              <h2 className="small font-mono-data uppercase tracking-widest text-[var(--color-ink-mute)]">{label}</h2>
              <a href={`mailto:${address}`} className="mt-1 block font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4 break-all">{address}</a>
              <p className="small mute mt-1">{note}</p>
            </div>
          ))}
          <p className="small mute px-1">Typical turnaround: 1–3 business days. For test results corrections, bring evidence and we will re-run the bench.</p>
        </div>

        {/* Form */}
        <form onSubmit={onSubmit} className="md:col-span-3 card p-6" aria-label="Contact form">
          {status === 'sent' ? (
            <div className="flex flex-col items-center text-center gap-3 py-6" role="status">
              <CheckCircle2 size={40} className="text-[var(--color-pass)]" aria-hidden="true" />
              <h2 className="h-3">Message received.</h2>
              <p className="small text-[var(--color-ink-soft)] max-w-sm">Thanks — we will get back to you within a few business days. If it is time-sensitive, email {SUPPORT_MAILBOX} directly.</p>
            </div>
          ) : (
            <>
              <label className="hidden" aria-hidden="true">Website
                <input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </label>

              <fieldset>
                <legend className="small font-mono-data uppercase tracking-widest text-[var(--color-ink-mute)]">What is this about?</legend>
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {TOPICS.map(({ id, label, Icon }) => (
                    <label
                      key={id}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-[0.85rem] font-semibold cursor-pointer transition-colors ${
                        topic === id ? 'border-[var(--color-ink)] bg-[var(--color-paper-deep)]' : 'border-[var(--color-line)] hover:border-[var(--color-line-strong)]'
                      }`}
                    >
                      <input type="radio" name="topic" value={id} checked={topic === id} onChange={() => setTopic(id)} className="sr-only" />
                      <Icon size={15} aria-hidden="true" className="shrink-0 text-[var(--color-signal-deep)]" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>

              <label htmlFor="contact-email" className="block small font-mono-data uppercase tracking-widest text-[var(--color-ink-mute)] mt-4">Your email</label>
              <input
                id="contact-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full h-11 rounded-xl border border-[var(--color-line-strong)] px-4 focus:outline-none focus:ring-2 focus:ring-[var(--color-signal)]"
              />

              <label htmlFor="contact-message" className="block small font-mono-data uppercase tracking-widest text-[var(--color-ink-mute)] mt-4">Message</label>
              <textarea
                id="contact-message"
                required
                minLength={12}
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Be specific: product name, firmware, what you expected, what happened."
                className="mt-1.5 w-full rounded-xl border border-[var(--color-line-strong)] p-4 focus:outline-none focus:ring-2 focus:ring-[var(--color-signal)]"
              />

              {status === 'error' && (
                <p className="small mt-2 flex items-center gap-1.5 text-[var(--color-fail)]" role="alert"><AlertCircle size={14} aria-hidden="true" /> {error}</p>
              )}

              <button type="submit" className="btn btn--ink mt-4" disabled={status === 'sending'}>
                {status === 'sending' ? 'Sending…' : 'Send to the bench'} <Send size={15} aria-hidden="true" />
              </button>
            </>
          )}
        </form>
      </div>
    </div>
  );
};
