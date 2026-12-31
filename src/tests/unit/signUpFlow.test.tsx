import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SignUpFlow, type SignUpFlowProps } from '@/components/ui/sign-up-flow';
import { emailFieldError, type AuthFieldError } from '@/lib/authForm';

function setField(name: string, value: string) {
  const field = document.querySelector(`[name="${name}"]`)!;
  Object.defineProperty(field, 'value', { configurable: true, writable: true, value });
  fireEvent.input(field);
}

function submitForm() {
  fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
}

function Harness({ onSubmitPassword, onProvider, ...props }: Partial<SignUpFlowProps>) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<AuthFieldError | undefined>(undefined);
  return (
    <SignUpFlow
      mode="sign-up"
      email={email}
      onEmailChange={(value) => { setEmail(value); if (emailError) setEmailError(emailFieldError(value)); }}
      emailError={emailError}
      password={password}
      onPasswordChange={setPassword}
      onContinueContact={() => {
        const issue = emailFieldError(email);
        setEmailError(issue);
        return !issue;
      }}
      onSubmitPassword={onSubmitPassword ?? (async () => undefined)}
      onProvider={onProvider}
      {...props}
    />
  );
}

describe('SignUpFlow email steps', () => {
  it('walks contact -> password checklist -> success and calls the backend promise', async () => {
    const onSubmitPassword = vi.fn(async () => undefined);
    const onProvider = vi.fn();
    render(<Harness onSubmitPassword={onSubmitPassword} onProvider={onProvider} providers={[{ id: 'google', label: 'Google' }]} />);

    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(onProvider).toHaveBeenCalledWith('google');

    setField('email', 'person@example.com');
    submitForm();
    expect(screen.getByRole('heading', { name: 'Create a password' })).toBeInTheDocument();
    expect(screen.getByText('person@example.com')).toBeInTheDocument();
    expect(document.querySelectorAll('.sign-up-flow__checklist li.is-met')).toHaveLength(0);

    setField('password', 'Passw0rd!');
    await waitFor(() => expect(document.querySelectorAll('.sign-up-flow__checklist li.is-met')).toHaveLength(4));
    expect(screen.getByText(/Create account/)).toBeInTheDocument();

    submitForm();
    expect(await screen.findByRole('heading', { name: 'You’re in.' })).toBeInTheDocument();
    expect(onSubmitPassword).toHaveBeenCalledWith({ method: 'email', email: 'person@example.com', phone: '', password: 'Passw0rd!' });

    expect(screen.getByText('Continue')).toBeInTheDocument();
  });

  it('stays on the contact step when the parent validator reports an email error', () => {
    render(<Harness />);
    setField('email', 'not-an-email');
    submitForm();
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
    expect(document.querySelector('[name="email"]')).toHaveAttribute('error-text', 'Enter a valid email address, like name@example.com.');
    expect(document.querySelector('[name="password"]')).not.toBeInTheDocument();
  });

  it('sign-in mode shows the password step without a checklist and offers recovery', async () => {
    const onForgotPassword = vi.fn();
    const onSubmitPassword = vi.fn(async () => undefined);
    render(<Harness mode="sign-in" methods={['email']} onForgotPassword={onForgotPassword} onSubmitPassword={onSubmitPassword} />);

    expect(screen.getByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument();
    setField('email', 'person@example.com');
    submitForm();
    expect(screen.getByRole('heading', { name: 'Enter your password' })).toBeInTheDocument();
    expect(document.querySelector('.sign-up-flow__checklist')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(onForgotPassword).toHaveBeenCalledOnce();

    setField('password', 'password123');
    submitForm();
    await waitFor(() => expect(onSubmitPassword).toHaveBeenCalledWith({ method: 'email', email: 'person@example.com', phone: '', password: 'password123' }));
  });
});

describe('SignUpFlow phone and code steps', () => {
  it('searches countries, masks the number, sends a code, and verifies a pasted code', async () => {
    const onSendCode = vi.fn(async () => undefined);
    const onVerifyCode = vi.fn(async (_phone: string, code: string) => code === '123456');
    const onSubmitPassword = vi.fn(async () => undefined);
    render(<Harness onSendCode={onSendCode} onVerifyCode={onVerifyCode} onSubmitPassword={onSubmitPassword} />);

    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    expect(screen.getByRole('button', { name: /country code United States/i })).toBeInTheDocument();

    setField('phone', '4155550132');
    expect((document.querySelector('[name="phone"]') as HTMLElement & { value: string }).value).toBe('415 555 0132');

    fireEvent.click(screen.getByRole('button', { name: /country code United States/i }));
    fireEvent.change(screen.getByLabelText('Search countries'), { target: { value: 'Bangladesh' } });
    fireEvent.click(screen.getByRole('option', { name: /Bangladesh/ }));
    expect(screen.getByRole('button', { name: /country code Bangladesh/i })).toBeInTheDocument();

    submitForm();
    await waitFor(() => expect(onSendCode).toHaveBeenCalledWith('+8804155550132'));
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument();
    expect(screen.getByText(/We sent a 6-digit code to \+8804155550132/)).toBeInTheDocument();
    const resend = screen.getByRole('button', { name: /resend code in/i });
    expect(resend).toBeDisabled();

    const firstDigit = screen.getByLabelText('Code digit 1 of 6');
    fireEvent.paste(firstDigit, { clipboardData: { getData: () => '999999' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('4 attempts left');
    expect(onVerifyCode).toHaveBeenCalledWith('+8804155550132', '999999');

    fireEvent.paste(firstDigit, { clipboardData: { getData: () => '123456' } });
    expect(await screen.findByRole('heading', { name: 'Create a password' })).toBeInTheDocument();
    expect(screen.getByText('+8804155550132')).toBeInTheDocument();

    setField('password', 'Passw0rd!');
    submitForm();
    await waitFor(() => expect(onSubmitPassword).toHaveBeenCalledWith({ method: 'phone', email: '', phone: '+8804155550132', password: 'Passw0rd!' }));
    expect(await screen.findByRole('heading', { name: 'You’re in.' })).toBeInTheDocument();
  });

  it('rejects a short phone number before sending a code', () => {
    const onSendCode = vi.fn(async () => undefined);
    render(<Harness onSendCode={onSendCode} />);
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    setField('phone', '123');
    submitForm();
    expect(document.querySelector('[name="phone"]')).toHaveAttribute('error-text', 'Enter a valid United States phone number.');
    expect(onSendCode).not.toHaveBeenCalled();
  });

  it('locks the code step after the attempt limit and restarts cleanly', async () => {
    const onSendCode = vi.fn(async () => undefined);
    const onVerifyCode = vi.fn(async () => false);
    render(<Harness onSendCode={onSendCode} onVerifyCode={onVerifyCode} />);
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    setField('phone', '4155550132');
    submitForm();
    await screen.findByRole('heading', { name: 'Enter your code' });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const firstDigit = screen.getByLabelText('Code digit 1 of 6');
      fireEvent.paste(firstDigit, { clipboardData: { getData: () => '000000' } });
      if (attempt < 4) {
        expect(await screen.findByRole('alert')).toHaveTextContent(`${4 - attempt} attempt${4 - attempt === 1 ? '' : 's'} left`);
      }
    }
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many incorrect codes');
    expect(screen.getByLabelText('Code digit 1 of 6')).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
    expect(onVerifyCode).toHaveBeenCalledTimes(5);
  });
});

describe('SignUpFlow email code (magic link)', () => {
  it('emails a code + magic link, then completes without a password step', async () => {
    const onSendEmailCode = vi.fn(async () => undefined);
    const onVerifyEmailCode = vi.fn(async (_email: string, code: string) => code === '65432109');
    render(<Harness methods={['email']} codeLength={8} onSendEmailCode={onSendEmailCode} onVerifyEmailCode={onVerifyEmailCode} />);

    const button = screen.getByRole('button', { name: /continue with email code/i });
    setField('email', 'not-an-email');
    fireEvent.click(button);
    expect(onSendEmailCode).not.toHaveBeenCalled();
    expect(document.querySelector('[name="email"]')).toHaveAttribute('error-text', 'Enter a valid email address, like name@example.com.');

    setField('email', 'person@example.com');
    fireEvent.click(button);
    await waitFor(() => expect(onSendEmailCode).toHaveBeenCalledWith('person@example.com'));
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument();
    expect(screen.getByText(/if that email can sign in, we’ve sent it an? \d+-digit code and a magic link/i)).toBeInTheDocument();
    expect(document.querySelector('[name="password"]')).not.toBeInTheDocument();

    const firstDigit = screen.getByLabelText('Code digit 1 of 8');
    fireEvent.paste(firstDigit, { clipboardData: { getData: () => '11111111' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('4 attempts left');
    expect(onVerifyEmailCode).toHaveBeenCalledWith('person@example.com', '11111111');

    fireEvent.paste(firstDigit, { clipboardData: { getData: () => '65432109' } });
    expect(await screen.findByRole('heading', { name: 'You’re in.' })).toBeInTheDocument();
  });

  it('shows a send failure on the contact step and stays put', async () => {
    const onSendEmailCode = vi.fn(async () => { throw new Error('Too many attempts. Wait a moment and try again.'); });
    render(<Harness methods={['email']} onSendEmailCode={onSendEmailCode} />);
    setField('email', 'person@example.com');
    fireEvent.click(screen.getByRole('button', { name: /continue with email code/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a moment and try again.');
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Enter your code' })).not.toBeInTheDocument();
  });
});
