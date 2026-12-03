import { useCallback, useEffect, useState } from 'react';
import {
  AdminSecurityCenter,
  OwnerSecurityCenter,
  SecurityApiError,
  messageForSecurityError,
  probeCapabilities,
  useSecurityApi,
  type SecurityCapabilities,
} from './SecurityCenter';
import { PlatformSecurityCases } from './PlatformSecurityCases';

type DeploymentStatus = {
  enabled?: boolean;
  configured?: boolean;
  dns_checks?: boolean;
  pentagi?: { enabled: boolean; autonomous: boolean };
  reason?: string | null;
};

type Probe =
  | { state: 'checking' }
  | { state: 'ready'; permissions: SecurityCapabilities }
  | { state: 'denied'; code: string; message: string; retryable: boolean };

/**
 * Reads the credential-free configuration probe. It never throws: a missing or
 * failing endpoint only means "unknown", and the UI keeps its generic guidance.
 */
async function readDeploymentStatus(): Promise<DeploymentStatus | null> {
  try {
    const response = await fetch('/api/security-center', { headers: { accept: 'application/json' }, cache: 'no-store' });
    if (!response.ok) return null;
    const body = await response.json();
    return body && typeof body === 'object' ? (body as DeploymentStatus) : null;
  } catch {
    return null;
  }
}

function guidanceFor(code: string, deployment: DeploymentStatus | null): { title: string; detail: string; action: 'retry' | 'signin' | 'none' } {
  switch (code) {
    case 'authentication_required':
      return {
        title: 'Your session needs to be refreshed',
        detail: 'Sign in again with the salon owner account that has two-step verification enabled.',
        action: 'signin',
      };
    case 'disabled':
      return {
        title: 'The Security Center is turned off for this deployment',
        detail: 'Set SECURITY_CENTER_ENABLED to "auto" (or "true") and redeploy. The center is otherwise enabled automatically whenever the Supabase project identity is configured.',
        action: 'none',
      };
    case 'not_provisioned':
      return {
        title: 'The Security Center database functions are missing',
        detail: 'Apply the studioflow_security migrations to this Supabase project, then retry.',
        action: 'retry',
      };
    case 'not_configured':
      return {
        title: 'No Supabase project identity is configured',
        detail: 'Set SUPABASE_URL (or SECURITY_CENTER_SUPABASE_URL) and the publishable key for this deployment.',
        action: 'none',
      };
    case 'forbidden':
      return {
        title: 'This account has no Security Center role',
        detail: 'Owner access needs a published salon website and two-step verification. Admin access needs an unexpired Security Center grant.',
        action: 'none',
      };
    default:
      return {
        title: 'The Security Center could not be reached',
        detail: deployment?.enabled === false
          ? 'The endpoint reports that it is disabled for this deployment.'
          : 'This is usually a temporary outage. Retry, and if it persists check /api/security-center on the deployment.',
        action: 'retry',
      };
  }
}

export function SecurityCenterEntry({ mode, accessToken, userId }: {
  mode: 'owner' | 'admin'; accessToken: string; userId: string;
}) {
  const getAccessToken = useCallback(async () => accessToken, [accessToken]);
  const api = useSecurityApi(getAccessToken);
  const [probe, setProbe] = useState<Probe>({ state: 'checking' });
  const [deployment, setDeployment] = useState<DeploymentStatus | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setProbe({ state: 'checking' });
    void (async () => {
      try {
        const permissions = await probeCapabilities(api);
        if (active) setProbe({ state: 'ready', permissions });
      } catch (error) {
        const status = await readDeploymentStatus();
        if (!active) return;
        setDeployment(status);
        const code = error instanceof SecurityApiError ? error.code : 'unavailable';
        setProbe({
          state: 'denied',
          code,
          message: messageForSecurityError(error),
          retryable: error instanceof SecurityApiError && error.retryable,
        });
      }
    })();
    return () => { active = false; };
  }, [api, accessToken, attempt]);

  if (probe.state === 'checking') {
    return <p role="status" className="text-sm text-slate-600">Checking Security Center access…</p>;
  }

  if (probe.state === 'denied') {
    const guidance = guidanceFor(probe.code, deployment);
    return <section aria-live="polite" className="max-w-2xl space-y-3 rounded-xl border border-slate-300 bg-white p-5">
      <h2 className="text-lg font-bold text-slate-900">{guidance.title}</h2>
      <p className="text-sm text-slate-700">{guidance.detail}</p>
      <p className="text-sm text-slate-600">{probe.message}</p>
      <div className="flex flex-wrap gap-2">
        {(guidance.action === 'retry' || probe.retryable) && (
          <button type="button" onClick={() => setAttempt((value) => value + 1)}
            className="min-h-11 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">
            Retry
          </button>
        )}
        {guidance.action === 'signin' && (
          <a href="/login" className="inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">
            Sign in again
          </a>
        )}
        <a href="/" className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-900">
          Back to NEXORA
        </a>
      </div>
      <p className="text-xs text-slate-500">
        Deployment check: {deployment
          ? `${deployment.enabled ? 'endpoint on' : 'endpoint off'} · ${deployment.configured ? 'project configured' : 'project not configured'} · DNS checks ${deployment.dns_checks ? 'ready' : 'not configured'}`
          : 'configuration probe unavailable'}
      </p>
    </section>;
  }

  const permissions = probe.permissions;
  if (mode === 'owner') {
    if (!permissions.salon_owner) {
      return <section className="max-w-2xl space-y-2 rounded-xl border border-slate-300 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Owner enrolment is required</h2>
        <p className="text-sm text-slate-700">
          The Salon Security Center is available to the owner of a published salon website who has completed two-step
          verification for this session.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href="/login?security=1" className="inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">
            Set up two-step verification
          </a>
          <a href="/" className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-900">
            Back to NEXORA
          </a>
        </div>
      </section>;
    }
    return <OwnerSecurityCenter key={userId} getAccessToken={getAccessToken} dnsChecks={permissions.dns_checks !== false} />;
  }

  const hasPlatform = permissions.platform_read || permissions.platform_write;
  if (!hasPlatform && !permissions.salon_admin) {
    return <section className="max-w-2xl space-y-2 rounded-xl border border-slate-300 bg-white p-5">
      <h2 className="text-lg font-bold text-slate-900">A Security Center admin grant is required</h2>
      <p className="text-sm text-slate-700">
        Admin tooling is limited to accounts with an unexpired Security Center grant: inventory, approve, cancel, report or
        stop. The grant is checked on every request and again inside the database.
      </p>
      <a href="/" className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-900">
        Back to NEXORA
      </a>
    </section>;
  }

  return <div key={userId} className="space-y-8">
    {permissions.pentagi && (
      <p className="text-xs text-slate-500">
        Pentagi autonomous assessments: {permissions.pentagi.enabled ? 'enabled' : 'not enabled'} · execution is never
        started by this screen.
      </p>
    )}
    {permissions.salon_admin && <AdminSecurityCenter getAccessToken={getAccessToken} />}
    {hasPlatform && <PlatformSecurityCases getAccessToken={getAccessToken} canRead={permissions.platform_read}
      canWrite={permissions.platform_write} canApprove={permissions.platform_approve} />}
  </div>;
}
