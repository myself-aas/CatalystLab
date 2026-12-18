import { useLocation } from 'react-router-dom';
import { LabAuthPanel } from './LabAuthPanel';

/** Dedicated, linkable entry points for account creation and sign-in. */
export function AuthPage() {
  const { pathname } = useLocation();
  return <LabAuthPanel initialMode={pathname === '/signup' ? 'sign-up' : 'sign-in'} openOnMount standalone />;
}
