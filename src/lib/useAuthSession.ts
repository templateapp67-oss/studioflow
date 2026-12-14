import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { hasPersistedAuthSession } from './authStorage';
import { messageOf, withTimeout } from './asyncDeadline';

type AuthState = { session: Session | null; ready: boolean; error: string };
type AssuranceState = { key: string; required: boolean; error: string; retryable?: boolean };

// React StrictMode can mount, clean up and remount this hook during startup.
// Share the in-flight read so those mounts never race separate refresh checks.
type SessionCheckResult = Awaited<ReturnType<typeof supabase.auth.getSession>>;
let sessionCheckInFlight: Promise<SessionCheckResult> | null = null;
function getSessionOnce(): Promise<SessionCheckResult> {
  if (!sessionCheckInFlight) {
    const request = Promise.resolve().then(() => supabase.auth.getSession());
    sessionCheckInFlight = request.finally(() => {
      sessionCheckInFlight = null;
    });
  }
  return sessionCheckInFlight;
}

// Keep an already-checked UI mounted during a routine token refresh. The
// server independently validates the signed token and current factor state.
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

/**
 * Supabase owns browser-session persistence, refresh-token rotation and
 * cross-tab propagation. This hook waits for the SDK to restore/validate the
 * session. A transient network error must not become a synthetic logout.
 */
function isDefinitiveSessionFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as { code?: unknown; message?: unknown };
  const code = typeof value.code === 'string' ? value.code.toLowerCase() : '';
  const message = typeof value.message === 'string' ? value.message.toLowerCase() : '';
  return ['refresh_token_not_found', 'invalid_refresh_token', 'session_not_found'].includes(code)
    || message.includes('invalid refresh token')
    || message.includes('refresh token not found')
    || message.includes('refresh token revoked')
    || message.includes('session has been revoked')
    // A failed PKCE/OAuth code exchange is a completed auth callback error,
    // not a network timeout that should hold the app on the restore screen.
    || code.startsWith('authpkce')
    || message.includes('unable to exchange external code');
}

/** Auth callbacks stay synchronous; profile/database work runs in separate effects. */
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
      if (active) setState({ session: session?.user?.id ? session : null, ready: true, error });
    };

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') onRecovery?.();
      // INITIAL_SESSION is only a storage notification. The restore path below
      // verifies it with getUser() before exposing an authenticated workspace.
      if (event === 'INITIAL_SESSION') return;
      // Real auth transitions (including revoked SIGNED_OUT) win over slower
      // startup verification and cannot be resurrected by an older request.
      authChanged = true;
      accept(session);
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
          if (result.error) {
            const storedSessionExists = hasPersistedAuthSession();
            if (storedSessionExists && isTransientAuthError(result.error)) {
              // Supabase returns network failures in { error } as well as throwing
              // them. Keep a recoverable session pending until refresh is possible.
              setState((current) => ({ session: current.session, ready: false, error: '' }));
            } else {
              if (storedSessionExists) await supabase.auth.signOut({ scope: 'local' });
              if (!authChanged) accept(null, result.error.message || '');
            }
          } else if (result.data?.session?.user?.id) {
            const candidateSession = result.data.session;
            const verification = await withTimeout(
              Promise.resolve().then(() => supabase.auth.getUser(candidateSession.access_token)),
              12000,
              'Verifying your account',
            );
            if (!authChanged) {
              if (!verification.error && verification.data?.user?.id === candidateSession.user.id) {
                accept(candidateSession);
              } else if (verification.error && isTransientAuthError(verification.error)) {
                const stillUnexpired = Number(candidateSession.expires_at || 0) > Math.floor(Date.now() / 1000);
                if (hasPersistedAuthSession() && stillUnexpired) {
                  // An unexpired signed token may continue to serve cached work
                  // offline; online backend access remains subject to server RLS.
                  accept(candidateSession);
                } else {
                  setState((current) => ({ session: current.session, ready: false, error: '' }));
                }
              } else {
                // A server-rejected access token is revoked/invalid. Remove only
                // this browser's stored session; do not revoke other devices.
                await supabase.auth.signOut({ scope: 'local' });
                if (!authChanged) accept(null, 'Your session is no longer valid. Please sign in again.');
              }
            }
          } else {
            accept(null, '');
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
  }, [onRecovery]);

  const checked = !token || (assurance?.key === key && !assurance.retryable);
      // Do not let an unauthenticated INITIAL_SESSION event win the race
      // against getSession() / URL callback processing. A real SIGNED_OUT,
      // TOKEN_REFRESHED or authenticated event is authoritative.
      if (event !== 'INITIAL_SESSION' || session?.user?.id) {
        authChanged = true;
        accept(session);
      }
    });

    void withTimeout(getSessionOnce(), 15000, 'Restoring your workspace')
      .then(({data: sessionData, error}) => {
        if (!active || authChanged) return;
        if (error) {
          // Supabase clears/announces definitively invalid refresh tokens. Treat
          // those as a real revocation, but never convert a network failure into
          // a logout. Keep an already-open workspace mounted while retrying.
          const message = messageOf(error, 'Your session could not be restored. Check your connection and retry.');
          if (isDefinitiveSessionFailure(error)) {
            accept(null, message);
          } else {
            setState(previous => ({
              session: previous.session,
              ready: previous.ready && Boolean(previous.session),
              error: message,
            }));
          }
          return;
        }
        accept(sessionData?.session);
      })
      .catch(error => {
        if (!active || authChanged) return;
        // Never clear a persisted session because an initial read timed out.
        setState(previous => ({
          session: previous.session,
          ready: previous.ready && Boolean(previous.session),
          error: messageOf(error, 'Your session could not be restored. Check your connection and retry.'),
        }));
      });

    const retryWhenOnline = () => setAttempt(value => value + 1);
    if (typeof window !== 'undefined') window.addEventListener('online', retryWhenOnline);
    return () => {
      active = false;
      data.subscription.unsubscribe();
      if (typeof window !== 'undefined') window.removeEventListener('online', retryWhenOnline);
    };
  }, [onRecovery, attempt]);

  const checked = !token || assurance?.key === key;
  const mfa = token && checked && assurance?.required ? { error: assurance.error } : null;
  return {
    ...state,
    session: checked && !mfa ? state.session : null,
    ready: state.ready && checked && !mfa,
    mfa,
    retryMfa: () => { setAssurance(undefined); setAttempt((value) => value + 1); },
    retryMfa: () => { setAssurance(undefined); setAttempt(value => value + 1); },
    retrySession: () => {
      setState(previous => ({...previous, error: ''}));
      setAttempt(value => value + 1);
    },
  };
}
