import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { messageOf, withTimeout } from './asyncDeadline';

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
  const [state, setState] = useState<{session: Session | null; ready: boolean; error: string}>({session: null, ready: false, error: ''});
  const [assurance, setAssurance] = useState<{ key: string; required: boolean; error: string }>();
  const [attempt, setAttempt] = useState(0);
  const token = state.session?.access_token;
  const key = token ? assuranceKey(token) : '';

  useEffect(() => {
    if (!token) return;
    let active = true;
    void withTimeout(Promise.resolve().then(async (): Promise<{ required: boolean; error: string | null }> => {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel(token);
      if (error) return { required: true, error: 'Could not check two-step verification. Try again.' };
      let required = data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
      if (required) {
        // A recently consumed recovery code opens a short re-enrolment window;
        // ask the server (it reads service-role-only state at AAL1) whether it
        // is open before insisting on the authenticator.
        try {
          const response = await fetch('/api/account/recovery-codes/active', { headers: { authorization: `Bearer ${token}` } });
          const body = await response.json().catch(() => null);
          if (body && body.active === true) required = false;
        } catch { /* recovery probe unavailable → keep the MFA requirement */ }
      }
      return { required, error: null };
    }), 10000, 'Checking two-step verification')
      .then(({ required, error }) => {
        if (!active) return;
        setAssurance({ key, required, error: error ?? '' });
      })
      .catch(() => {
        if (active) setAssurance({ key, required: true, error: 'Could not check two-step verification. Try again.' });
      });
    return () => { active = false; };
  }, [token, key, attempt]);

  useEffect(() => {
    let active = true;
    let authChanged = false;
    const accept = (session: Session | null | undefined, error = '') => {
      if (active) setState({session: session?.user?.id ? session : null, ready: true, error});
    };
    const {data} = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') onRecovery?.();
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
    retryMfa: () => { setAssurance(undefined); setAttempt(value => value + 1); },
    retrySession: () => {
      setState(previous => ({...previous, error: ''}));
      setAttempt(value => value + 1);
    },
  };
}
