/**
 * Two-panel sign-in / sign-up shell, adapted from the 21st.dev "Auth Switch" component.
 *
 * The shell owns layout and the sliding panel only. The forms are passed as children, so the auth logic
 * (Supabase email, Google OAuth, recovery, analytics) stays in LabAuthPanel. Colors are semantic tokens from
 * src/index.css; the component holds no raw color literals (npm run check:colors).
 *
 * Narrower than 768px the panels stack: the form first, then the switch panel. There is no slide on small screens.
 * prefers-reduced-motion removes the slide entirely.
 */
import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export type AuthSwitchMode = 'sign-in' | 'sign-up';

export interface AuthSwitchProps {
  mode: AuthSwitchMode;
  onModeChange: (mode: AuthSwitchMode) => void;
  /** False for a recovery or confirmation step: the form is shown alone, with no switch panel. */
  switchable?: boolean;
  /** The active form. It is rendered on the form side only. */
  children: ReactNode;
}

interface PanelCopy {
  heading: string;
  body: string;
  action: string;
  target: AuthSwitchMode;
}

// The panel shows the other mode's invitation, so it always offers the switch.
const PANEL_IN_SIGN_IN: PanelCopy = {
  heading: 'New here?',
  body: 'Join us today and discover a world of possibilities. Create your account in seconds.',
  action: 'Sign up',
  target: 'sign-up',
};
const PANEL_IN_SIGN_UP: PanelCopy = {
  heading: 'One of us?',
  body: 'Welcome back. Sign in to continue your journey with us.',
  action: 'Sign in',
  target: 'sign-in',
};

export function AuthSwitch({ mode, onModeChange, switchable = true, children }: AuthSwitchProps) {
  // One element tree in every state. Changing the element type or wrapper when switchable toggles would remount the
  // form and drop typed values (a recovery step would lose the email). Only classes and the panel change.
  const signUp = mode === 'sign-up';
  const panel = signUp ? PANEL_IN_SIGN_UP : PANEL_IN_SIGN_IN;

  return (
    <div
      data-auth-switch={switchable ? mode : 'form-only'}
      className={cn(
        'relative mx-auto flex w-full flex-col',
        switchable
          ? 'max-w-[900px] overflow-hidden rounded-[1.25rem] bg-paper-deep shadow-2xl md:block md:min-h-[560px]'
          : 'min-h-dvh items-center justify-center bg-paper p-5',
      )}
    >
      <div
        className={cn(
          'relative flex items-center justify-center transition-[left] duration-700 ease-in-out motion-reduce:transition-none',
          switchable ? 'p-5 md:absolute md:inset-y-0 md:w-1/2 md:p-10' : 'w-full',
          switchable && (signUp ? 'md:left-0' : 'md:left-1/2'),
        )}
      >
        {children}
      </div>

      <div
        aria-hidden={switchable ? undefined : true}
        className={cn(
          'flex flex-col items-center justify-center gap-4 bg-linear-to-br from-amber to-amber-deep p-8 text-center text-on-amber transition-[left] duration-700 ease-in-out motion-reduce:transition-none md:absolute md:inset-y-0 md:w-1/2',
          !switchable && 'hidden',
          switchable && (signUp ? 'md:left-1/2' : 'md:left-0'),
        )}
      >
        <h3 className="text-2xl font-semibold leading-tight">{panel.heading}</h3>
        <p className="max-w-xs text-sm leading-relaxed">{panel.body}</p>
        <button
          type="button"
          tabIndex={switchable ? undefined : -1}
          onClick={() => onModeChange(panel.target)}
          className="inline-flex h-11 items-center gap-2 rounded-full border-2 border-on-amber px-6 text-sm font-semibold uppercase tracking-wide transition hover:bg-on-amber/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-amber motion-reduce:transition-none"
        >
          {panel.action}
          <ArrowRight aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}

export default AuthSwitch;
