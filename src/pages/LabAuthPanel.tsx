import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { authClient } from '../lib/authClient';
import { LabIcon } from '../components/LabIcon';

export function LabAuthPanel() {
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');

    try {
      const result = mode === 'sign-up'
        ? await authClient.signUp.email({ email, password, name: name.trim() })
        : await authClient.signIn.email({ email, password });

      if (result.error) {
        setError('We could not verify those details. Check them and try again.');
      }
    } catch {
      setError('The sign-in service is unavailable right now. Please try again shortly.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="lab-auth-shell">
      <section className="lab-auth-card" aria-labelledby="lab-auth-heading">
        <div className="lab-auth-mark" aria-hidden="true"><LabIcon name="terminal" /></div>
        <p className="kicker kicker--amber">CatalystLab / Workspace</p>
        <h1 id="lab-auth-heading" className="h-2">{mode === 'sign-in' ? 'Your ideas, in progress.' : 'Start building in the Lab.'}</h1>
        <p className="lab-auth-copy">Sign in to create, edit, and keep your projects across sessions.</p>

        <form className="lab-auth-form" onSubmit={submit}>
          {mode === 'sign-up' && (
            <md-outlined-text-field
              label="Your name"
              name="name"
              autocomplete="name"
              value={name}
              required
              oninput={(event) => setName((event.target as HTMLElement & { value: string }).value)}
            />
          )}
          <md-outlined-text-field
            label="Email address"
            name="email"
            type="email"
            autocomplete="email"
            value={email}
            required
            oninput={(event) => setEmail((event.target as HTMLElement & { value: string }).value)}
          />
          <md-outlined-text-field
            label="Password"
            name="password"
            type="password"
            autocomplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
            value={password}
            minlength="8"
            required
            oninput={(event) => setPassword((event.target as HTMLElement & { value: string }).value)}
          />
          {error && <p className="lab-auth-error" role="alert">{error}</p>}
          <md-filled-button type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
            <LabIcon name="arrow_forward" slot="icon" />
          </md-filled-button>
        </form>

        <p className="lab-auth-switch">
          {mode === 'sign-in' ? 'New to the Lab?' : 'Already have an account?'}{' '}
          <button type="button" onClick={() => { setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in'); setError(''); }}>
            {mode === 'sign-in' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
        <p className="lab-auth-privacy">Source storage is private to your account. Preview code is processed by CodeSandbox Sandpack; don&apos;t include secrets.</p>
        <p className="lab-auth-legal"><Link to="/privacy">Privacy</Link><span aria-hidden="true">·</span><Link to="/terms">Terms</Link></p>
      </section>
    </main>
  );
}
