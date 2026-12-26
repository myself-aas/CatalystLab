import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isFirebaseConfigured } from '../lib/firebaseConfig';
import { SEOHead } from '../components/common/SEOHead';
import { canonicalRoutePath } from '../config/site';
import { LabAuthPanel } from './LabAuthPanel';
import { clearGoogleRedirectDestination, googleRedirectDestination, labCloseDestination, labDestination } from './labNavigation';

/** Dedicated, linkable entry points for account creation and sign-in. */
export function AuthPage() {
  const { pathname, state } = useLocation();
  const canonical = canonicalRoutePath(pathname) ?? pathname;
  const navigate = useNavigate();
  const firebaseEnabled = isFirebaseConfigured();
  const [storedDestination] = useState(() => googleRedirectDestination());
  const destination = labDestination(state?.returnTo ?? storedDestination);
  const closeDestination = labCloseDestination(state?.returnTo ?? storedDestination);
  const [redirectError, setRedirectError] = useState('');
  const redirectCheck = useRef<Promise<import('firebase/auth').User | null> | null>(null);

  useEffect(() => {
    if (!firebaseEnabled) return;
    let active = true;
    let handled = false;
    let observedUser = false;
    let unsubscribe: (() => void) | undefined;
    const pending = googleRedirectDestination();
    const finish = (target: string) => {
      if (!active || handled) return;
      handled = true;
      clearGoogleRedirectDestination();
      navigate(target, { replace: true });
    };
    void import('../lib/firebase').then((firebase) => {
      if (!active) return;
      // Firebase also consumes redirect state during auth initialization. Call its public API
      // once per mount so a return can complete even if our destination marker was unavailable.
      redirectCheck.current ??= firebase.completeGoogleRedirect();
      const stop = firebase.subscribeFirebaseAuth((user) => {
        if (active && user && !handled) {
          observedUser = true;
          if (!pending) finish(destination);
        }
      });
      if (active) unsubscribe = stop;
      else stop();
      void redirectCheck.current.then((user) => {
        if (!active || handled) return;
        if (user || (pending && observedUser)) finish(destination);
        else if (pending) {
          handled = true;
          clearGoogleRedirectDestination();
          setRedirectError('Google sign-in did not finish. Please try again.');
        }
      }).catch((error) => {
        if (!active || handled) return;
        handled = true;
        clearGoogleRedirectDestination();
        setRedirectError(firebase.describeFirebaseAuthError(error));
      });
    }).catch(() => {
      if (active && pending) {
        clearGoogleRedirectDestination();
        setRedirectError('Google sign-in is unavailable right now. Please try again shortly.');
      }
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [destination, firebaseEnabled, navigate]);

  return <><SEOHead title={canonical === '/signup' ? 'Create account' : 'Sign in'} description="Access your private CatalystLab workspace." canonicalPath={canonical} robots="noindex, nofollow" /><LabAuthPanel initialMode={canonical === '/signup' ? 'sign-up' : 'sign-in'} openOnMount standalone returnTo={destination} closeTo={closeDestination} initialError={redirectError} /></>;
}
