import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { User } from '@supabase/auth-js';
import { isSupabaseConfigured } from '../lib/supabaseConfig';
import { trackAuthEvent } from '../lib/authForm';
import { SEOHead } from '../components/common/SEOHead';
import { canonicalRoutePath } from '../config/site';
import { WorkspaceAuthPanel } from './WorkspaceAuthPanel';
import { clearOAuthRedirectDestination, workspaceCloseDestination, workspaceDestination, oauthRedirectDestination, oauthRedirectMode, oauthRedirectProvider } from './workspaceNavigation';

/** Dedicated, linkable entry points for account creation and sign-in. */
export function AuthPage() {
  const { pathname, search, hash, state } = useLocation();
  const canonical = canonicalRoutePath(pathname) ?? pathname;
  const navigate = useNavigate();
  const supabaseEnabled = isSupabaseConfigured();
  const [storedDestination] = useState(() => oauthRedirectDestination());
  const queryDestination = new URLSearchParams(search).get('returnTo');
  const destination = workspaceDestination(state?.returnTo ?? queryDestination ?? storedDestination);
  const closeDestination = workspaceCloseDestination(state?.returnTo ?? queryDestination ?? storedDestination);
  const [redirectError, setRedirectError] = useState('');
  const [recoveryReady, setRecoveryReady] = useState(false);
  const redirectCheck = useRef<{ key: string; promise: Promise<User | null> } | null>(null);
  const params = new URLSearchParams(hash.slice(1));
  new URLSearchParams(search).forEach((value, key) => params.set(key, value));
  const callbackInRoute = ['code', 'error', 'error_code', 'error_description', 'token_hash', 'access_token'].some((key) => params.has(key));
  const recoveryFlow = params.get('authAction') === 'recovery' || params.get('type') === 'recovery';
  const signupFlow = params.get('authAction') === 'signup' || params.get('type') === 'signup';
  const popupFlow = new URLSearchParams(search).get('authPopup');

  useEffect(() => {
    if (!recoveryFlow) setRecoveryReady(false);
    if (!supabaseEnabled) return;
    let active = true;
    let handled = false;
    let observedUser = false;
    let observedState = false;
    let callbackSettled = false;
    let unsubscribe: (() => void) | undefined;
    const pending = oauthRedirectDestination();
    const oauthProvider = oauthRedirectProvider() ?? 'google';
    const oauthLabel = oauthProvider === 'github' ? 'GitHub' : 'Google';
    const oauthMode = oauthRedirectMode();
    const finish = (target: string) => {
      if (!active || handled) return;
      handled = true;
      if (pending && !popupFlow) trackAuthEvent({ event: oauthProvider === 'github' ? 'auth_github_complete' : 'auth_google_complete', mode: oauthMode ?? (signupFlow ? 'sign-up' : 'sign-in'), method: oauthProvider });
      else if (callbackInRoute && !popupFlow) trackAuthEvent({ event: 'auth_complete', mode: signupFlow ? 'sign-up' : 'sign-in', method: 'email' });
      clearOAuthRedirectDestination();
      navigate(target, { replace: true });
    };
    void import('../lib/supabase').then((supabase) => {
      if (!active) return;
      // Keep this promise across React remounts so a one-use OAuth/email code is never exchanged twice.
      const key = `${search}|${hash}`;
      if (redirectCheck.current?.key !== key) redirectCheck.current = { key, promise: supabase.completeAuthRedirect() };
      const stop = supabase.subscribeSupabaseAuth((user) => {
        if (!active || handled) return;
        observedState = true;
        if (user) {
          observedUser = true;
          if (recoveryFlow && (!callbackInRoute || callbackSettled)) setRecoveryReady(true);
          else if (!recoveryFlow && callbackSettled && !callbackInRoute && !popupFlow) finish(destination);
        } else if (callbackSettled && pending && !callbackInRoute && !popupFlow) {
          handled = true;
          clearOAuthRedirectDestination();
          setRedirectError(`${oauthLabel} sign-in did not finish. Please try again.`);
        }
      });
      if (active) unsubscribe = stop;
      else stop();
      void redirectCheck.current.promise.then((user) => {
        if (!active || handled) return;
        callbackSettled = true;
        if (user) {
          if (popupFlow && window.opener) supabase.notifyAuthPopup(popupFlow);
          if (recoveryFlow) setRecoveryReady(true);
          else finish(destination);
        } else if (observedUser && !callbackInRoute && !popupFlow) {
          if (recoveryFlow) setRecoveryReady(true);
          else finish(destination);
        } else if (callbackInRoute) {
          handled = true;
          clearOAuthRedirectDestination();
          if (popupFlow && window.opener) supabase.notifyAuthPopup(popupFlow, { code: 'invalid_callback' });
          setRedirectError(recoveryFlow ? 'This reset link could not be completed. Request a new link below.' : 'Sign-in did not finish. Please try again.');
        } else if (pending && !popupFlow && observedState && !observedUser) {
          handled = true;
          clearOAuthRedirectDestination();
          setRedirectError(`${oauthLabel} sign-in did not finish. Please try again.`);
        }
      }).catch((error) => {
        if (!active || handled) return;
        handled = true;
        if (recoveryFlow) setRecoveryReady(false);
        clearOAuthRedirectDestination();
        if (popupFlow && window.opener) supabase.notifyAuthPopup(popupFlow, error);
        if (recoveryFlow && typeof error === 'object' && error !== null && 'code' in error && ['otp_expired', 'pkce_code_verifier_not_found', 'bad_code_verifier', 'invalid_callback'].includes(String(error.code))) {
          setRedirectError('This reset link expired or was opened in a different browser. Request a new link below.');
        } else setRedirectError(supabase.describeSupabaseAuthError(error, oauthLabel));
      });
    }).catch(() => {
      if (active && (pending || callbackInRoute)) {
        clearOAuthRedirectDestination();
        setRedirectError('Sign-in is unavailable right now. Please try again shortly.');
      }
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [callbackInRoute, destination, hash, navigate, popupFlow, recoveryFlow, search, signupFlow, supabaseEnabled]);

  return <><SEOHead title={canonical === '/signup' ? 'Create account' : 'Sign in'} description="Access your private CatalystLab workspace." canonicalPath={canonical} robots="noindex, nofollow" /><WorkspaceAuthPanel initialMode={canonical === '/signup' ? 'sign-up' : 'sign-in'} openOnMount standalone returnTo={destination} closeTo={closeDestination} initialError={redirectError} recoveryReady={recoveryReady} /></>;
}
