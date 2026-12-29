import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AuthSwitch, type AuthSwitchMode } from '@/components/ui/auth-switch';

describe('AuthSwitch shell', () => {
  it('shows the other mode’s invitation and calls onModeChange with its target', () => {
    const onModeChange = vi.fn();
    const { rerender } = render(<AuthSwitch mode="sign-in" onModeChange={onModeChange}><form aria-label="Email sign in" /></AuthSwitch>);
    expect(screen.getByRole('heading', { name: 'New here?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));
    expect(onModeChange).toHaveBeenLastCalledWith('sign-up');

    rerender(<AuthSwitch mode="sign-up" onModeChange={onModeChange}><form aria-label="Create account" /></AuthSwitch>);
    expect(screen.getByRole('heading', { name: 'One of us?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onModeChange).toHaveBeenLastCalledWith('sign-in');
  });

  it('renders the form alone, with the switch panel hidden from assistive technology, when not switchable', () => {
    render(<AuthSwitch mode="sign-in" switchable={false} onModeChange={vi.fn()}><p>Check your email.</p></AuthSwitch>);
    expect(screen.getByText('Check your email.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign up' })).not.toBeInTheDocument();
  });

  it('keeps typed values when switchable changes (a recovery step must not remount the form)', () => {
    function Harness({ switchable }: { switchable: boolean }) {
      const [mode] = useState<AuthSwitchMode>('sign-in');
      return <AuthSwitch mode={mode} switchable={switchable} onModeChange={vi.fn()}><input aria-label="Email" /></AuthSwitch>;
    }
    const { rerender } = render(<Harness switchable />);
    const field = screen.getByLabelText('Email') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'person@example.com' } });
    rerender(<Harness switchable={false} />);
    expect(screen.getByLabelText('Email')).toBe(field);
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('person@example.com');
  });
});
