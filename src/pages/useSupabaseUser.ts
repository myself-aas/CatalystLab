import { useEffect, useState } from 'react';
import type { User } from '@supabase/auth-js';
import { isSupabaseConfigured } from '../lib/supabaseConfig';

export interface SupabaseUserState {
  user: User | null;
  ready: boolean;
}

/**
 * The signed-in Supabase user, or null. `ready` stays false until the first
 * auth state arrives so a restored session never flashes a sign-in panel;
 * when Supabase is not configured the hook is ready immediately with no user.
 */
export function useSupabaseUser(): SupabaseUserState {
  const supabaseEnabled = isSupabaseConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!supabaseEnabled);

  useEffect(() => {
    if (!supabaseEnabled) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import('../lib/supabase')
      .then(({ subscribeSupabaseAuth }) => {
        let settled = false;
        const stop = subscribeSupabaseAuth((nextUser) => {
          if (active) setUser(nextUser);
          // Mark ready only after the first auth state arrives, so a
          // restored session never flashes the sign-in panel.
          if (!settled && active) {
            settled = true;
            setReady(true);
          }
        });
        if (active) {
          unsubscribe = stop;
        } else {
          stop();
        }
      })
      .catch(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [supabaseEnabled]);

  return { user, ready };
}
