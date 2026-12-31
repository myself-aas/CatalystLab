/**
 * One-card sign-in/sign-up flow, adapted from the 21st.dev "Sign Up Flow" component
 * (romanvasnev/sign-up-flow): contact step (email or phone with country search and
 * masks), an optional 6-digit code step (paste, autofill, resend timer, attempt
 * limit), a password step with a strength checklist, and a success step, with
 * smooth step transitions. The backend is bring-your-own-promises: every service
 * call is a prop, so CatalystLab wires Supabase email/OAuth through WorkspaceAuthPanel
 * and only enables the methods its deployment actually configures.
 *
 * Colors are semantic tokens from src/index.css (styles live with the other auth
 * styles in src/pages/workspace.css); this file holds no raw color literals.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { Check } from 'lucide-react';
import { AppIcon } from '../AppIcon';
import { PASSWORD_HINT, emailFieldError, passwordChecklist, passwordFieldError, type AuthFieldError } from '../../lib/authForm';

export type SignUpFlowMethod = 'email' | 'phone';
export type SignUpFlowMode = 'sign-in' | 'sign-up';
export type SignUpFlowStep = 'contact' | 'code' | 'password' | 'success';

export interface SignUpFlowProvider {
  id: string;
  label: string;
  icon?: ReactNode;
  className?: string;
  busy?: boolean;
  disabled?: boolean;
}

export interface SignUpFlowSubmission {
  method: SignUpFlowMethod;
  /** Trimmed email for the email method, empty for phone. */
  email: string;
  /** E.164 phone number for the phone method, empty for email. */
  phone: string;
  password: string;
}

type TextFieldHandle = HTMLElement & { value: string; focus: () => void; select?: () => void };

export interface SignUpFlowProps {
  mode?: SignUpFlowMode;
  /** Offered contact methods. Phone is only offered when onSendCode is supplied. */
  methods?: SignUpFlowMethod[];
  defaultMethod?: SignUpFlowMethod;
  defaultCountry?: string;
  providers?: SignUpFlowProvider[];
  /** Controlled email/password: the parent owns validation, analytics, recovery state and refs. */
  email?: string;
  onEmailChange?: (value: string) => void;
  emailRef?: RefObject<TextFieldHandle | null>;
  emailError?: AuthFieldError;
  emailSuggestion?: string | null;
  onUseEmailSuggestion?: () => void;
  onEmailFocus?: () => void;
  onEmailBlur?: () => void;
  password?: string;
  onPasswordChange?: (value: string) => void;
  passwordRef?: RefObject<TextFieldHandle | null>;
  passwordError?: AuthFieldError;
  passwordMinimum?: boolean;
  onPasswordFocus?: () => void;
  onPasswordBlur?: () => void;
  disabled?: boolean;
  unavailableId?: string;
  busy?: boolean;
  headingId?: string;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  /** Return false to stay on the contact step; the parent records the field error. */
  onContinueContact?: () => boolean | Promise<boolean>;
  onSubmitPassword?: (submission: SignUpFlowSubmission) => Promise<void>;
  onSendCode?: (phone: string) => Promise<void>;
  onVerifyCode?: (phone: string, code: string) => Promise<boolean | void>;
  /** Passwordless email sign-in: send a 6-digit code + magic link to the controlled email. */
  onSendEmailCode?: (email: string) => Promise<void>;
  onVerifyEmailCode?: (email: string, code: string) => Promise<boolean | void>;
  /** Digits in the verification code. Must match the backend's configured OTP length (Supabase mailer_otp_length). */
  codeLength?: number;
  onProvider?: (id: string) => void;
  onForgotPassword?: () => void;
  onStepChange?: (step: SignUpFlowStep) => void;
  /** Built-in success step after a resolved password submit. Parents that navigate or show their own confirmation view pass false. */
  successStep?: boolean;
  successActionLabel?: string;
  onSuccessAction?: () => void;
  alert?: ReactNode;
  notice?: string;
}

interface PhoneCountry {
  iso: string;
  name: string;
  dial: string;
  groups: number[];
  /** Italy keeps a significant leading zero in international format. */
  keepLeadingZero?: boolean;
}

const PHONE_COUNTRIES: PhoneCountry[] = [
  ['US', 'United States', '1', [3, 3, 4]], ['CA', 'Canada', '1', [3, 3, 4]],
  ['GB', 'United Kingdom', '44', [4, 3, 3]], ['DE', 'Germany', '49', [3, 4, 4]],
  ['FR', 'France', '33', [1, 2, 2, 2, 2]], ['IT', 'Italy', '39', [3, 3, 4], true],
  ['ES', 'Spain', '34', [3, 3, 3]], ['NL', 'Netherlands', '31', [1, 4, 4]],
  ['SE', 'Sweden', '46', [2, 3, 4]], ['NO', 'Norway', '47', [4, 4]],
  ['DK', 'Denmark', '45', [2, 2, 2, 2]], ['FI', 'Finland', '358', [2, 3, 3]],
  ['PL', 'Poland', '48', [3, 3, 3]], ['TR', 'Türkiye', '90', [3, 3, 4]],
  ['IN', 'India', '91', [5, 5]], ['BD', 'Bangladesh', '880', [3, 3, 4]],
  ['JP', 'Japan', '81', [2, 4, 4]], ['KR', 'South Korea', '82', [2, 4, 4]],
  ['CN', 'China', '86', [3, 4, 4]], ['HK', 'Hong Kong', '852', [4, 4]],
  ['SG', 'Singapore', '65', [4, 4]], ['MY', 'Malaysia', '60', [2, 3, 4]],
  ['ID', 'Indonesia', '62', [3, 3, 4]], ['PH', 'Philippines', '63', [3, 3, 4]],
  ['AU', 'Australia', '61', [3, 3, 3]], ['NZ', 'New Zealand', '64', [3, 3, 4]],
  ['AE', 'United Arab Emirates', '971', [2, 3, 4]], ['SA', 'Saudi Arabia', '966', [2, 3, 4]],
  ['ZA', 'South Africa', '27', [2, 3, 4]], ['NG', 'Nigeria', '234', [3, 3, 4]],
  ['KE', 'Kenya', '254', [3, 3, 3]], ['EG', 'Egypt', '20', [2, 4, 4]],
  ['BR', 'Brazil', '55', [2, 5, 4]], ['MX', 'Mexico', '52', [2, 4, 4]],
  ['AR', 'Argentina', '54', [2, 4, 4]], ['CL', 'Chile', '56', [1, 4, 4]],
  ['CO', 'Colombia', '57', [3, 3, 4]],
].map(([iso, name, dial, groups, keepLeadingZero]) => ({ iso: iso as string, name: name as string, dial: dial as string, groups: groups as number[], keepLeadingZero: Boolean(keepLeadingZero) }));

export const signUpPhoneCountries = PHONE_COUNTRIES;

const DEFAULT_CODE_LENGTH = 6;
const MAX_CODE_ATTEMPTS = 5;
const RESEND_SECONDS = 30;
// Matches Supabase's default per-address OTP request interval; the phone demo flow keeps 30s.
const EMAIL_RESEND_SECONDS = 60;

export function formatPhoneNational(digits: string, country: PhoneCountry): string {
  const parts: string[] = [];
  let offset = 0;
  for (const size of country.groups) {
    if (offset >= digits.length) break;
    parts.push(digits.slice(offset, offset + size));
    offset += size;
  }
  if (offset < digits.length) parts.push(digits.slice(offset));
  return parts.join(' ');
}

export function nationalPhoneDigits(raw: string, country: PhoneCountry): string {
  let digits = raw.replace(/\D+/g, '');
  if (digits.startsWith(country.dial) && digits.length > country.groups.reduce((total, size) => total + size, 0)) digits = digits.slice(country.dial.length);
  if (!country.keepLeadingZero && digits.startsWith('0')) digits = digits.slice(1);
  return digits.slice(0, country.groups.reduce((total, size) => total + size, 0));
}

export function PasswordChecklist({ password }: { password: string }) {
  return (
    <ul className="sign-up-flow__checklist" aria-label="Password requirements">
      {passwordChecklist(password).map((rule) => (
        <li key={rule.id} className={rule.met ? 'is-met' : undefined}>
          <span className="sign-up-flow__checklist-icon" aria-hidden="true">{rule.met ? <Check size={14} /> : null}</span>
          {rule.label}
          <span className="sr-only">{rule.met ? ' — met' : ' — not met yet'}</span>
        </li>
      ))}
    </ul>
  );
}

export function SignUpFlow({
  mode = 'sign-up',
  methods,
  defaultMethod,
  defaultCountry = 'US',
  providers = [],
  email = '',
  onEmailChange,
  emailRef,
  emailError,
  emailSuggestion,
  onUseEmailSuggestion,
  onEmailFocus,
  onEmailBlur,
  password = '',
  onPasswordChange,
  passwordRef,
  passwordError,
  passwordMinimum = mode === 'sign-up',
  onPasswordFocus,
  onPasswordBlur,
  disabled = false,
  unavailableId,
  busy = false,
  headingId,
  headingRef,
  onContinueContact,
  onSubmitPassword,
  onSendCode,
  onVerifyCode,
  onSendEmailCode,
  onVerifyEmailCode,
  codeLength = DEFAULT_CODE_LENGTH,
  onProvider,
  onForgotPassword,
  onStepChange,
  successStep = true,
  successActionLabel = 'Continue',
  onSuccessAction,
  alert,
  notice,
}: SignUpFlowProps) {
  const signUp = mode === 'sign-up';
  const effectiveMethods = useMemo<SignUpFlowMethod[]>(() => {
    const offered = methods ?? ['email', 'phone'];
    return offered.filter((method) => method === 'email' || Boolean(onSendCode));
  }, [methods, onSendCode]);
  const [method, setMethod] = useState<SignUpFlowMethod>(() => (defaultMethod && effectiveMethods.includes(defaultMethod) ? defaultMethod : effectiveMethods[0] ?? 'email'));
  const [step, setStep] = useState<SignUpFlowStep>('contact');
  const [localPassword, setLocalPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [country, setCountry] = useState<PhoneCountry>(() => PHONE_COUNTRIES.find((item) => item.iso === defaultCountry) ?? PHONE_COUNTRIES[0]);
  const [phoneDigits, setPhoneDigits] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [countryMenuOpen, setCountryMenuOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');
  const [codeChannel, setCodeChannel] = useState<'phone' | 'email'>('phone');
  const [emailCodeError, setEmailCodeError] = useState('');
  const codeSize = Math.min(10, Math.max(4, Math.floor(codeLength) || DEFAULT_CODE_LENGTH));
  const [codeDigits, setCodeDigits] = useState<string[]>(() => Array.from({ length: codeSize }, () => ''));
  const [codeError, setCodeError] = useState('');
  const [attemptsLeft, setAttemptsLeft] = useState(MAX_CODE_ATTEMPTS);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const phoneRef = useRef<TextFieldHandle>(null);
  const localPasswordRef = useRef<TextFieldHandle>(null);
  const codeRefs = useRef<Array<HTMLInputElement | null>>([]);
  const verifyingRef = useRef('');

  const previousMode = useRef(mode);
  useEffect(() => {
    if (previousMode.current === mode) return;
    previousMode.current = mode;
    setStep('contact');
    setPasswordVisible(false);
    setPhoneError('');
    setCodeError('');
    setAttemptsLeft(MAX_CODE_ATTEMPTS);
    setResendCooldown(0);
    verifyingRef.current = '';
  }, [mode]);

  useEffect(() => { onStepChange?.(step); }, [step, onStepChange]);

  useEffect(() => {
    if (!resendCooldown) return;
    const timer = window.setTimeout(() => setResendCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const e164Phone = `+${country.dial}${phoneDigits}`;
  const code = codeDigits.join('');
  const codeLocked = attemptsLeft <= 0;
  const passwordValue = method === 'email' ? password : localPassword;
  const passwordIssue = method === 'email' ? passwordError : undefined;
  const filteredCountries = useMemo(() => {
    const query = countryQuery.trim().toLowerCase().replace(/^\+/, '');
    if (!query) return PHONE_COUNTRIES;
    return PHONE_COUNTRIES.filter((item) => item.name.toLowerCase().includes(query) || item.dial.includes(query) || item.iso.toLowerCase() === query);
  }, [countryQuery]);

  function focusPassword() {
    window.requestAnimationFrame(() => (method === 'email' ? passwordRef?.current ?? localPasswordRef.current : localPasswordRef.current)?.focus());
  }

  function focusCode(index = 0) {
    window.requestAnimationFrame(() => codeRefs.current[index]?.focus());
  }

  function focusContact() {
    window.requestAnimationFrame(() => (method === 'email' ? emailRef?.current : phoneRef.current)?.focus());
  }

  function enterCodeStep(channel: 'phone' | 'email') {
    setCodeChannel(channel);
    setCodeDigits(Array.from({ length: codeSize }, () => ''));
    setAttemptsLeft(MAX_CODE_ATTEMPTS);
    setResendCooldown(channel === 'email' ? EMAIL_RESEND_SECONDS : RESEND_SECONDS);
    setCodeError('');
    verifyingRef.current = '';
    setStep('code');
    focusCode();
  }

  function goToContact() {
    setStep('contact');
    setCodeError('');
    setCountryMenuOpen(false);
    focusContact();
  }

  async function continueFromContact() {
    if (method === 'phone') {
      const expected = country.groups.reduce((total, size) => total + size, 0);
      if (phoneDigits.length !== expected) {
        setPhoneError(`Enter a valid ${country.name} phone number.`);
        phoneRef.current?.focus();
        return;
      }
      setPhoneError('');
      if (!onSendCode || disabled) return;
      setSubmitting(true);
      try {
        await onSendCode(e164Phone);
      } catch {
        setPhoneError('We could not send the code. Please try again.');
        setSubmitting(false);
        return;
      }
      setSubmitting(false);
      enterCodeStep('phone');
      return;
    }
    const maybeValid = onContinueContact ? onContinueContact() : true;
    const valid = maybeValid instanceof Promise ? await maybeValid : maybeValid;
    if (!valid) return;
    setStep('password');
    focusPassword();
  }

  /** "Continue with email code": validate the controlled email, send the code + magic link, then reuse the code step. */
  async function continueWithEmailCode() {
    if (disabled || submitting || !onSendEmailCode) return;
    const maybeValid = onContinueContact ? onContinueContact() : !emailFieldError(email);
    const valid = maybeValid instanceof Promise ? await maybeValid : maybeValid;
    if (!valid) return;
    setEmailCodeError('');
    setSubmitting(true);
    try {
      await onSendEmailCode(email.trim());
    } catch (error) {
      setEmailCodeError(error instanceof Error && error.message ? error.message : 'We could not email you a code. Please try again.');
      setSubmitting(false);
      return;
    }
    setSubmitting(false);
    enterCodeStep('email');
  }

  async function verifyCode(value: string) {
    if (value.length !== codeSize || verifyingRef.current === value) return;
    verifyingRef.current = value;
    setSubmitting(true);
    setCodeError('');
    try {
      const result = codeChannel === 'email'
        ? await onVerifyEmailCode?.(email.trim(), value)
        : await onVerifyCode?.(e164Phone, value);
      if (result === false) throw new Error('invalid_code');
      if (codeChannel === 'email') {
        // Passwordless: a verified code is a completed sign-in, so there is no password step.
        if (successStep) setStep('success');
      } else {
        setStep('password');
        focusPassword();
      }
    } catch {
      const remaining = Math.max(0, attemptsLeft - 1);
      setAttemptsLeft(remaining);
      setCodeDigits(Array.from({ length: codeSize }, () => ''));
      verifyingRef.current = '';
      setCodeError(remaining > 0 ? `That code is not correct. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left.` : 'Too many incorrect codes. Start again to request a new one.');
      focusCode();
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (step === 'code' && code.length === codeSize && !codeLocked) void verifyCode(code);
  }, [code, step, codeLocked]);

  async function resendCode() {
    const send = codeChannel === 'email' ? (onSendEmailCode ? () => onSendEmailCode(email.trim()) : null) : (onSendCode ? () => onSendCode(e164Phone) : null);
    if (resendCooldown > 0 || submitting || !send) return;
    setSubmitting(true);
    try {
      await send();
      setAttemptsLeft(MAX_CODE_ATTEMPTS);
      setResendCooldown(codeChannel === 'email' ? EMAIL_RESEND_SECONDS : RESEND_SECONDS);
      setCodeDigits(Array.from({ length: codeSize }, () => ''));
      verifyingRef.current = '';
      setCodeError('');
      focusCode();
    } catch {
      setCodeError('We could not send a new code. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitPasswordStep() {
    if (method === 'phone') {
      const issue = passwordFieldError(localPassword, passwordMinimum);
      if (issue) {
        setCodeError(issue.message);
        localPasswordRef.current?.focus();
        return;
      }
    }
    setSubmitting(true);
    try {
      await onSubmitPassword?.({
        method,
        email: method === 'email' ? email.trim() : '',
        phone: method === 'phone' ? e164Phone : '',
        password: passwordValue,
      });
      if (successStep) setStep('success');
    } catch {
      // The parent records field/service errors in props; stay on the password step.
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || submitting) return;
    if (step === 'contact') await continueFromContact();
    else if (step === 'code') await verifyCode(code);
    else if (step === 'password') await submitPasswordStep();
  }

  function changeCode(index: number, value: string) {
    const digits = value.replace(/\D+/g, '').slice(-1);
    setCodeDigits((current) => {
      const next = [...current];
      next[index] = digits;
      return next;
    });
    if (digits && index < codeSize - 1) codeRefs.current[index + 1]?.focus();
  }

  function pasteCode(event: React.ClipboardEvent<HTMLInputElement>) {
    const digits = event.clipboardData.getData('text').replace(/\D+/g, '').slice(0, codeSize);
    if (!digits) return;
    event.preventDefault();
    setCodeDigits(Array.from({ length: codeSize }, (_, index) => digits[index] ?? ''));
    codeRefs.current[Math.min(digits.length, codeSize) - 1]?.focus();
  }

  const contactDisplay = method === 'email' ? email.trim() : e164Phone;
  const heading = step === 'success'
    ? 'You’re in.'
    : step === 'code'
      ? 'Enter your code'
      : step === 'password'
        ? signUp ? 'Create a password' : 'Enter your password'
        : signUp ? 'Let’s make a first version.' : 'Welcome back.';
  const description = step === 'success'
    ? 'Your workspace is ready.'
    : step === 'code'
      ? codeChannel === 'email'
        ? `If that email can sign in, we’ve sent it a ${codeSize}-digit code and a magic link. Enter the code or open the link to continue.`
        : `We sent a ${codeSize}-digit code to ${e164Phone}. Enter it to continue.`
      : step === 'password'
        ? signUp ? `For ${contactDisplay}.` : ''
        : method === 'phone'
          ? signUp ? 'Create an account with your phone number.' : 'Sign in with your phone number.'
          : signUp ? 'Create an account to open your private React workspace.' : 'Sign in to pick up where you left off.';
  const formLabel = step === 'code'
    ? 'Verification code'
    : step === 'password'
      ? signUp ? 'Create password' : 'Enter password'
      : method === 'phone' ? (signUp ? 'Phone sign up' : 'Phone sign in') : (signUp ? 'Email sign up' : 'Email sign in');
  const submitLabel = submitting || busy ? 'Please wait…' : step === 'contact' ? 'Continue' : signUp ? 'Create account' : 'Sign in';
  const anyProviderBusy = providers.some((provider) => provider.busy);

  return (
    <div className="sign-up-flow">
      <h2 ref={headingRef} id={headingId} className="type-heading-2 sign-up-flow__heading" tabIndex={-1}>{heading}</h2>
      {description && <p className="workspace-auth-copy sign-up-flow__description">{description}</p>}

      {step === 'contact' && effectiveMethods.length > 1 && (
        <div className="sign-up-flow__method-toggle" role="group" aria-label={signUp ? 'Sign-up method' : 'Sign-in method'}>
          {effectiveMethods.map((item) => (
            <button key={item} type="button" aria-pressed={method === item} onClick={() => { setMethod(item); setPhoneError(''); setCountryMenuOpen(false); }}>{item === 'email' ? 'Email' : 'Phone'}</button>
          ))}
        </div>
      )}

      {step === 'contact' && providers.length > 0 && (
        <div className="workspace-auth-alt">
          <div className="workspace-auth-providers" role="group" aria-label="Social sign-in options">
            {providers.map((provider) => (
              <button
                key={provider.id}
                type="button"
                className={`btn btn--block workspace-auth-provider ${provider.className ?? ''}`.trim()}
                disabled={disabled || busy || submitting || anyProviderBusy || provider.disabled}
                aria-busy={provider.busy || undefined}
                aria-label={`Continue with ${provider.label}`}
                aria-describedby={disabled && unavailableId ? unavailableId : undefined}
                onClick={() => onProvider?.(provider.id)}
              >
                {provider.icon}
                <span><span className="workspace-auth-provider-prefix">Continue with </span>{provider.label}</span>
              </button>
            ))}
          </div>
          <span className="workspace-auth-divider" aria-hidden="true"><span />or use {method}<span /></span>
        </div>
      )}

      {step === 'success' ? (
        <div className="sign-up-flow__success">
          <span className="sign-up-flow__success-icon" aria-hidden="true"><Check size={26} /></span>
          <div className="workspace-auth-submit">
            <md-filled-button type="button" disabled={disabled} aria-describedby={disabled && unavailableId ? unavailableId : undefined} onClick={() => onSuccessAction?.()}>
              {successActionLabel}
              <AppIcon name="arrow_forward" slot="icon" />
            </md-filled-button>
          </div>
        </div>
      ) : (
        <form className="workspace-auth-form" aria-label={formLabel} noValidate onSubmit={(event) => void handleSubmit(event)}>
          <div key={step} className="sign-up-flow__step">
            {step === 'contact' && method === 'email' && (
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
                  error={Boolean(emailError)}
                  error-text={emailError?.message ?? ''}
                  onFocus={() => onEmailFocus?.()}
                  onBlur={() => onEmailBlur?.()}
                  oninput={(event) => { setEmailCodeError(''); onEmailChange?.((event.target as TextFieldHandle).value); }}
                />
                {emailError && <span className="sr-only" aria-hidden="true">{emailError.message}</span>}
                {emailSuggestion && (
                  <p className="workspace-auth-suggestion" aria-live="polite">
                    Did you mean <button type="button" onClick={() => onUseEmailSuggestion?.()}>Use {emailSuggestion}</button>?
                  </p>
                )}
              </div>
            )}

            {step === 'contact' && method === 'email' && onSendEmailCode && (
              <div className="sign-up-flow__email-code">
                <button type="button" className="btn btn--block sign-up-flow__email-code-button" disabled={disabled || busy || submitting} aria-describedby={disabled && unavailableId ? unavailableId : undefined} onClick={() => void continueWithEmailCode()}>
                  <AppIcon name="mail" size={18} />
                  Continue with email code
                </button>
                <p className="sign-up-flow__email-code-hint">We’ll email you a code and a magic link — no password needed.</p>
                {emailCodeError && <p className="workspace-auth-error" role="alert">{emailCodeError}</p>}
              </div>
            )}

            {step === 'contact' && method === 'phone' && (
              <div className="workspace-auth-field sign-up-flow__phone">
                <div className="sign-up-flow__phone-row">
                  <button
                    type="button"
                    className="sign-up-flow__country-button"
                    aria-haspopup="listbox"
                    aria-expanded={countryMenuOpen}
                    aria-label={`Country code ${country.name}, +${country.dial}`}
                    onClick={() => setCountryMenuOpen((open) => !open)}
                  >
                    +{country.dial}
                    <AppIcon name="arrow_forward" size={14} />
                  </button>
                  <md-outlined-text-field
                    ref={phoneRef}
                    id="workspace-auth-phone"
                    label="Phone number"
                    name="phone"
                    type="tel"
                    inputmode="tel"
                    autocomplete="tel-national"
                    value={formatPhoneNational(phoneDigits, country)}
                    required
                    no-asterisk
                    error={Boolean(phoneError)}
                    error-text={phoneError}
                    supporting-text="Include your area code."
                    oninput={(event) => {
                      const next = nationalPhoneDigits((event.target as TextFieldHandle).value, country);
                      setPhoneDigits(next);
                      if (phoneError) setPhoneError('');
                    }}
                  />
                </div>
                {countryMenuOpen && (
                  <div className="sign-up-flow__country-menu">
                    <input
                      className="sign-up-flow__country-search"
                      type="search"
                      aria-label="Search countries"
                      placeholder="Search countries"
                      value={countryQuery}
                      onChange={(event) => setCountryQuery(event.target.value)}
                      onKeyDown={(event) => { if (event.key === 'Escape') setCountryMenuOpen(false); }}
                    />
                    <ul className="sign-up-flow__country-list" role="listbox" aria-label="Country code">
                      {filteredCountries.map((item) => (
                        <li key={item.iso}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={item.iso === country.iso}
                            className="sign-up-flow__country-option"
                            onClick={() => {
                              setCountry(item);
                              setPhoneDigits((digits) => nationalPhoneDigits(digits, item));
                              setCountryQuery('');
                              setCountryMenuOpen(false);
                              setPhoneError('');
                              phoneRef.current?.focus();
                            }}
                          >
                            <span>{item.name}</span>
                            <span>+{item.dial}</span>
                          </button>
                        </li>
                      ))}
                      {filteredCountries.length === 0 && <li className="sign-up-flow__country-empty">No countries match “{countryQuery}”.</li>}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {step === 'code' && (
              <>
                <p className="sign-up-flow__contact-summary">
                  <span>{codeChannel === 'email' ? email.trim() : e164Phone}</span>
                  <button type="button" onClick={goToContact}>Change</button>
                </p>
                <div className="sign-up-flow__code-inputs" role="group" aria-label="Verification code" onPaste={pasteCode}>
                  {codeDigits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(element) => { codeRefs.current[index] = element; }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete={index === 0 ? 'one-time-code' : 'off'}
                      aria-label={`Code digit ${index + 1} of ${codeSize}`}
                      value={digit}
                      disabled={codeLocked || submitting}
                      onChange={(event) => changeCode(index, event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Backspace' && !digit && index > 0) codeRefs.current[index - 1]?.focus();
                      }}
                    />
                  ))}
                </div>
                {codeError && <p className="workspace-auth-error" role="alert">{codeError}</p>}
                {codeLocked ? (
                  <button type="button" className="sign-up-flow__text-button" onClick={goToContact}>Start again</button>
                ) : (
                  <p className="sign-up-flow__code-actions">
                    <button type="button" className="sign-up-flow__text-button" disabled={resendCooldown > 0 || submitting} onClick={() => void resendCode()}>
                      {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
                    </button>
                  </p>
                )}
              </>
            )}

            {step === 'password' && (
              <>
                <p className="sign-up-flow__contact-summary">
                  <span>{contactDisplay}</span>
                  <button type="button" onClick={goToContact}>Change</button>
                </p>
                <div className="workspace-auth-field">
                  <md-outlined-text-field
                    ref={method === 'email' ? passwordRef : localPasswordRef}
                    id="workspace-auth-password"
                    label="Password"
                    name="password"
                    type={passwordVisible ? 'text' : 'password'}
                    autocomplete={passwordMinimum ? 'new-password' : 'current-password'}
                    value={passwordValue}
                    minlength={passwordMinimum ? 8 : undefined}
                    required
                    no-asterisk
                    error={Boolean(passwordIssue || (method === 'phone' && codeError))}
                    error-text={passwordIssue?.message ?? (method === 'phone' ? codeError : '')}
                    supporting-text={passwordMinimum ? PASSWORD_HINT : undefined}
                    has-trailing-icon
                    onFocus={() => onPasswordFocus?.()}
                    onBlur={() => onPasswordBlur?.()}
                    oninput={(event) => {
                      const value = (event.target as TextFieldHandle).value;
                      if (method === 'email') onPasswordChange?.(value);
                      else { setLocalPassword(value); setCodeError(''); }
                    }}
                  >
                    <button className="workspace-auth-password-toggle" type="button" slot="trailing-icon" aria-label={passwordVisible ? 'Hide password' : 'Show password'} aria-controls="workspace-auth-password" aria-pressed={passwordVisible} onMouseDown={(event) => event.preventDefault()} onClick={() => setPasswordVisible((visible) => !visible)}><AppIcon name={passwordVisible ? 'visibility_off' : 'visibility'} /></button>
                  </md-outlined-text-field>
                  {passwordIssue && <span className="sr-only" aria-hidden="true">{passwordIssue.message}</span>}
                  {passwordMinimum && <span className="sr-only" aria-hidden="true">{PASSWORD_HINT}</span>}
                  {signUp && <PasswordChecklist password={passwordValue} />}
                </div>
                {!signUp && onForgotPassword && <button className="workspace-auth-recovery" type="button" onClick={onForgotPassword}>Forgot password?</button>}
              </>
            )}
          </div>

          {alert}
          {notice && <p className="workspace-auth-provider-note" role="status">{notice}</p>}
          {step === 'code' ? (
            <div className="workspace-auth-submit">
              <md-filled-button type="submit" disabled={disabled || submitting || code.length !== codeSize || codeLocked} aria-describedby={disabled && unavailableId ? unavailableId : undefined}>
                {submitting ? 'Please wait…' : 'Verify'}
                <AppIcon name="arrow_forward" slot="icon" />
              </md-filled-button>
            </div>
          ) : (
            <div className="workspace-auth-submit">
              <md-filled-button type="submit" disabled={disabled || busy || submitting || anyProviderBusy} aria-describedby={disabled && unavailableId ? unavailableId : undefined}>
                {submitLabel}
                <AppIcon name="arrow_forward" slot="icon" />
              </md-filled-button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

export default SignUpFlow;
