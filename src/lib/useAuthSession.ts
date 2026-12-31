import { useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { hasPersistedAuthSession } from './authStorage';
import { messageOf, withTimeout } from './asyncDeadline';
import { createAuthWorkspaceAdapter } from '../contracts/auth-workspace.contract';
import { authSessionKey, canRetainVerifiedSession } from './authSessionPolicy';

type AuthState = { session: Session | null; ready: boolean; error: string };
type AssuranceState = { key: string; required: boolean; error: string; retryable?: boolean };

function assuranceKey(token: string): string {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.session_id === 'string' ? `${payload.session_id}:${payload.aal}` : token;
  } catch {
    return token;
  }
}

function isTransientAuthError(error: unknown): boolean {
  const candidate = error && typeof error === 'object'
    ? error as { name?: unknown; message?: unknown; status?: unknown }
    : {};
  const name = typeof candidate.name === 'string' ? candidate.name : '';
  const message = typeof candidate.message === 'string' ? candidate.message : String(error ?? '');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const status = typeof candidate.status === 'number' ? candidate.status : 0;
  if (status === 408 || status === 429 || status >= 500) return true;
  if (name === 'AuthRetryableFetchError' || name === 'TimeoutError' || name === 'AbortError') return true;
  return /failed to fetch|network request failed|fetch failed|load failed|networkerror|timed? ?out|temporarily unavailable|network error/i.test(message);
}

const authWorkspaceAdapter = createAuthWorkspaceAdapter({
  getSession: () => supabase.auth.getSession(),
  subscribe: (listener: (event: any, session: any) => void) => supabase.auth.onAuthStateChange(listener),
  timeoutMs: 15_000,
});

let sessionCheckInFlight: ReturnType<typeof supabase.auth.getSession> | undefined;

function checkSession() {
  if (!sessionCheckInFlight) {
    const pending = authWorkspaceAdapter.restoreSession().finally(() => {
      if (sessionCheckInFlight === pending) sessionCheckInFlight = undefined;
    });
    sessionCheckInFlight = pending;
  }
  return sessionCheckInFlight;
}

function isDefinitiveSessionFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object' || isTransientAuthError(error)) return false;
  const { code, name, status } = error as { code?: string; name?: string; status?: number };
  return name === 'AuthSessionMissingError' || status === 401 || status === 403
    || ['refresh_token_already_used', 'refresh_token_not_found', 'session_expired', 'session_not_found', 'bad_jwt', 'user_not_found'].includes(code ?? '');
}

/**
 * Supabase owns browser-session persistence, refresh-token rotation and
 * cross-tab propagation. This hook waits for the SDK to restore/validate the
 * session. A transient network error must not become a synthetic logout.
 */
export function useAuthSession(onRecovery?: () => void) {
  const [state, setState] = useState<AuthState>({ session: null, ready: false, error: '' });
  const verifiedSession = useRef('');
  const [assurance, setAssurance] = useState<AssuranceState>();
  const [attempt, setAttempt] = useState(0);
  const token = state.session?.access_token;
  const key = token ? assuranceKey(token) : '';

  useEffect(() => {
    if (!token) return;
    let active = true;
    void withTimeout(Promise.resolve().then(async (): Promise<AssuranceState> => {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel(token);
      if (error) {
        if (isTransientAuthError(error)) return { key, required: false, error: '', retryable: true };
        return { key, required: true, error: 'Could not check two-step verification. Try again.' };
      }
      let required = data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
      if (required) {
        try {
          const response = await fetch('/api/account/recovery-codes/active', { headers: { authorization: `Bearer ${token}` } });
          const body = await response.json().catch(() => null);
          if (body && body.active === true) required = false;
        } catch { /* keep the MFA requirement when the recovery probe is unavailable */ }
      }
      return { key, required, error: '' };
    }), 10000, 'Checking two-step verification')
      .then((result) => {
        if (active) setAssurance(result);
      })
      .catch((error) => {
        if (active) {
          setAssurance(isTransientAuthError(error)
            ? { key, required: false, error: '', retryable: true }
            : { key, required: true, error: 'Could not check two-step verification. Try again.' });
        }
      });

    const retryWhenConnected = () => {
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (visible) {
        setAssurance((current) => current?.key === key && current.retryable ? undefined : current);
        setAttempt((value) => value + 1);
      }
    };
    const browserWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
    const browserDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : null;
    browserWindow?.addEventListener('online', retryWhenConnected);
    browserDocument?.addEventListener('visibilitychange', retryWhenConnected);
    return () => {
      active = false;
      browserWindow?.removeEventListener('online', retryWhenConnected);
      browserDocument?.removeEventListener('visibilitychange', retryWhenConnected);
    };
  }, [token, key, attempt]);

  useEffect(() => {
    let active = true;
    let authChanged = false;
    let restoreInFlight = false;
    let restoreRequested = false;

    const accept = (session: Session | null | undefined, error = '') => {
      if (!active) return;
      const accepted = session?.user?.id ? session : null;
      // Auth events and a successful getUser() are the two paths that establish
      // verification. INITIAL_SESSION is deliberately ignored above.
      verifiedSession.current = authSessionKey(accepted);
      setState({ session: accepted, ready: true, error });
    };

    const keepRecoverableSession = (error: unknown, candidate?: Session | null) => {
      if (!active) return;
      const candidateKey = authSessionKey(candidate);
      if (candidateKey && candidateKey !== verifiedSession.current) verifiedSession.current = '';
      setState((previous) => {
        const previousKey = authSessionKey(previous.session);
        const canRetain = canRetainVerifiedSession({
          previousReady: previous.ready,
          previousKey,
          candidateKey,
          verifiedKey: verifiedSession.current,
        });
        return {
          ...previous,
          session: canRetain ? previous.session : null,
          ready: previous.ready && Boolean(previous.session) && canRetain,
          error: messageOf(error, 'Your session could not be restored. Try again.'),
        };
      });
    };

    const { data } = authWorkspaceAdapter.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') onRecovery?.();
      // INITIAL_SESSION is only a storage notification. The restore path below
      // verifies it with getUser() before exposing an authenticated workspace.
      if (event === 'INITIAL_SESSION') return;
      // Real auth transitions (including revoked SIGNED_OUT) win over slower
      // startup verification and cannot be resurrected by an older request.
      authChanged = true;
      sessionCheckInFlight = undefined;
      accept(session);
    });

    const restore = async () => {
      let candidateForRecovery: Session | null = null;
      if (!active || authChanged) return;
      if (restoreInFlight) {
        restoreRequested = true;
        return;
      }
      restoreInFlight = true;
      try {
        const result = await checkSession();
        if (!active || authChanged) return;
        if (result.error) {
          const sessionError = result.error;
          const callbackFailed = [
            'AuthImplicitGrantRedirectError',
            'AuthPKCEGrantCodeExchangeError',
            'AuthPKCECodeVerifierMissingError',
          ].includes(sessionError.name);
          if (callbackFailed) {
            // A failed OAuth exchange has finished. Let the sign-in form show
            // the provider error and preserve any previously verified session.
            setState((previous) => ({ ...previous, ready: true, error: sessionError.message }));
            return;
          }
          if (!isDefinitiveSessionFailure(result.error)) {
            keepRecoverableSession(result.error);
            return;
          }
          if (hasPersistedAuthSession()) await supabase.auth.signOut({ scope: 'local' });
          if (!authChanged) accept(null, result.error.message);
          return;
        }

        const candidateSession = result.data?.session || null;
        candidateForRecovery = candidateSession;
        if (!candidateSession?.user?.id) {
          accept(null);
          return;
        }

        const verification = await withTimeout(
          Promise.resolve().then(() => supabase.auth.getUser(candidateSession.access_token)),
          12000,
          'Verifying your account',
        );
        if (!active || authChanged) return;
        if (!verification.error && verification.data?.user?.id === candidateSession.user.id) {
          accept(candidateSession);
        } else if (verification.error && !isDefinitiveSessionFailure(verification.error)) {
          // A stored envelope is not proof of identity. Never adopt a new
          // candidate after a transient /user failure; only an already
          // verified, identical session may remain usable during an outage.
          keepRecoverableSession(verification.error, candidateSession);
        } else {
          await supabase.auth.signOut({ scope: 'local' });
          if (!authChanged) accept(null, 'Your session is no longer valid. Please sign in again.');
        }
      } catch (error) {
        if (active && !authChanged) keepRecoverableSession(error, candidateForRecovery);
      } finally {
        restoreInFlight = false;
        if (active && restoreRequested && !authChanged) {
          restoreRequested = false;
          void restore();
        }
      }
    };

    void restore();
    const retryWhenConnected = () => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) void restore();
    };
    const onVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') void restore();
    };
    const browserWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
    const browserDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : null;
    browserWindow?.addEventListener('online', retryWhenConnected);
    browserDocument?.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      browserWindow?.removeEventListener('online', retryWhenConnected);
      browserDocument?.removeEventListener('visibilitychange', onVisibility);
      data.subscription.unsubscribe();
    };
  }, [onRecovery, attempt]);

  const checked = !token || (assurance?.key === key && !assurance.retryable);
  const mfa = token && checked && assurance?.required ? { error: assurance.error } : null;
  return {
    ...state,
    session: checked && !mfa ? state.session : null,
    ready: state.ready && checked && !mfa,
    mfa,
    retryMfa: () => { setAssurance(undefined); setAttempt((value) => value + 1); },
    retrySession: () => setAttempt((value) => value + 1),
  };
}
