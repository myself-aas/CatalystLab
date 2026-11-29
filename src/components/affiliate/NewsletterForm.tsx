import React, { useState } from 'react';
import { MailCheck, Send, AlertCircle } from 'lucide-react';

type Status = 'idle' | 'submitting' | 'success' | 'error';

/**
 * "The Lab Bench" — the monthly letter. One scored pick per send, no spam,
 * no fake urgency. Amazon links never appear inside the letter itself.
 */
export const NewsletterForm: React.FC = () => {
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState(''); // honeypot
  const [status, setStatus] = useState<Status>('idle');
  const [message, setMessage] = useState('');

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === 'submitting') return;
    setStatus('submitting');
    setMessage('');
    try {
      const res = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, website, source: 'site' }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        setStatus('error');
        setMessage(data.error ?? 'Something went wrong on our side — please try again.');
        return;
      }
      setStatus('success');
      setMessage(data.message ?? 'You are on the bench list. Watch your inbox.');
      setEmail('');
    } catch {
      setStatus('error');
      setMessage('Network error — check your connection and try again.');
    }
  };

  if (status === 'success') {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-[color-mix(in_srgb,var(--color-pass)_35%,transparent)] bg-[var(--color-pass-soft)] p-4" role="status">
        <MailCheck size={20} className="mt-0.5 shrink-0 text-[var(--color-pass)]" aria-hidden="true" />
        <div>
          <p className="font-bold text-[var(--color-pass)]">Welcome to The Lab Bench.</p>
          <p className="small text-[var(--color-ink-soft)] mt-1">{message}</p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="w-full" noValidate={false}>
      {/* Honeypot: hidden from humans, irresistible to bots */}
      <label className="hidden" aria-hidden="true">
        Website
        <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </label>
      <div className="flex flex-col sm:flex-row gap-2">
        <label className="sr-only" htmlFor="lab-bench-email">Email address</label>
        <input
          id="lab-bench-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="flex-1 h-11 rounded-full border border-[var(--color-line-strong)] bg-white px-4 text-[0.95rem] placeholder:text-[var(--color-ink-mute)] focus:outline-none focus:ring-2 focus:ring-[var(--color-signal)]"
          aria-label="Email address for The Lab Bench newsletter"
        />
        <button type="submit" className="btn btn--ink" disabled={status === 'submitting'}>
          {status === 'submitting' ? 'Joining…' : 'Join the bench'}
          <Send size={15} aria-hidden="true" />
        </button>
      </div>
      {status === 'error' && (
        <p className="small mt-2 flex items-center gap-1.5 text-[var(--color-fail)]" role="alert">
          <AlertCircle size={14} aria-hidden="true" /> {message}
        </p>
      )}
      <p className="small mute mt-2">One email a month. Unsubscribe in one click. We never sell addresses, and no affiliate links ever appear inside the letter.</p>
    </form>
  );
};
