/**
 * Two-panel sign-in / sign-up shell, adapted from the 21st.dev "Auth Switch" component.
 *
 * The shell owns layout and the sliding panel only. The forms are passed as children, so the auth logic
 * (Supabase email, Google/GitHub OAuth, recovery, analytics) stays in LabAuthPanel. Colors are semantic tokens from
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
  body: 'Create an account to open your private React workspace. No credit card required.',
  action: 'Sign up',
  target: 'sign-up',
};
const PANEL_IN_SIGN_UP: PanelCopy = {
  heading: 'One of us?',
  body: 'Welcome back. Sign in to continue to your projects and live previews.',
  action: 'Sign in',
  target: 'sign-in',
};

export function AuthSwitch({ mode, onModeChange, switchable = true, children }: AuthSwitchProps) {
  // One element tree in every state. Changing the element type or wrapper when switchable toggles would remount the
  // form and drop typed values (a recovery step would lose the email). Only classes and the panel change.
  const signUp = mode === 'sign-up';
  const panel = signUp ? PANEL_IN_SIGN_UP : PANEL_IN_SIGN_IN;

  // Desktop: the form is in flow on the right and sets the height, so a tall card is never clipped. In sign-up mode it
  // slides left while the panel slides right. Mobile: the form stacks above the panel and nothing moves.
  return (
    <div
      data-auth-switch={switchable ? mode : 'form-only'}
      className={cn(
        'relative mx-auto w-full',
        switchable
          ? 'max-w-[1024px] overflow-hidden rounded-2xl border border-line bg-paper-deep shadow-2xl md:flex'
          : 'flex w-full flex-col items-center justify-center bg-paper p-5',
      )}
    >
      <div
        className={cn(
          'flex w-full items-center justify-center',
          switchable && 'p-5 md:ml-auto md:w-1/2 md:shrink-0 md:p-8 md:transition-transform md:duration-700 md:ease-in-out motion-reduce:transition-none',
          switchable && signUp && 'md:-translate-x-full',
        )}
      >
        {children}
      </div>

      <div
        aria-hidden={switchable ? undefined : true}
        className={cn(
          'flex flex-col items-center justify-center gap-4 bg-linear-to-br from-amber to-amber-deep p-8 text-center text-on-amber',
          switchable
            ? 'md:absolute md:inset-y-0 md:w-1/2 md:transition-[left] md:duration-700 md:ease-in-out motion-reduce:transition-none'
            : 'hidden',
          switchable && (signUp ? 'md:left-1/2' : 'md:left-0'),
        )}
      >
        <h3 className="type-heading-2">{panel.heading}</h3>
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
