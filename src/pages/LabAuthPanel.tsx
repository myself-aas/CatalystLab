import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LabIcon } from '../components/LabIcon';

export function LabAuthPanel() {
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');
  const firebaseEnabled = Boolean(import.meta.env.VITE_FIREBASE_API_KEY);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');

    // Literal env guard: builds without Firebase configuration must not
    // reference the auth chunk at all.
    if (!import.meta.env.VITE_FIREBASE_API_KEY) {
      setError('Sign-in is not configured for this deployment.');
      setBusy(false);
      return;
    }
    let firebaseModule: typeof import('../lib/firebase');
    try {
      firebaseModule = await import('../lib/firebase');
    } catch {
      setError('The sign-in service is unavailable right now. Please try again shortly.');
      setBusy(false);
      return;
    }
    try {
      if (mode === 'sign-up') {
        await firebaseModule.signUpWithEmail(email, password, name);
      } else {
        await firebaseModule.signInWithEmail(email, password);
      }
    } catch (error) {
      setError(firebaseModule.describeFirebaseAuthError(error, 'Email/Password'));
    } finally {
      setBusy(false);
    }
  }

  async function submitWithGoogle() {
    setGoogleBusy(true);
    setError('');
    let firebaseModule: typeof import('../lib/firebase');
    try {
      firebaseModule = await import('../lib/firebase');
    } catch {
      setError('Google sign-in is unavailable right now. Please try again shortly.');
      setGoogleBusy(false);
      return;
    }
    try {
      await firebaseModule.signInWithGoogle();
    } catch (googleError) {
      setError(firebaseModule.describeFirebaseAuthError(googleError));
    } finally {
      setGoogleBusy(false);
    }
  }

  return (
    <main className="lab-auth-shell">
      <section className="lab-auth-card" aria-labelledby="lab-auth-heading">
        <div className="lab-auth-mark" aria-hidden="true"><LabIcon name="terminal" /></div>
        <p className="kicker kicker--amber">clab / Workspace</p>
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
          <md-filled-button type="submit" disabled={busy || googleBusy}>
            {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
            <LabIcon name="arrow_forward" slot="icon" />
          </md-filled-button>
        </form>

        {firebaseEnabled && (
          <div className="lab-auth-alt">
            <span className="lab-auth-divider" aria-hidden="true"><span />or<span /></span>
            <md-outlined-button
              type="button"
              className="lab-auth-google"
              disabled={busy || googleBusy}
              onclick={() => void submitWithGoogle()}
            >
              {googleBusy ? 'Opening Google…' : 'Continue with Google'}
            </md-outlined-button>
          </div>
        )}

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
