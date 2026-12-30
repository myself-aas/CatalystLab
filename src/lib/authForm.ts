export type AuthMode = 'sign-in' | 'sign-up';
export type AuthField = 'email' | 'password';
export type AuthMethod = 'email' | 'google' | 'github';

export interface AuthFieldError { code: string; message: string }
export type AuthFieldErrors = Partial<Record<AuthField, AuthFieldError>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_TYPO_DOMAINS: Record<string, string> = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmal.com': 'gmail.com',
  'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com',
  'yaho.com': 'yahoo.com', 'yhaoo.com': 'yahoo.com', 'yahoo.con': 'yahoo.com',
  'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmail.con': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outllook.com': 'outlook.com', 'outlook.con': 'outlook.com',
  'icoud.com': 'icloud.com', 'iclould.com': 'icloud.com', 'icloud.con': 'icloud.com',
};

export function emailFieldError(value: string): AuthFieldError | undefined {
  const email = value.trim();
  if (!email) return { code: 'email_required', message: 'Enter your email address.' };
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return { code: 'email_invalid', message: 'Enter a valid email address, like name@example.com.' };
  return undefined;
}

export const PASSWORD_HINT = 'At least 8 characters. A passphrase works well.';

export function passwordFieldError(value: string, minimum: boolean): AuthFieldError | undefined {
  if (!value) return { code: 'password_required', message: 'Enter your password.' };
  if (minimum && value.length < 8) return { code: 'password_too_short', message: 'Use at least 8 characters for your password.' };
  return undefined;
}

export interface PasswordRule {
  id: 'length' | 'uppercase' | 'number' | 'symbol';
  label: string;
  met: boolean;
  /** Only the length rule blocks submission; the rest are strength guidance, matching the backend minimum. */
  required: boolean;
}

/** Checklist for the sign-up-flow password step. Pure so the UI and tests share one definition. */
export function passwordChecklist(value: string): PasswordRule[] {
  return [
    { id: 'length', label: 'At least 8 characters', met: value.length >= 8, required: true },
    { id: 'uppercase', label: 'One uppercase letter', met: /[A-Z]/.test(value), required: false },
    { id: 'number', label: 'One number', met: /\d/.test(value), required: false },
    { id: 'symbol', label: 'One symbol', met: /[^A-Za-z0-9]/.test(value), required: false },
  ];
}

export function emailDomainSuggestion(value: string): string | null {
  const email = value.trim();
  const parts = email.split('@');
  if (parts.length !== 2 || !parts[0]) return null;
  const domain = parts[1].toLowerCase();
  const correction = Object.hasOwn(EMAIL_TYPO_DOMAINS, domain) ? EMAIL_TYPO_DOMAINS[domain] : undefined;
  return correction ? `${parts[0]}@${correction}` : null;
}

export function authErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code ?? '') : '';
}

export type AuthFlowEvent = 'auth_view' | 'auth_form_start' | 'auth_field_focus' | 'auth_field_blur' | 'auth_field_error' | 'auth_submit' | 'auth_complete' | 'auth_error' | 'auth_confirmation_required' | 'auth_confirmation_resent' | 'auth_recovery_opened' | 'auth_recovery_requested' | 'auth_password_updated' | 'auth_google_start' | 'auth_google_complete' | 'auth_github_start' | 'auth_github_complete' | 'auth_email_code_sent' | 'auth_email_code_complete';
export interface AuthFlowDetail { event: AuthFlowEvent; mode: AuthMode; method?: AuthMethod; field?: AuthField; code?: string; duration_ms?: number }

/** No credentials, field values, destinations or network requests are included. */
export function trackAuthEvent(detail: AuthFlowDetail): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<AuthFlowDetail>('catalystlab:auth-flow', { detail }));
    const dataLayer = (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer;
    if (Array.isArray(dataLayer)) dataLayer.push({ ...detail });
  } catch {
    // Measurement must never interrupt account access.
  }
}
