import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { currentSession, signOutAccount } from "../services/authService.ts";
import type { SessionState } from "../services/apiTypes.ts";

interface AuthContextValue {
  session: SessionState;
  loading: boolean;
  refreshSession: () => Promise<void>;
  setSession: (next: SessionState) => void;
  signOut: () => Promise<void>;
}

const ANONYMOUS_SESSION: SessionState = { authenticated: false, user: null };

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  initialSession,
}: {
  children: ReactNode;
  initialSession?: SessionState;
}) {
  const [session, setSession] = useState<SessionState>(initialSession ?? ANONYMOUS_SESSION);
  const [loading, setLoading] = useState<boolean>(!initialSession);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const next = await currentSession();
      setSession(next);
    } catch {
      setSession(ANONYMOUS_SESSION);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialSession) return;
    const controller = new AbortController();
    currentSession(controller.signal)
      .then((next) => setSession(next))
      .catch(() => {
        if (!controller.signal.aborted) {
          setSession(ANONYMOUS_SESSION);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [initialSession]);

  const signOut = useCallback(async () => {
    const next = await signOutAccount();
    setSession(next);
  }, []);

  return (
    <AuthContext.Provider value={{ session, loading, refreshSession, setSession, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
