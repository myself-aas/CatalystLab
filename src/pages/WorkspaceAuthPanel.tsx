import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AppIcon } from '../components/AppIcon';
import { MobileMenuButton, useMobileMenu } from '../components/MobileMenu';
import { isSupabaseConfigured, prefersGoogleRedirect } from '../lib/supabaseConfig';
import { PASSWORD_HINT, authErrorCode, emailDomainSuggestion, emailFieldError, passwordFieldError, trackAuthEvent, type AuthField, type AuthFieldError, type AuthFieldErrors, type AuthMethod, type AuthMode } from '../lib/authForm';
import { WORKSPACE_STARTER_TEMPLATES, type WorkspaceStarterTemplateId } from './workspaceStarterTemplates';
import { clearOAuthRedirectDestination, workspaceDestination, rememberOAuthRedirectDestination, type OAuthProvider } from './workspaceNavigation';
import { trapDialogFocus } from './dialogFocus';
import { PasswordChecklist, SignUpFlow } from '../components/ui/sign-up-flow';
import { BrandLockup } from '../components/PublicChrome';
import { BeamWordmarkFooter } from '../components/ui/beam-wordmark-footer';
import { PromptInputBox } from '../components/ui/ai-prompt-box';
import { PROJECT_REPOSITORY, SUPPORT_MAILBOX } from '../config/site';
import { StudioDemo } from './StudioDemo';

type AuthView = 'auth' | 'confirmation' | 'reset-request' | 'reset-sent' | 'reset-update';
type AuthTextField = HTMLElement & { value: string; select?: () => void };
const UNAVAILABLE = 'Account services are temporarily unavailable. Please try again shortly.';

export function WorkspaceAuthPanel({ initialMode = 'sign-in', openOnMount = false, standalone = false, returnTo = '/workspace', closeTo = '/', initialError = '', recoveryReady = false }: { initialMode?: AuthMode; openOnMount?: boolean; standalone?: boolean; returnTo?: string; closeTo?: string; initialError?: string; recoveryReady?: boolean }) {
  const mode = initialMode;
  const location = useLocation();
  const [email, setEmail] = useState(() => typeof location.state?.authEmail === 'string' ? location.state.authEmail.slice(0, 254) : '');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [brief, setBrief] = useState('');
  const [authOpen, setAuthOpen] = useState(openOnMount);
  const [view, setView] = useState<AuthView>(recoveryReady ? 'reset-update' : 'auth');
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const emailRef = useRef<AuthTextField>(null);
  const passwordRef = useRef<AuthTextField>(null);
  const startedAt = useRef<number | null>(null);
  const viewed = useRef(false);
  const previousMode = useRef(mode);
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState(initialError);
  const [errorKind, setErrorKind] = useState('');
  const [notice, setNotice] = useState('');
  const menu = useMobileMenu();
  const navigate = useNavigate();
  const supabaseEnabled = isSupabaseConfigured();
  const destination = workspaceDestination(returnTo);
  const modeState = () => ({ returnTo: destination, ...(email.trim() ? { authEmail: email.trim() } : {}) });
  const passwordMinimum = mode === 'sign-up' || view === 'reset-update';

  useEffect(() => {
    if (openOnMount) setAuthOpen(true);
  }, [initialMode, openOnMount]);

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  useEffect(() => {
    if (previousMode.current === mode) return;
    previousMode.current = mode;
    setPassword('');
    setPasswordVisible(false);
    setFieldErrors({});
    setSuggestion(null);
    setError('');
    setErrorKind('');
    setNotice('');
    setConfirmationEmail('');
    setResendCooldown(0);
    setOauthBusy(null);
    if (!recoveryReady) setView('auth');
    startedAt.current = null;
    viewed.current = false;
  }, [mode, recoveryReady]);

  useEffect(() => {
    if (recoveryReady) {
      setView('reset-update');
      setError('');
      setErrorKind('');
      setNotice('');
      setFieldErrors({});
    }
  }, [recoveryReady]);

  useEffect(() => {
    if (authOpen && !viewed.current) {
      viewed.current = true;
      trackAuthEvent({ event: 'auth_view', mode });
    }
  }, [authOpen, mode]);

  useEffect(() => {
    if (view === 'confirmation' || view === 'reset-sent') headingRef.current?.focus();
    if (view === 'reset-update') passwordRef.current?.focus();
  }, [view]);

  useEffect(() => {
    if (!resendCooldown) return;
    const timer = window.setTimeout(() => setResendCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  function focusField(field: AuthField, select = false) {
    const target = field === 'email' ? emailRef.current : passwordRef.current;
    target?.focus();
    if (select) target?.select?.();
  }

  function fieldError(field: AuthField, value: string): AuthFieldError | undefined {
    return field === 'email' ? emailFieldError(value) : passwordFieldError(value, passwordMinimum);
  }

  function reportField(field: AuthField, issue: AuthFieldError | undefined) {
    if (issue) trackAuthEvent({ event: 'auth_field_error', mode, method: 'email', field, code: issue.code });
    setFieldErrors((current) => ({ ...current, [field]: issue }));
  }

  function validateField(field: AuthField, value: string) {
    const issue = fieldError(field, value);
    reportField(field, issue);
    if (field === 'email' && !issue) setSuggestion(emailDomainSuggestion(value));
  }

  function changeField(field: AuthField, value: string) {
    if (field === 'email') {
      setEmail(value);
      setSuggestion(null);
    } else setPassword(value);
    if (value && startedAt.current === null) {
      startedAt.current = performance.now();
      trackAuthEvent({ event: 'auth_form_start', mode, method: 'email', field });
    }
    if (fieldErrors[field]) {
      const issue = fieldError(field, value);
      setFieldErrors((current) => ({ ...current, [field]: issue }));
    }
    if (error) { setError(''); setErrorKind(''); }
  }

  function applyEmailSuggestion() {
    if (!suggestion) return;
    setEmail(suggestion);
    if (emailRef.current) emailRef.current.value = suggestion;
    setSuggestion(null);
    setFieldErrors((current) => ({ ...current, email: undefined }));
    focusField('email');
  }

  /** Gate for the sign-up-flow contact step: validates the controlled email and stays put on error. */
  function continueFromContact(): boolean {
    const issue = emailFieldError(email);
    reportField('email', issue);
    if (issue) {
      focusField('email');
      return false;
    }
    setSuggestion(emailDomainSuggestion(email));
    return true;
  }

  function fieldFocus(field: AuthField) {
    trackAuthEvent({ event: 'auth_field_focus', mode, method: 'email', field });
  }

  function fieldBlur(field: AuthField, value: string) {
    trackAuthEvent({ event: 'auth_field_blur', mode, method: 'email', field });
    if (value.trim() || fieldErrors[field]) validateField(field, value);
  }

  function elapsed() { return startedAt.current === null ? undefined : Math.max(0, Math.round(performance.now() - startedAt.current)); }

  function serviceError(error: unknown, method: AuthMethod, message: string) {
    const code = authErrorCode(error);
    trackAuthEvent({ event: 'auth_error', mode, method, ...(code ? { code } : {}) });
    setErrorKind(code);
    setError(message);
    if (['validation_failed_email', 'email_address_invalid', 'user_already_exists', 'email_exists'].includes(code)) {
      reportField('email', { code, message });
      focusField('email');
    } else if (code === 'weak_password') {
      reportField('password', { code, message });
      focusField('password');
    } else if (code === 'invalid_credentials') focusField('password');
  }

  function openRecovery() {
    setView('reset-request');
    setError('');
    setErrorKind('');
    setNotice('');
    setFieldErrors({});
    setSuggestion(null);
    trackAuthEvent({ event: 'auth_recovery_opened', mode, method: 'email' });
    window.requestAnimationFrame(() => focusField('email'));
  }

  async function backToSignIn() {
    if (mode === 'sign-up' && view === 'confirmation') {
      navigate('/login', { state: modeState() });
      return;
    }
    if (recoveryReady) {
      try { const supabase = await import('../lib/supabase'); await supabase.signOutSupabase(); } catch { /* The local form can still close. */ }
      setView('auth');
      setPassword('');
      navigate('/login', { replace: true, state: { returnTo: destination } });
      return;
    }
    setView('auth');
    setError('');
    setErrorKind('');
    setNotice('');
    setFieldErrors({});
    setSuggestion(null);
    setPasswordVisible(false);
    window.requestAnimationFrame(() => focusField('email'));
  }

  function changeEmail() {
    setView(view === 'reset-sent' ? 'reset-request' : 'auth');
    setError('');
    setErrorKind('');
    setNotice('');
    setFieldErrors({});
    setSuggestion(null);
    window.requestAnimationFrame(() => focusField('email', true));
  }

  const closeAuth = useCallback(() => {
    setAuthOpen(false);
    const finish = () => {
      if (standalone) {
        navigate(closeTo, { replace: true });
        window.requestAnimationFrame(() => document.getElementById('main-content')?.focus());
      }
    };
    if (recoveryReady) void import('../lib/supabase').then(({ signOutSupabase }) => signOutSupabase()).catch(() => {}).finally(finish);
    else finish();
  }, [closeTo, navigate, recoveryReady, standalone]);

  useEffect(() => {
    if (!authOpen || !dialogRef.current) return;
    return trapDialogFocus(dialogRef.current, closeButtonRef.current, closeAuth);
  }, [authOpen, closeAuth]);

  function beginBuild(briefOverride = brief.trim(), templateId: WorkspaceStarterTemplateId = 'designer-portfolio') {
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
    navigate('/signup', !trimmedBrief && destination !== '/workspace' ? { state: { returnTo: destination } } : undefined);
  }

  async function submitEmailPassword(emailValue: string, passwordValue: string) {
    setError('');
    setErrorKind('');
    setNotice('');
    const emailIssue = emailFieldError(emailValue);
    const passwordIssue = passwordFieldError(passwordValue, passwordMinimum);
    reportField('email', emailIssue);
    reportField('password', passwordIssue);
    if (emailIssue || passwordIssue) {
      focusField(emailIssue ? 'email' : 'password');
      return;
    }
    if (!supabaseEnabled) { setError(UNAVAILABLE); return; }
    setBusy(true);
    trackAuthEvent({ event: 'auth_submit', mode, method: 'email', duration_ms: elapsed() });
    let supabase: typeof import('../lib/supabase');
    try {
      supabase = await import('../lib/supabase');
    } catch {
      serviceError(null, 'email', 'The sign-in service is unavailable right now. Please try again shortly.');
      setBusy(false);
      return;
    }
    try {
      if (mode === 'sign-up') {
        const result = await supabase.signUpWithEmail(emailValue.trim(), passwordValue, '', destination);
        if (result === 'confirmation-required') {
          setConfirmationEmail(emailValue.trim());
          setView('confirmation');
          setResendCooldown(60);
          trackAuthEvent({ event: 'auth_confirmation_required', mode, method: 'email', duration_ms: elapsed() });
          return;
        }
      } else {
        await supabase.signInWithEmail(emailValue.trim(), passwordValue);
      }
      trackAuthEvent({ event: 'auth_complete', mode, method: 'email', duration_ms: elapsed() });
      navigate(destination, { replace: true });
    } catch (error) {
      if (authErrorCode(error) === 'email_not_confirmed' && view === 'auth') {
        setConfirmationEmail(emailValue.trim());
        setView('confirmation');
        setResendCooldown(0);
        trackAuthEvent({ event: 'auth_confirmation_required', mode, method: 'email', duration_ms: elapsed() });
      } else serviceError(error, 'email', supabase.describeSupabaseAuthError(error, 'Email/Password'));
    } finally {
      setBusy(false);
    }
  }

  /** Recovery forms only; the auth view submits through the sign-up-flow password step above. */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setErrorKind('');
    setNotice('');
    if (view === 'reset-update') {
      const issue = passwordFieldError(password, true);
      reportField('password', issue);
      if (issue) { focusField('password'); return; }
    } else {
      const emailIssue = emailFieldError(email);
      reportField('email', emailIssue);
      if (emailIssue) { focusField('email'); return; }
    }
    if (!supabaseEnabled) { setError(UNAVAILABLE); return; }
    setBusy(true);
    trackAuthEvent({ event: 'auth_submit', mode, method: 'email', duration_ms: elapsed() });
    let supabase: typeof import('../lib/supabase');
    try {
      supabase = await import('../lib/supabase');
    } catch {
      serviceError(null, 'email', 'The sign-in service is unavailable right now. Please try again shortly.');
      setBusy(false);
      return;
    }
    try {
      if (view === 'reset-request') {
        await supabase.requestPasswordReset(email, destination);
        setView('reset-sent');
        setResendCooldown(60);
        trackAuthEvent({ event: 'auth_recovery_requested', mode, method: 'email', duration_ms: elapsed() });
        return;
      }
      await supabase.updatePassword(password);
      trackAuthEvent({ event: 'auth_password_updated', mode, method: 'email', duration_ms: elapsed() });
      navigate(destination, { replace: true });
    } catch (error) {
      serviceError(error, 'email', supabase.describeSupabaseAuthError(error, view === 'reset-request' ? 'Password reset' : 'Password update'));
    } finally {
      setBusy(false);
    }
  }

  /** Passwordless email path: sends the 6-digit code + magic link, then the flow's code step verifies it. */
  async function sendEmailCode(emailValue: string) {
    if (!supabaseEnabled) throw new Error(UNAVAILABLE);
    let supabase: typeof import('../lib/supabase');
    try {
      supabase = await import('../lib/supabase');
    } catch {
      trackAuthEvent({ event: 'auth_error', mode, method: 'email', code: 'service_unavailable' });
      throw new Error('The sign-in service is unavailable right now. Please try again shortly.');
    }
    try {
      await supabase.sendEmailOtp(emailValue, destination);
      trackAuthEvent({ event: 'auth_email_code_sent', mode, method: 'email' });
    } catch (error) {
      const code = authErrorCode(error);
      trackAuthEvent({ event: 'auth_error', mode, method: 'email', ...(code ? { code } : {}) });
      throw new Error(supabase.describeSupabaseAuthError(error, 'Email/Password'));
    }
  }

  async function verifyEmailCode(emailValue: string, codeValue: string) {
    if (!supabaseEnabled) throw new Error(UNAVAILABLE);
    let supabase: typeof import('../lib/supabase');
    try {
      supabase = await import('../lib/supabase');
    } catch {
      trackAuthEvent({ event: 'auth_error', mode, method: 'email', code: 'service_unavailable' });
      throw new Error('The sign-in service is unavailable right now. Please try again shortly.');
    }
    try {
      await supabase.verifyEmailOtp(emailValue, codeValue);
      trackAuthEvent({ event: 'auth_email_code_complete', mode, method: 'email', duration_ms: elapsed() });
      trackAuthEvent({ event: 'auth_complete', mode, method: 'email', duration_ms: elapsed() });
      navigate(destination, { replace: true });
    } catch (error) {
      const code = authErrorCode(error);
      trackAuthEvent({ event: 'auth_error', mode, method: 'email', ...(code ? { code } : {}) });
      throw new Error(supabase.describeSupabaseAuthError(error, 'Email/Password'));
    }
  }

  async function resendEmail() {
    if (resendCooldown || busy) return;
    setBusy(true);
    setError('');
    setErrorKind('');
    setNotice('');
    let supabase: typeof import('../lib/supabase');
    try {
      supabase = await import('../lib/supabase');
    } catch {
      serviceError(null, 'email', 'The sign-in service is unavailable right now. Please try again shortly.');
      setBusy(false);
      return;
    }
    try {
      if (view === 'reset-sent') {
        await supabase.requestPasswordReset(email, destination);
        setNotice('If an account exists for this address, a new reset link has been sent.');
        trackAuthEvent({ event: 'auth_recovery_requested', mode, method: 'email' });
      } else {
        await supabase.resendSignupConfirmation(confirmationEmail, destination);
        setNotice('A new confirmation email has been sent. Check your inbox and spam folder.');
        trackAuthEvent({ event: 'auth_confirmation_resent', mode, method: 'email' });
      }
      setResendCooldown(60);
    } catch (error) {
      serviceError(error, 'email', supabase.describeSupabaseAuthError(error, view === 'reset-sent' ? 'Password reset' : 'Email confirmation'));
    } finally {
      setBusy(false);
    }
  }

  async function submitWithOAuth(provider: OAuthProvider) {
    const label = provider === 'github' ? 'GitHub' : 'Google';
    const startEvent = provider === 'github' ? 'auth_github_start' : 'auth_google_start';
    const completeEvent = provider === 'github' ? 'auth_github_complete' : 'auth_google_complete';
    setError('');
    setErrorKind('');
    setNotice('');
    if (!supabaseEnabled) { setError(UNAVAILABLE); return; }
    setOauthBusy(provider);
    trackAuthEvent({ event: startEvent, mode, method: provider });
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
      serviceError(null, provider, `${label} sign-in is unavailable right now. Please try again shortly.`);
      setOauthBusy(null);
      return;
    }
    const startRedirect = async () => {
      rememberOAuthRedirectDestination(destination, mode, provider);
      try {
        await supabase.redirectToOAuthProvider(provider, destination);
      } catch (redirectError) {
        clearOAuthRedirectDestination();
        serviceError(redirectError, provider, supabase.describeSupabaseAuthError(redirectError, label));
      }
    };
    try {
      if (mobile || !popup) {
        await startRedirect();
        return;
      }
      await supabase.signInWithOAuthProvider(provider, destination, popup);
      clearOAuthRedirectDestination();
      trackAuthEvent({ event: completeEvent, mode, method: provider });
      navigate(destination, { replace: true });
    } catch (oauthError) {
      if (supabase.shouldRedirectOAuthSignIn(oauthError)) {
        await startRedirect();
      } else {
        serviceError(oauthError, provider, supabase.describeSupabaseAuthError(oauthError, label));
      }
    } finally {
      setOauthBusy(null);
    }
  }

  // The auth card. The auth view is the one-card sign-up flow; recovery and check-email
  // views keep their focused forms below it. Standalone pages center the card on the
  // paper canvas; the landing page shows the same card in a modal overlay.
  const authAlert = error ? (
    <p className="workspace-auth-error" role="alert">{error} {['user_already_exists', 'email_exists'].includes(errorKind) && <Link to="/login" state={modeState()}>Sign in instead</Link>}</p>
  ) : undefined;
  const authCard = (
      <section ref={dialogRef} className="workspace-auth-card workspace-auth-dialog" role="dialog" aria-modal="true" aria-labelledby="workspace-auth-heading" tabIndex={-1}>
        <button ref={closeButtonRef} className="workspace-auth-close" type="button" aria-label={mode === 'sign-up' ? 'Close sign up' : 'Close sign in'} onClick={closeAuth}><AppIcon name="close" /></button>
        <div className="workspace-auth-mark" aria-hidden="true"><img src="/brand/clab-mark.svg" alt="" width={20} height={20} /></div>
        <p className="kicker kicker--amber">clab / Workspace</p>

        {view === 'auth' ? (
          <>
            {!supabaseEnabled && <p className="workspace-auth-error workspace-auth-unavailable" id="workspace-auth-unavailable" role="status">{UNAVAILABLE} <Link to="/contact">Contact support</Link>.</p>}
            <SignUpFlow
              mode={mode}
              methods={['email']}
              providers={[
                { id: 'google', label: 'Google', className: 'workspace-auth-google', busy: oauthBusy === 'google' },
                { id: 'github', label: 'GitHub', className: 'workspace-auth-github', icon: <AppIcon name="github" size={18} />, busy: oauthBusy === 'github' },
              ]}
              onProvider={(id) => void submitWithOAuth(id as OAuthProvider)}
              email={email}
              onEmailChange={(value) => changeField('email', value)}
              emailRef={emailRef}
              emailError={fieldErrors.email}
              emailSuggestion={suggestion}
              onUseEmailSuggestion={applyEmailSuggestion}
              onEmailFocus={() => fieldFocus('email')}
              onEmailBlur={() => fieldBlur('email', email)}
              password={password}
              onPasswordChange={(value) => changeField('password', value)}
              passwordRef={passwordRef}
              passwordError={fieldErrors.password}
              passwordMinimum={passwordMinimum}
              onPasswordFocus={() => fieldFocus('password')}
              onPasswordBlur={() => fieldBlur('password', password)}
              disabled={!supabaseEnabled}
              unavailableId="workspace-auth-unavailable"
              busy={busy}
              headingId="workspace-auth-heading"
              headingRef={headingRef}
              onContinueContact={continueFromContact}
              onSubmitPassword={async ({ email: submittedEmail, password: submittedPassword }) => { await submitEmailPassword(submittedEmail, submittedPassword); }}
              onSendEmailCode={sendEmailCode}
              onVerifyEmailCode={verifyEmailCode}
              // Supabase project mailer_otp_length is 8; the code step must collect exactly that many digits.
              codeLength={8}
              onForgotPassword={mode === 'sign-in' ? openRecovery : undefined}
              successStep={false}
              alert={authAlert}
              notice={notice}
            />
          </>
        ) : (
          <>
            <h2 ref={headingRef} id="workspace-auth-heading" className="type-heading-2" tabIndex={-1}>{view === 'confirmation' || view === 'reset-sent' ? 'Check your email.' : view === 'reset-request' ? 'Reset your password.' : 'Choose a new password.'}</h2>
            <p className="workspace-auth-copy">{view === 'confirmation' ? 'Open the link in your inbox to verify your address and continue to your workspace.' : view === 'reset-request' ? 'Enter your account email and we’ll send you a link to reset your password.' : view === 'reset-sent' ? 'If an account exists for this address, a reset link has been sent. Open it to choose a new password.' : 'Choose a password you haven’t used here before.'}</p>

            {!supabaseEnabled && <p className="workspace-auth-error workspace-auth-unavailable" id="workspace-auth-unavailable" role="status">{UNAVAILABLE} <Link to="/contact">Contact support</Link>.</p>}

            {(view === 'reset-request' || view === 'reset-update') && (
              <form className="workspace-auth-form" aria-label={view === 'reset-request' ? 'Password reset' : 'Set a new password'} noValidate onSubmit={submit}>
                {view !== 'reset-update' && (
                  <div className="workspace-auth-field">
                    <md-outlined-text-field
                      ref={emailRef}
                      id="workspace-auth-email"
                      label="Email address"
                      name="email"
                      type="email"
                      inputmode="email"
                      autocomplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={email}
                      required
                      no-asterisk
                      error={Boolean(fieldErrors.email)}
                      error-text={fieldErrors.email?.message ?? ''}
                      onFocus={() => fieldFocus('email')}
                      onBlur={() => fieldBlur('email', email)}
                      oninput={(event) => changeField('email', (event.target as AuthTextField).value)}
                    />
                    {fieldErrors.email && <span className="sr-only" aria-hidden="true">{fieldErrors.email.message}</span>}
                    {suggestion && <p className="workspace-auth-suggestion" aria-live="polite">Did you mean <button type="button" onClick={applyEmailSuggestion}>Use {suggestion}</button>?</p>}
                  </div>
                )}
                {view !== 'reset-request' && (
                  <div className="workspace-auth-field">
                    <md-outlined-text-field
                      ref={passwordRef}
                      id="workspace-auth-password"
                      label="New password"
                      name="password"
                      type={passwordVisible ? 'text' : 'password'}
                      autocomplete="new-password"
                      value={password}
                      minlength={8}
                      required
                      no-asterisk
                      error={Boolean(fieldErrors.password)}
                      error-text={fieldErrors.password?.message ?? ''}
                      supporting-text={PASSWORD_HINT}
                      has-trailing-icon
                      onFocus={() => fieldFocus('password')}
                      onBlur={() => fieldBlur('password', password)}
                      oninput={(event) => changeField('password', (event.target as AuthTextField).value)}
                    >
                      <button className="workspace-auth-password-toggle" type="button" slot="trailing-icon" aria-label={passwordVisible ? 'Hide password' : 'Show password'} aria-controls="workspace-auth-password" aria-pressed={passwordVisible} onMouseDown={(event) => event.preventDefault()} onClick={() => setPasswordVisible((visible) => !visible)}><AppIcon name={passwordVisible ? 'visibility_off' : 'visibility'} /></button>
                    </md-outlined-text-field>
                    {fieldErrors.password && <span className="sr-only" aria-hidden="true">{fieldErrors.password.message}</span>}
                    <span className="sr-only" aria-hidden="true">{PASSWORD_HINT}</span>
                    <PasswordChecklist password={password} />
                  </div>
                )}
                {error && <p className="workspace-auth-error" role="alert">{error}</p>}
                {notice && <p className="workspace-auth-provider-note" role="status">{notice}</p>}
                <div className="workspace-auth-submit"><md-filled-button type="submit" disabled={!supabaseEnabled || busy || oauthBusy !== null} aria-describedby={!supabaseEnabled ? 'workspace-auth-unavailable' : undefined}>
                  {busy ? 'Please wait…' : view === 'reset-request' ? 'Send reset link' : 'Update password'}
                  <AppIcon name="arrow_forward" slot="icon" />
                </md-filled-button></div>
              </form>
            )}

            {(view === 'confirmation' || view === 'reset-sent') && (
              <div className="workspace-auth-check-email">
                <p className="workspace-auth-email-address"><strong>{view === 'confirmation' ? confirmationEmail : email.trim()}</strong></p>
                <p className="workspace-auth-provider-note">Can’t find it? Check your spam or junk folder.</p>
                {error && <p className="workspace-auth-error" role="alert">{error}</p>}
                {notice && <p className="workspace-auth-provider-note" role="status">{notice}</p>}
                <div className="workspace-auth-email-actions">
                  <button type="button" disabled={busy || resendCooldown > 0} onClick={() => void resendEmail()}>{busy ? 'Please wait…' : view === 'confirmation' ? 'Resend confirmation email' : 'Resend reset email'}</button>
                  {resendCooldown > 0 && <span>Try again in {resendCooldown}s.</span>}
                  <button type="button" onClick={changeEmail}>Use a different email</button>
                </div>
              </div>
            )}
          </>
        )}

        {view === 'auth' && <p className="workspace-auth-trust"><AppIcon name="shield_lock" /><span>No credit card required.</span></p>}
        {view === 'auth' ? (
          <p className="workspace-auth-switch">{mode === 'sign-in' ? 'New to the Lab?' : 'Already have an account?'}{' '}<Link to={mode === 'sign-in' ? '/signup' : '/login'} state={modeState()}>{mode === 'sign-in' ? 'Create an account' : 'Sign in'}</Link></p>
        ) : (
          <p className="workspace-auth-switch"><button type="button" onClick={() => void backToSignIn()}>Back to sign in</button></p>
        )}
        <p className="workspace-auth-privacy">Projects are private. CodeSandbox Sandpack previews: don&apos;t include secrets.</p>
        <p className="workspace-auth-legal"><Link to="/">Back to workspace</Link><span aria-hidden="true">·</span><Link to="/privacy">Privacy</Link><span aria-hidden="true">·</span><Link to="/terms">Terms</Link></p>
      </section>
  );

  return (
    <div className={`workspace-landing${standalone ? ' workspace-auth-standalone' : ''}`}>
      <header className="workspace-landing-header">
        <Link className="workspace-brand" to="/">
          <BrandLockup />
        </Link>
        <nav ref={menu.navRef} id="workspace-landing-navigation" className="workspace-landing-nav" aria-label="Main navigation" data-open={menu.open} onClick={menu.closeOnLink} inert={menu.mobile && !menu.open ? true : undefined}>
          <a href="#workflow">How it works</a>
          <a href="#starting-points">Starting points</a>
          <Link to="/blog">Guides</Link>
        </nav>
        <div className="workspace-auth-header-actions">
          <Link className="workspace-landing-signin" to="/login" state={{ returnTo: destination }}>
            <span>Try now</span>
            <AppIcon name="arrow_forward" />
          </Link>
        </div>
        <MobileMenuButton controls="workspace-landing-navigation" open={menu.open} buttonRef={menu.buttonRef} onClick={menu.toggle} />
      </header>

      <section className="workspace-landing-hero" aria-labelledby="landing-title">
        <div className="workspace-landing-copy">
          <p className="workspace-landing-eyebrow"><span />A workspace for ideas in progress</p>
          <h1 id="landing-title">Make the first version<br /><em>feel like yours.</em></h1>
          <p className="workspace-landing-lede">Describe what you want to make, then shape a real React project with code, a live preview, and visual edits in one place.</p>
        </div>

        <form className="workspace-brief-composer" onSubmit={(event) => event.preventDefault()}>
          <label htmlFor="project-brief">What are you building?</label>
          <PromptInputBox
            id="project-brief"
            ariaDescribedBy="project-brief-disclosure"
            variant="light"
            value={brief}
            onValueChange={setBrief}
            onSend={(message) => beginBuild(message)}
            clearOnSend={false}
            allowEmptySubmit
            sendLabel="Start a project"
            placeholder="A portfolio for a photographer who loves quiet colors…"
            maxLength={1200}
            features={{ attachments: false, voice: false, search: false, think: false, canvas: false }}
            leadingActions={<span className="workspace-brief-chip"><AppIcon name="code" /> React workspace</span>}
          />
          <p className="workspace-brief-disclosure" id="project-brief-disclosure">Your description is saved in the project README as a brief. It is not automatically generated into code.</p>
        </form>

        <div className="workspace-landing-preview" aria-label="Preview of the code and live preview workspace">
          <div className="workspace-preview-topbar">
            <div className="workspace-preview-dots" aria-hidden="true"><i /><i /><i /></div>
            <span>untitled-project <b>·</b> React / Sandpack</span>
            <span className="workspace-preview-saved"><i /> Saved</span>
          </div>
          <div className="workspace-preview-body">
            <div className="workspace-preview-code" aria-hidden="true">
              <div className="workspace-preview-file"><AppIcon name="code" /> App.js</div>
              <p><span>01</span><i>import</i> React <i>from</i> <b>'react'</b></p>
              <p><span>02</span></p>
              <p><span>03</span><i>export default function</i> App() {'{'}</p>
              <p><span>04</span> &nbsp;<i>return</i> (</p>
              <p><span>05</span> &nbsp;&nbsp;&lt;<b>main</b>&gt;</p>
              <p><span>06</span> &nbsp;&nbsp;&nbsp;&lt;<b>h1</b>&gt;Your next idea&lt;/<b>h1</b>&gt;</p>
              <p><span>07</span> &nbsp;&nbsp;&lt;/<b>main</b>&gt;</p>
              <p><span>08</span> );</p>
            </div>
            <div className="workspace-preview-canvas" aria-hidden="true">
              <div className="workspace-canvas-nav"><b>FIELDNOTES</b><span>STUDIO · 2026</span></div>
              <div className="workspace-canvas-content"><span>INDEPENDENT CREATIVE</span><strong>Ideas take<br />shape here.</strong><i>↗</i></div>
              <div className="workspace-canvas-bottom"><span>DESIGN / CODE / PLAY</span><span>01 — 03</span></div>
              <span className="workspace-canvas-selection" />
            </div>
          </div>
          <div className="workspace-preview-caption"><span><AppIcon name="ads_click" /> Select an element to edit</span><span>Live preview · Autosave</span></div>
        </div>
      </section>

      <section className="workspace-landing-workflow" id="workflow" aria-labelledby="workflow-title" tabIndex={-1}>
        <div className="workspace-section-heading">
          <p className="workspace-landing-eyebrow">A clear path from idea to interface</p>
          <h2 id="workflow-title">Keep the making part simple.</h2>
        </div>
        <div className="workspace-workflow-grid">
          <article><span>01</span><AppIcon name="tune" /><h3>Bring a brief</h3><p>Start with a thought, a sketch in words, or a project you want to explore.</p></article>
          <article><span>02</span><AppIcon name="code" /><h3>Build in the open</h3><p>Edit a working React starter and see each change in an isolated live preview.</p></article>
          <article><span>03</span><AppIcon name="tune" /><h3>Refine as you go</h3><p>Select marked elements, adjust their styles, and keep your revisions saved.</p></article>
        </div>
      </section>

      <StudioDemo />

      <section className="workspace-landing-starting" id="starting-points" aria-labelledby="starting-title" tabIndex={-1}>
        <div className="workspace-section-heading">
          <p className="workspace-landing-eyebrow">A few places to begin</p>
          <h2 id="starting-title">Start with a direction.</h2>
        </div>
        <div className="workspace-example-grid">
          {WORKSPACE_STARTER_TEMPLATES.map((template, index) => (
            <button className="workspace-example-card" key={template.id} type="button" onClick={() => beginBuild(template.brief, template.id)}>
              <span className={`workspace-example-art workspace-example-art--${index + 1}`} aria-hidden="true">
                <span className="starter-preview-window">
                  <span className="starter-preview-top"><i /><i /><i /><b>{template.id === 'designer-portfolio' ? 'FIELDNOTES.STUDIO' : template.id === 'team-dashboard' ? 'MONDAY / OVERVIEW' : 'COMMON GROUND'}</b></span>
                  {template.id === 'designer-portfolio' && <span className="starter-portfolio"><b>DESIGNER & ART DIRECTOR</b><strong>Ideas take<br />shape here.</strong><i><i /><i /><i /></i><small>SELECTED WORK — 2025</small></span>}
                  {template.id === 'team-dashboard' && <span className="starter-dashboard"><b>Good morning, team <i>THIS WEEK⌄</i></b><i><i><b>ACTIVE USERS</b><strong>2,840</strong><em /></i><i><b>PROJECTS</b><strong>18</strong><em /></i><i><b>GROWTH</b><strong>+12.8%</strong><em /></i></i><small>WEEKLY ACTIVITY <i /><i /><i /><i /><i /><i /><i /></small></span>}
                  {template.id === 'coffee-launch' && <span className="starter-coffee"><b>GOOD COFFEE, GROWN WITH CARE</b><strong>Make room for<br /><em>better</em> mornings.</strong><i><i>COMMON<br />GROUND</i></i><small>MEET THE FIRST ROAST ↗</small></span>}
                </span>
              </span>
              <span className="workspace-example-copy"><span>READY-TO-USE TEMPLATE 0{index + 1}</span>{' '}<strong>{template.title}</strong>{' '}<span className="workspace-example-description">{template.description}</span>{' '}<span className="workspace-example-action">Use this starter <AppIcon name="arrow_forward" /></span></span>
            </button>
          ))}
        </div>
      </section>

      <section className="workspace-landing-guides" aria-labelledby="landing-guides-title">
        <div><p className="workspace-landing-eyebrow">A little help when you need it</p><h2 id="landing-guides-title">Learn the workbench as you go.</h2><p>Read practical guides for choosing a starter, understanding visual edits and recovering unsaved work. They explain what the current workspace can do and where its limits are.</p></div>
        <div><Link to="/blog/first-react-project">Build your first React project <AppIcon name="arrow_forward" /></Link><Link to="/blog/visual-inspector">Edit styles without losing your CSS <AppIcon name="arrow_forward" /></Link><Link to="/blog">Browse all guides <AppIcon name="arrow_forward" /></Link></div>
      </section>

      <BeamWordmarkFooter
        brand={<Link className="workspace-brand" to="/"><BrandLockup /></Link>}
        description="Private projects · Revisioned autosave · Sandboxed live preview"
        columns={[
          {
            label: 'Explore',
            links: (
              <>
                <Link to="/blog">Guides</Link>
                <Link to="/about">About</Link>
                <Link to="/contact">Contact</Link>
              </>
            ),
          },
          {
            label: 'Legal',
            links: (
              <>
                <Link to="/privacy">Privacy</Link>
                <Link to="/terms">Terms</Link>
              </>
            ),
          },
          {
            label: 'Workspace',
            links: (
              <>
                <Link to="/chat">Conversation demo</Link>
              </>
            ),
          },
        ]}
        socials={[
          { label: 'CatalystLab repository on GitHub', href: PROJECT_REPOSITORY, icon: <AppIcon name="github" size={18} />, external: true },
          { label: 'Email CatalystLab support', href: `mailto:${SUPPORT_MAILBOX}`, icon: <AppIcon name="mail" size={18} /> },
        ]}
        copyright={<>© {new Date().getFullYear()} CatalystLab · clab Agent Platform</>}
      />

      {authOpen && (standalone ? authCard : (
        <div className="workspace-auth-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAuth(); }}>{authCard}</div>
      ))}
    </div>
  );
}
