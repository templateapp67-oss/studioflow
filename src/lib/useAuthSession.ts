import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { hasPersistedAuthSession } from './authStorage';
import { messageOf, withTimeout } from './asyncDeadline';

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
    ? error as { name?: unknown; message?: unknown }
    : {};
  const name = typeof candidate.name === 'string' ? candidate.name : '';
  const message = typeof candidate.message === 'string' ? candidate.message : String(error ?? '');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (name === 'AuthRetryableFetchError' || name === 'TimeoutError' || name === 'AbortError') return true;
  return error instanceof TypeError
    || /failed to fetch|network request failed|fetch failed|timed? ?out|temporarily unavailable/i.test(message);
}

/**
 * Supabase owns browser-session persistence, refresh-token rotation and
 * cross-tab propagation. This hook waits for the SDK to restore/validate the
 * session. A transient network error must not become a synthetic logout.
 */
export function useAuthSession(onRecovery?: () => void) {
  const [state, setState] = useState<AuthState>({ session: null, ready: false, error: '' });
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
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        setAssurance((current) => current?.key === key && current.retryable ? undefined : current);
        setAttempt((value) => value + 1);
      }
    };
    window.addEventListener('online', retryWhenConnected);
    document.addEventListener('visibilitychange', retryWhenConnected);
    return () => {
      active = false;
      window.removeEventListener('online', retryWhenConnected);
      document.removeEventListener('visibilitychange', retryWhenConnected);
    };
  }, [token, key, attempt]);

  useEffect(() => {
    let active = true;
    let authChanged = false;
    let restoreInFlight = false;
    let restoreRequested = false;

    const accept = (session: Session | null | undefined, error = '') => {
      if (active) setState({ session: session?.user?.id ? session : null, ready: true, error });
    };

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') onRecovery?.();
      // Do not let an unauthenticated INITIAL_SESSION hide a callback error.
      // Real auth transitions (including revoked SIGNED_OUT) win over a delayed
      // getSession() result and cannot be resurrected by it.
      if (event !== 'INITIAL_SESSION' || session?.user?.id) {
        authChanged = true;
        accept(session);
      }
    });

    const restore = async () => {
      if (!active || authChanged) return;
      if (restoreInFlight) {
        restoreRequested = true;
        return;
      }
      restoreInFlight = true;
      try {
        const result = await withTimeout(
          Promise.resolve().then(() => supabase.auth.getSession()),
          15000,
          'Restoring your workspace',
        );
        if (!authChanged) {
          // getSession() reads Supabase's persistent storage and refreshes an
          // expired access token with the saved refresh token when possible.
          if (result.error && hasPersistedAuthSession() && isTransientAuthError(result.error)) {
            // Supabase returns network failures in { error } as well as throwing
            // them. Do not turn either form into SIGNED_OUT.
            setState((current) => ({ session: current.session, ready: false, error: '' }));
          } else {
            accept(result.error ? null : result.data?.session, result.error?.message || '');
          }
        }
      } catch (error) {
        if (!authChanged) {
          const storedSessionExists = hasPersistedAuthSession();
          if (storedSessionExists && isTransientAuthError(error)) {
            // Keep the restore screen up. Never clear a recoverable token or
            // show login merely because the browser is temporarily offline.
            setState((current) => ({ session: current.session, ready: false, error: '' }));
          } else {
            accept(null, messageOf(error, 'Your session could not be restored. Please sign in again.'));
          }
        }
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
      if (document.visibilityState === 'visible') void restore();
    };
    window.addEventListener('online', retryWhenConnected);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      window.removeEventListener('online', retryWhenConnected);
      document.removeEventListener('visibilitychange', onVisibility);
      data.subscription.unsubscribe();
    };
  }, [onRecovery]);

  const checked = !token || (assurance?.key === key && !assurance.retryable);
  const mfa = token && checked && assurance?.required ? { error: assurance.error } : null;
  return {
    ...state,
    session: checked && !mfa ? state.session : null,
    ready: state.ready && checked && !mfa,
    mfa,
    retryMfa: () => { setAssurance(undefined); setAttempt((value) => value + 1); },
  };
}
