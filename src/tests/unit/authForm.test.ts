import { afterEach, describe, expect, it, vi } from 'vitest';
import { authErrorCode, emailDomainSuggestion, emailFieldError, passwordChecklist, passwordFieldError, trackAuthEvent } from '@/lib/authForm';

afterEach(() => {
  delete (window as Window & { dataLayer?: unknown[] }).dataLayer;
});

describe('auth form validation', () => {
  it('accepts email plus a single domain and rejects missing or malformed input', () => {
    expect(emailFieldError('')).toMatchObject({ code: 'email_required' });
    expect(emailFieldError('person')).toMatchObject({ code: 'email_invalid' });
    expect(emailFieldError('person@localhost')).toMatchObject({ code: 'email_invalid' });
    expect(emailFieldError('person@@example.com')).toMatchObject({ code: 'email_invalid' });
    expect(emailFieldError(' person+tag@example.co.uk ')).toBeUndefined();
  });

  it('enforces the visible minimum only for signup or a new password', () => {
    expect(passwordFieldError('', false)).toMatchObject({ code: 'password_required' });
    expect(passwordFieldError('short', false)).toBeUndefined();
    expect(passwordFieldError('short', true)).toMatchObject({ code: 'password_too_short' });
    expect(passwordFieldError('eight888', true)).toBeUndefined();
  });

  it('reports password strength rules with only the length rule required', () => {
    expect(passwordChecklist('')).toEqual([
      { id: 'length', label: 'At least 8 characters', met: false, required: true },
      { id: 'uppercase', label: 'One uppercase letter', met: false, required: false },
      { id: 'number', label: 'One number', met: false, required: false },
      { id: 'symbol', label: 'One symbol', met: false, required: false },
    ]);
    const strong = passwordChecklist('Correct1!');
    expect(strong.every((rule) => rule.met)).toBe(true);
    expect(passwordChecklist('longenough').find((rule) => rule.id === 'length')?.met).toBe(true);
    expect(passwordChecklist('longenough').find((rule) => rule.id === 'number')?.met).toBe(false);
  });

  it('suggests known domains without altering valid or ambiguous addresses', () => {
    expect(emailDomainSuggestion('  Person@gmial.com ')).toBe('Person@gmail.com');
    expect(emailDomainSuggestion('person@outlok.com')).toBe('person@outlook.com');
    expect(emailDomainSuggestion('person@gmail.com')).toBeNull();
    expect(emailDomainSuggestion('person@company.test')).toBeNull();
    expect(emailDomainSuggestion('person@@gmial.com')).toBeNull();
  });

  it('extracts stable service codes without exposing message values', () => {
    expect(authErrorCode({ code: 'email_not_confirmed', message: 'private@example.com' })).toBe('email_not_confirmed');
    expect(authErrorCode(new Error('private@example.com'))).toBe('');
  });
});

describe('privacy-preserving auth measurement', () => {
  it('dispatches a typed event and mirrors to an existing data layer without PII', () => {
    const listener = vi.fn();
    window.addEventListener('catalystlab:auth-flow', listener);
    const layer: Array<Record<string, unknown>> = [];
    (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer = layer;
    trackAuthEvent({ event: 'auth_field_error', mode: 'sign-up', method: 'email', field: 'email', code: 'email_invalid' });
    expect(layer).toEqual([{ event: 'auth_field_error', mode: 'sign-up', method: 'email', field: 'email', code: 'email_invalid' }]);
    expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual(layer[0]);
    expect(JSON.stringify(layer)).not.toMatch(/email address|@|password|destination/i);
    window.removeEventListener('catalystlab:auth-flow', listener);
  });

  it('does not require an analytics provider and never throws if one is unavailable', () => {
    expect(() => trackAuthEvent({ event: 'auth_view', mode: 'sign-in' })).not.toThrow();
  });
});
