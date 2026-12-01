import { useEffect } from 'react';
import { useAuthSession } from '../../lib/useAuthSession';
import { SecurityCenterEntry } from './SecurityCenterEntry';

const shell = 'mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:py-14';

/**
 * Owner/admin Security Center shell.
 *
 * The route owns session and assurance checks only; the entry component owns the
 * capability probe and the API contract. Every state is actionable: a missing
 * session links to sign-in, an unfinished second factor links to the account
 * security screen, and a failed capability probe offers the deployment reason.
 */
export function StudioFlowSecurityCenterRoute({ mode }: { mode: 'admin' | 'owner' }) {
  const { session, ready, mfa, error } = useAuthSession();

  useEffect(() => {
    const previous = document.title;
    document.title = mode === 'owner' ? 'Salon Security Center · NEXORA' : 'NEXORA Security Center';
    document.querySelector('meta[name="robots"]')?.setAttribute('content', 'noindex,nofollow');
    return () => { document.title = previous; };
  }, [mode]);

  if (mfa) {
    return <main className={shell}>
      <h1 className="text-2xl font-bold text-slate-900">Two-step verification required</h1>
      <p className="mt-2 text-sm text-slate-700">
        The Security Center requires a session that has completed a second factor. Finish verification, then return to this page.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <a href="/login?security=1" className="inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">
          Complete two-step verification
        </a>
        <a href="/owner" className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-900">
          Back to workspace
        </a>
      </div>
    </main>;
  }

  if (error) {
    return <main className={shell}>
      <h1 className="text-2xl font-bold text-slate-900">Session could not be verified</h1>
      <p className="mt-2 text-sm text-slate-700" role="alert">{error}</p>
      <a href="/login" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">
        Sign in again
      </a>
    </main>;
  }

  if (!ready) return <main className={shell}><p role="status" className="text-sm text-slate-600">Checking session…</p></main>;

  if (!session) {
    return <main className={shell}>
      <h1 className="text-2xl font-bold text-slate-900">Sign in to use the Security Center</h1>
      <p className="mt-2 text-sm text-slate-700">Domain verification and DNS posture controls are tied to your salon account.</p>
      <a href="/login" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">
        Sign in to continue
      </a>
    </main>;
  }

  return <main className={shell}>
    <SecurityCenterEntry key={session.user.id} mode={mode} userId={session.user.id}
      accessToken={session.access_token} />
  </main>;
}
