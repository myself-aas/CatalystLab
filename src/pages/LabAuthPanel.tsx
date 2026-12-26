import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LabIcon } from '../components/LabIcon';
import { isSupabaseConfigured, prefersGoogleRedirect } from '../lib/supabaseConfig';
import { LAB_STARTER_TEMPLATES, type LabStarterTemplateId } from './labStarterTemplates';
import { clearGoogleRedirectDestination, labDestination, rememberGoogleRedirectDestination } from './labNavigation';
import { trapDialogFocus } from './dialogFocus';

export function LabAuthPanel({ initialMode = 'sign-in', openOnMount = false, standalone = false, returnTo = '/lab', closeTo = '/', initialError = '' }: { initialMode?: 'sign-in' | 'sign-up'; openOnMount?: boolean; standalone?: boolean; returnTo?: string; closeTo?: string; initialError?: string }) {
  const mode = initialMode;
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [brief, setBrief] = useState('');
  const [authOpen, setAuthOpen] = useState(openOnMount);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState('');
  const navigate = useNavigate();
  const supabaseEnabled = isSupabaseConfigured();
  const destination = labDestination(returnTo);

  useEffect(() => {
    if (openOnMount) setAuthOpen(true);
  }, [initialMode, openOnMount]);

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  const closeAuth = useCallback(() => {
    setAuthOpen(false);
    if (standalone) {
      navigate(closeTo, { replace: true });
      window.requestAnimationFrame(() => document.getElementById('main-content')?.focus());
    }
  }, [closeTo, navigate, standalone]);

  useEffect(() => {
    if (!authOpen || !dialogRef.current) return;
    return trapDialogFocus(dialogRef.current, closeButtonRef.current, closeAuth);
  }, [authOpen, closeAuth]);

  function beginBuild(briefOverride = brief.trim(), templateId: LabStarterTemplateId = 'designer-portfolio') {
    const trimmedBrief = briefOverride.trim();
    try {
      if (trimmedBrief) sessionStorage.setItem('clab.pendingBrief', trimmedBrief);
      else sessionStorage.removeItem('clab.pendingBrief');
      sessionStorage.setItem('clab.pendingTemplateId', templateId);
    } catch {
      // Authentication still works if browser storage is unavailable.
    }
    setError('');
    // An explicit brief/starter starts a new project; an empty CTA on a project deep link resumes it.
    navigate('/signup', !trimmedBrief && destination !== '/lab' ? { state: { returnTo: destination } } : undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');

    if (!supabaseEnabled) {
      setError('Sign-in is not configured for this deployment.');
      setBusy(false);
      return;
    }
    let supabase: typeof import('../lib/supabase');
    try {
      supabase = await import('../lib/supabase');
    } catch {
      setError('The sign-in service is unavailable right now. Please try again shortly.');
      setBusy(false);
      return;
    }
    try {
      if (mode === 'sign-up') {
        const result = await supabase.signUpWithEmail(email, password, name, destination);
        if (result === 'confirmation-required') {
          setNotice('Check your email to confirm your account, then sign in. If the link opens on another device, start sign-in there.');
          return;
        }
      } else {
        await supabase.signInWithEmail(email, password);
      }
      navigate(destination, { replace: true });
    } catch (error) {
      setError(supabase.describeSupabaseAuthError(error, 'Email/Password'));
    } finally {
      setBusy(false);
    }
  }

  async function submitWithGoogle() {
    setError('');
    setNotice('');
    if (!supabaseEnabled) {
      setError('Google sign-in is not configured on this deployment yet. Please contact the workspace administrator.');
      return;
    }
    setGoogleBusy(true);
    const mobile = prefersGoogleRedirect();
    // Open synchronously on desktop so browser popup blockers do not reject a later dynamic import.
    let popup: Window | null = null;
    if (!mobile) {
      try { popup = window.open('about:blank', '_blank'); } catch { /* Fall back to a same-tab redirect. */ }
    }
    let supabase: typeof import('../lib/supabase');
    try {
      supabase = await import('../lib/supabase');
    } catch {
      if (popup) popup.close();
      setError('Google sign-in is unavailable right now. Please try again shortly.');
      setGoogleBusy(false);
      return;
    }
    const startRedirect = async () => {
      rememberGoogleRedirectDestination(destination);
      try {
        await supabase.redirectToGoogle(destination);
      } catch (redirectError) {
        clearGoogleRedirectDestination();
        setError(supabase.describeSupabaseAuthError(redirectError));
      }
    };
    try {
      if (mobile || !popup) {
        await startRedirect();
        return;
      }
      await supabase.signInWithGoogle(destination, popup);
      clearGoogleRedirectDestination();
      navigate(destination, { replace: true });
    } catch (googleError) {
      if (supabase.shouldRedirectGoogleSignIn(googleError)) {
        await startRedirect();
      } else {
        setError(supabase.describeSupabaseAuthError(googleError));
      }
    } finally {
      setGoogleBusy(false);
    }
  }

  return (
    <div className={`lab-landing${standalone ? ' lab-auth-standalone' : ''}`}>
      <header className="lab-landing-header">
        <Link className="lab-brand" to="/">
          <span className="lab-brand-mark"><img src="/brand/clab-logo-concept-3-icon-mono.svg" alt="" width={20} height={20} /></span>
          <span><strong>clab</strong>{' '}<small>BUILD SPACE</small></span>
        </Link>
        <nav className="lab-landing-nav" aria-label="Main navigation">
          <a href="#workflow">How it works</a>
          <a href="#starting-points">Starting points</a>
          <Link to="/blog">Guides</Link>
        </nav>
        <div className="lab-auth-header-actions">
          <Link className="lab-landing-signin" to="/login" state={{ returnTo: destination }}>
            <span>Try now</span>
            <LabIcon name="arrow_forward" />
          </Link>
        </div>
      </header>

      <section className="lab-landing-hero" aria-labelledby="landing-title">
        <div className="lab-landing-copy">
          <p className="lab-landing-eyebrow"><span />A workspace for ideas in progress</p>
          <h1 id="landing-title">Make the first version<br /><em>feel like yours.</em></h1>
          <p className="lab-landing-lede">Describe what you want to make, then shape a real React project with code, a live preview, and visual edits in one place.</p>
        </div>

        <form className="lab-brief-composer" onSubmit={(event) => { event.preventDefault(); beginBuild(); }}>
          <label htmlFor="project-brief">What are you building?</label>
          <textarea
            id="project-brief"
            aria-describedby="project-brief-disclosure"
            value={brief}
            maxLength={1200}
            onChange={(event) => setBrief(event.target.value)}
            placeholder="A portfolio for a photographer who loves quiet colors…"
            rows={3}
          />
          <div className="lab-brief-footer">
            <span><LabIcon name="code" /> React workspace</span>
            <button className="lab-brief-submit" type="submit">Start a project <LabIcon name="arrow_forward" /></button>
          </div>
          <p className="lab-brief-disclosure" id="project-brief-disclosure">Your description is saved in the project README as a brief. It is not automatically generated into code.</p>
        </form>

        <div className="lab-landing-preview" aria-label="Preview of the code and live preview workspace">
          <div className="lab-preview-topbar">
            <div className="lab-preview-dots" aria-hidden="true"><i /><i /><i /></div>
            <span>untitled-project <b>·</b> React / Sandpack</span>
            <span className="lab-preview-saved"><i /> Saved</span>
          </div>
          <div className="lab-preview-body">
            <div className="lab-preview-code" aria-hidden="true">
              <div className="lab-preview-file"><LabIcon name="code" /> App.js</div>
              <p><span>01</span><i>import</i> React <i>from</i> <b>'react'</b></p>
              <p><span>02</span></p>
              <p><span>03</span><i>export default function</i> App() {'{'}</p>
              <p><span>04</span> &nbsp;<i>return</i> (</p>
              <p><span>05</span> &nbsp;&nbsp;&lt;<b>main</b>&gt;</p>
              <p><span>06</span> &nbsp;&nbsp;&nbsp;&lt;<b>h1</b>&gt;Your next idea&lt;/<b>h1</b>&gt;</p>
              <p><span>07</span> &nbsp;&nbsp;&lt;/<b>main</b>&gt;</p>
              <p><span>08</span> );</p>
            </div>
            <div className="lab-preview-canvas" aria-hidden="true">
              <div className="lab-canvas-nav"><b>FIELDNOTES</b><span>STUDIO · 2026</span></div>
              <div className="lab-canvas-content"><span>INDEPENDENT CREATIVE</span><strong>Ideas take<br />shape here.</strong><i>↗</i></div>
              <div className="lab-canvas-bottom"><span>DESIGN / CODE / PLAY</span><span>01 — 03</span></div>
              <span className="lab-canvas-selection" />
            </div>
          </div>
          <div className="lab-preview-caption"><span><LabIcon name="ads_click" /> Select an element to edit</span><span>Live preview · Autosave</span></div>
        </div>
      </section>

      <section className="lab-landing-workflow" id="workflow" aria-labelledby="workflow-title" tabIndex={-1}>
        <div className="lab-section-heading">
          <p className="lab-landing-eyebrow">A clear path from idea to interface</p>
          <h2 id="workflow-title">Keep the making part simple.</h2>
        </div>
        <div className="lab-workflow-grid">
          <article><span>01</span><LabIcon name="tune" /><h3>Bring a brief</h3><p>Start with a thought, a sketch in words, or a project you want to explore.</p></article>
          <article><span>02</span><LabIcon name="code" /><h3>Build in the open</h3><p>Edit a working React starter and see each change in an isolated live preview.</p></article>
          <article><span>03</span><LabIcon name="tune" /><h3>Refine as you go</h3><p>Select marked elements, adjust their styles, and keep your revisions saved.</p></article>
        </div>
      </section>

      <section className="lab-landing-starting" id="starting-points" aria-labelledby="starting-title" tabIndex={-1}>
        <div className="lab-section-heading">
          <p className="lab-landing-eyebrow">A few places to begin</p>
          <h2 id="starting-title">Start with a direction.</h2>
        </div>
        <div className="lab-example-grid">
          {LAB_STARTER_TEMPLATES.map((template, index) => (
            <button className="lab-example-card" key={template.id} type="button" onClick={() => beginBuild(template.brief, template.id)}>
              <span className={`lab-example-art lab-example-art--${index + 1}`} aria-hidden="true">
                <span className="starter-preview-window">
                  <span className="starter-preview-top"><i /><i /><i /><b>{template.id === 'designer-portfolio' ? 'FIELDNOTES.STUDIO' : template.id === 'team-dashboard' ? 'MONDAY / OVERVIEW' : 'COMMON GROUND'}</b></span>
                  {template.id === 'designer-portfolio' && <span className="starter-portfolio"><b>DESIGNER & ART DIRECTOR</b><strong>Ideas take<br />shape here.</strong><i><i /><i /><i /></i><small>SELECTED WORK — 2025</small></span>}
                  {template.id === 'team-dashboard' && <span className="starter-dashboard"><b>Good morning, team <i>THIS WEEK⌄</i></b><i><i><b>ACTIVE USERS</b><strong>2,840</strong><em /></i><i><b>PROJECTS</b><strong>18</strong><em /></i><i><b>GROWTH</b><strong>+12.8%</strong><em /></i></i><small>WEEKLY ACTIVITY <i /><i /><i /><i /><i /><i /><i /></small></span>}
                  {template.id === 'coffee-launch' && <span className="starter-coffee"><b>GOOD COFFEE, GROWN WITH CARE</b><strong>Make room for<br /><em>better</em> mornings.</strong><i><i>COMMON<br />GROUND</i></i><small>MEET THE FIRST ROAST ↗</small></span>}
                </span>
              </span>
              <span className="lab-example-copy"><span>READY-TO-USE TEMPLATE 0{index + 1}</span>{' '}<strong>{template.title}</strong>{' '}<span className="lab-example-description">{template.description}</span>{' '}<span className="lab-example-action">Use this starter <LabIcon name="arrow_forward" /></span></span>
            </button>
          ))}
        </div>
      </section>

      <section className="lab-landing-guides" aria-labelledby="landing-guides-title">
        <div><p className="lab-landing-eyebrow">A little help when you need it</p><h2 id="landing-guides-title">Learn the workbench as you go.</h2><p>Read practical guides for choosing a starter, understanding visual edits and recovering unsaved work. They explain what the current workspace can do and where its limits are.</p></div>
        <div><Link to="/blog/first-react-project">Build your first React project <LabIcon name="arrow_forward" /></Link><Link to="/blog/visual-inspector">Edit styles without losing your CSS <LabIcon name="arrow_forward" /></Link><Link to="/blog">Browse all guides <LabIcon name="arrow_forward" /></Link></div>
      </section>

      <footer className="lab-landing-footer">
        <Link className="lab-brand" to="/">
          <span className="lab-brand-mark"><img src="/brand/clab-logo-concept-3-icon-mono.svg" alt="" width={20} height={20} /></span>
          <span><strong>clab</strong>{' '}<small>BUILD SPACE</small></span>
        </Link>
        <p>Private projects · Revisioned autosave · Sandboxed live preview</p>
        <div><Link to="/blog">Guides</Link><Link to="/about">About</Link><Link to="/contact">Contact</Link><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/chat">Conversation demo</Link></div>
      </footer>

      {authOpen && (
        <div className="lab-auth-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAuth(); }}>
          <section ref={dialogRef} className="lab-auth-card lab-auth-dialog" role="dialog" aria-modal="true" aria-labelledby="lab-auth-heading" tabIndex={-1}>
            <button ref={closeButtonRef} className="lab-auth-close" type="button" aria-label={mode === 'sign-up' ? 'Close sign up' : 'Close sign in'} onClick={closeAuth}><LabIcon name="close" /></button>
            <div className="lab-auth-mark" aria-hidden="true"><LabIcon name="terminal" /></div>
            <p className="kicker kicker--amber">clab / Workspace</p>
            <h2 id="lab-auth-heading" className="type-heading-2">{mode === 'sign-in' ? 'Welcome back.' : 'Let’s make a first version.'}</h2>
            <p className="lab-auth-copy">{mode === 'sign-in' ? 'Sign in to pick up where you left off.' : 'Create an account to open your private React workspace.'}</p>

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
              {!supabaseEnabled && (
                <p className="lab-auth-error" role="status">
                  Account sign-in is not enabled on this deployment yet. Please contact the workspace administrator.
                </p>
              )}
              {error && <p className="lab-auth-error" role="alert">{error}</p>}
              {notice && <p className="lab-auth-provider-note" role="status">{notice}</p>}
              <md-filled-button type="submit" disabled={busy || googleBusy}>
                {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
                <LabIcon name="arrow_forward" slot="icon" />
              </md-filled-button>
            </form>

            <div className="lab-auth-alt">
              <span className="lab-auth-divider" aria-hidden="true"><span />or<span /></span>
              <button
                type="button"
                className="lab-auth-google"
                disabled={busy || googleBusy}
                onClick={() => void submitWithGoogle()}
              >
                {googleBusy ? 'Opening Google…' : 'Continue with Google'}
              </button>
              {!supabaseEnabled && (
                <p className="lab-auth-provider-note" role="status">
                  Google sign-in needs Supabase project configuration and an enabled Google provider.
                </p>
              )}
            </div>

            <p className="lab-auth-switch">
              {mode === 'sign-in' ? 'New to the Lab?' : 'Already have an account?'}{' '}
              <Link to={mode === 'sign-in' ? '/signup' : '/login'} state={{ returnTo: destination }}>
                {mode === 'sign-in' ? 'Create an account' : 'Sign in'}
              </Link>
            </p>
            <p className="lab-auth-privacy">Source storage is private to your account. Preview code is processed by CodeSandbox Sandpack; don&apos;t include secrets.</p>
            <p className="lab-auth-legal"><Link to="/">Back to workspace</Link><span aria-hidden="true">·</span><Link to="/privacy">Privacy</Link><span aria-hidden="true">·</span><Link to="/terms">Terms</Link></p>
          </section>
        </div>
      )}
    </div>
  );
}
