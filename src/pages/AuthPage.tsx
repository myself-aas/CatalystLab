import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isFirebaseConfigured } from '../lib/firebaseConfig';
import { LabAuthPanel } from './LabAuthPanel';
import { labDestination } from './labNavigation';

/** Dedicated, linkable entry points for account creation and sign-in. */
export function AuthPage() {
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const firebaseEnabled = isFirebaseConfigured();
  const destination = labDestination(state?.returnTo);

  useEffect(() => {
    if (!firebaseEnabled) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import('../lib/firebase').then(({ subscribeFirebaseAuth }) => {
      const stop = subscribeFirebaseAuth((user) => {
        if (active && user) navigate(destination, { replace: true });
      });
      if (active) unsubscribe = stop;
      else stop();
    }).catch(() => undefined);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [destination, firebaseEnabled, navigate]);

  return <LabAuthPanel initialMode={pathname === '/signup' ? 'sign-up' : 'sign-in'} openOnMount standalone returnTo={destination} />;
}
