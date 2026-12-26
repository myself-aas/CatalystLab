import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { User } from '@supabase/auth-js';
import { isSupabaseConfigured } from '../lib/supabaseConfig';
import { SEOHead } from '../components/common/SEOHead';
import { canonicalRoutePath } from '../config/site';
import { LabAuthPanel } from './LabAuthPanel';
import { clearGoogleRedirectDestination, googleRedirectDestination, labCloseDestination, labDestination } from './labNavigation';

/** Dedicated, linkable entry points for account creation and sign-in. */
export function AuthPage() {
  const { pathname, search, hash, state } = useLocation();
  const canonical = canonicalRoutePath(pathname) ?? pathname;
  const navigate = useNavigate();
  const supabaseEnabled = isSupabaseConfigured();
  const [storedDestination] = useState(() => googleRedirectDestination());
  const queryDestination = new URLSearchParams(search).get('returnTo');
  const destination = labDestination(state?.returnTo ?? queryDestination ?? storedDestination);
  const closeDestination = labCloseDestination(state?.returnTo ?? queryDestination ?? storedDestination);
  const [redirectError, setRedirectError] = useState('');
  const redirectCheck = useRef<{ key: string; promise: Promise<User | null> } | null>(null);
  const callbackInRoute = (() => {
    const params = new URLSearchParams(hash.slice(1));
    new URLSearchParams(search).forEach((value, key) => params.set(key, value));
    return ['code', 'error', 'error_code', 'error_description', 'token_hash', 'access_token'].some((key) => params.has(key));
  })();
  const popupFlow = new URLSearchParams(search).get('authPopup');

  useEffect(() => {
    if (!supabaseEnabled) return;
    let active = true;
    let handled = false;
    let observedUser = false;
    let observedState = false;
    let callbackSettled = false;
    let unsubscribe: (() => void) | undefined;
    const pending = googleRedirectDestination();
    const finish = (target: string) => {
      if (!active || handled) return;
      handled = true;
      clearGoogleRedirectDestination();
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
          if (callbackSettled && !callbackInRoute && !popupFlow) finish(destination);
        } else if (callbackSettled && pending && !callbackInRoute && !popupFlow) {
          handled = true;
          clearGoogleRedirectDestination();
          setRedirectError('Google sign-in did not finish. Please try again.');
        }
      });
      if (active) unsubscribe = stop;
      else stop();
      void redirectCheck.current.promise.then((user) => {
        if (!active || handled) return;
        callbackSettled = true;
        if (user) {
          if (popupFlow && window.opener) supabase.notifyAuthPopup(popupFlow);
          finish(destination);
        } else if (observedUser && !callbackInRoute && !popupFlow) {
          finish(destination);
        } else if (callbackInRoute) {
          handled = true;
          clearGoogleRedirectDestination();
          if (popupFlow && window.opener) supabase.notifyAuthPopup(popupFlow, { code: 'invalid_callback' });
          setRedirectError('Sign-in did not finish. Please try again.');
        } else if (pending && !popupFlow && observedState && !observedUser) {
          handled = true;
          clearGoogleRedirectDestination();
          setRedirectError('Google sign-in did not finish. Please try again.');
        }
      }).catch((error) => {
        if (!active || handled) return;
        handled = true;
        clearGoogleRedirectDestination();
        if (popupFlow && window.opener) supabase.notifyAuthPopup(popupFlow, error);
        setRedirectError(supabase.describeSupabaseAuthError(error));
      });
    }).catch(() => {
      if (active && (pending || callbackInRoute)) {
        clearGoogleRedirectDestination();
        setRedirectError('Sign-in is unavailable right now. Please try again shortly.');
      }
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [callbackInRoute, destination, hash, navigate, popupFlow, search, supabaseEnabled]);

  return <><SEOHead title={canonical === '/signup' ? 'Create account' : 'Sign in'} description="Access your private CatalystLab workspace." canonicalPath={canonical} robots="noindex, nofollow" /><LabAuthPanel initialMode={canonical === '/signup' ? 'sign-up' : 'sign-in'} openOnMount standalone returnTo={destination} closeTo={closeDestination} initialError={redirectError} /></>;
}
