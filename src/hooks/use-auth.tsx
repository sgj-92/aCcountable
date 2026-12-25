import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { rememberSession, restartApp } from '@/lib/accounts';
import { supabase } from '@/lib/supabase';

interface AuthState {
  session: Session | null;
  initialising: boolean;
}

const AuthContext = createContext<AuthState>({ session: null, initialising: true });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, initialising: true });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setState({ session: data.session, initialising: false });
    });
    // Who was signed in during this run, kept through a sign-out.
    let lastUser: string | null = null;
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user.id ?? null;
      if (session) {
        // Kept for switching accounts (not awaited: no Supabase calls inside this callback).
        const saved = rememberSession(session);
        // Now someone else: start the app afresh, so nothing from the last account carries over.
        if (lastUser && user !== lastUser) {
          saved.finally(restartApp);
          return;
        }
        lastUser = user;
      }
      setState({ session, initialising: false });
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
