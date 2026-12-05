import { useCallback, useEffect, useState, type FormEvent } from 'react';

export type Credentials = { getAccessToken: () => Promise<string | undefined> };
type Domain = { id: string; hostname: string; state: string; verified_until?: string; running?: number };
type Scope = { id: string; domain_id: string; valid_until: string; revoked_at?: string };
type Job = { id: string; scope_id: string; state: string };
type Snapshot = { domains: Domain[]; scopes: Scope[]; jobs: Job[] };
type Challenge = { id: string; record: string; value: string; expires_at: string };
const emptySnapshot: Snapshot = { domains: [], scopes: [], jobs: [] };

/** Error codes the API contract can return, with the action each one implies. */
const messages: Record<string, string> = {
  not_found: 'This action is unavailable for your account or its current scope.',
  forbidden: 'This action needs an authorized role and two-step verification.',
  authentication_required: 'Your session expired. Sign in again to continue.',
  rate_limited: 'The request limit has been reached. Wait a moment before retrying.',
  rate_limit_unavailable: 'The request limiter is temporarily unavailable. Try again in a moment.',
  proof_missing: 'The requested DNS TXT record was not found.',
  hostname_unavailable: 'This hostname cannot be verified with this claim.',
  revoke_before_renewal: 'Revoke the current verification before requesting a new record.',
  unavailable: 'The Security Center is temporarily unavailable. Retry in a moment.',
  case_changed: 'The case changed. Reload before updating.',
  case_exists: 'That case reference is already in use.',
  invalid_transition: 'The case cannot move to that state with this account.',
  disabled: 'The Security Center is turned off for this deployment (SECURITY_CENTER_ENABLED=false).',
  not_provisioned: 'The Security Center database functions are not installed on this project yet.',
  not_configured: 'The Security Center has no Supabase project identity configured.',
  dns_unconfigured: 'DNS re-verification needs the restricted writer connection and an approved resolver list.',
  json_required: 'The request was rejected because it was not JSON.',
  method_not_allowed: 'That request method is not supported.',
  payload_too_large: 'The request was too large.',
};

export type SecurityCapabilities = {
  salon_owner: boolean;
  salon_admin: boolean;
  platform_read: boolean;
  platform_write: boolean;
  platform_approve: boolean;
  /** Deployment can run DNS re-verification jobs (writer login + resolvers). */
  dns_checks?: boolean;
  pentagi?: { enabled: boolean; autonomous: boolean };
};

export class SecurityApiError extends Error {
  code: string;
  status: number;
  retryable: boolean;
  constructor(code: string, status: number, retryable = false) {
    super(messages[code] ?? messages.unavailable);
    this.name = 'SecurityApiError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

export function messageForSecurityError(error: unknown): string {
  if (error instanceof SecurityApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return messages.unavailable;
}

export function useSecurityApi(getAccessToken: Credentials['getAccessToken']) {
  return useCallback(async <T,>(action: string, fields = {}, download = false): Promise<T> => {
    const token = await getAccessToken();
    if (!token) throw new SecurityApiError('authentication_required', 401, false);
    let response: Response;
    try {
      response = await fetch('/api/security-center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        cache: 'no-store',
        body: JSON.stringify({ action, ...fields }),
      });
    } catch {
      throw new SecurityApiError('unavailable', 0, true);
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const code = typeof data?.error === 'string' ? data.error : 'unavailable';
      // A 404 from the proxy (not from the API contract) means the route is not
      // deployed at all; report it as a deployment problem, not as a denial.
      const mapped = response.status === 404 && !messages[code] ? 'disabled' : code;
      throw new SecurityApiError(mapped, response.status, data?.retryable === true);
    }
    if (download) {
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      const attachment = response.headers.get('Content-Disposition')?.match(/filename="([a-z0-9.-]+)"/i);
      link.download = attachment?.[1] ?? 'nexora-report.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return undefined as T;
    }
    return response.json();
  }, [getAccessToken]);
}

export function useAction() {
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (task: () => Promise<void>, success = '') => {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await task();
      setStatus(success);
    } catch (failure) {
      setError(messageForSecurityError(failure));
    } finally {
      setBusy(false);
    }
  }, []);
  return { run, error, status, busy };
}

/** One retry for transient failures; never retries a denial or a config error. */
export async function probeCapabilities(
  api: ReturnType<typeof useSecurityApi>,
): Promise<SecurityCapabilities> {
  try {
    return await api<SecurityCapabilities>('capabilities');
  } catch (error) {
    if (error instanceof SecurityApiError && error.retryable) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return api<SecurityCapabilities>('capabilities');
    }
    throw error;
  }
}

function StatusLine({ busy, status, error }: { busy: boolean; status: string; error: string }) {
  return (
    <>
      <p role="status" aria-live="polite" className="text-sm text-slate-600">{busy ? 'Working…' : status}</p>
      {error && <p role="alert" className="mt-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-900">{error}</p>}
    </>
  );
}

export function OwnerSecurityCenter({ getAccessToken, dnsChecks = true }: Credentials & { dnsChecks?: boolean }) {
  const api = useSecurityApi(getAccessToken);
  const { run, error, status, busy } = useAction();
  const [snapshot, setSnapshot] = useState(emptySnapshot);
  const [host, setHost] = useState('');
  const [challenge, setChallenge] = useState<Challenge>();
  const [alerts, setAlerts] = useState<DnsAlert[]>([]);
  const refresh = useCallback(async () => {
    const [owned, inbox] = await Promise.all([api<Snapshot>('list'), api<DnsAlert[]>('dns_alerts')]);
    setSnapshot(owned);
    setAlerts(inbox);
  }, [api]);

  useEffect(() => { void run(refresh); }, [refresh, run]);

  function claim(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      setChallenge(await api<Challenge>('claim', { hostname: host }));
      await refresh();
    });
  }

  async function domainAction(action: string, id: string) {
    await api(action, { id });
    if (challenge?.id === id) setChallenge(undefined);
    await refresh();
  }

  return <section aria-label="Salon Security Center" className="space-y-6">
    <div>
      <h2 className="text-xl font-bold text-slate-900">Salon Security Center</h2>
      <p className="mt-1 text-sm text-slate-600">
        Verify the domain that points at your salon website and review DNS re-verification history for your own account only.
      </p>
      <StatusLine busy={busy} status={status} error={error} />
      {!dnsChecks && (
        <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          You can add and verify domains. Automated DNS re-verification is not configured for this deployment yet.
        </p>
      )}
    </div>
    <fieldset disabled={busy} className="space-y-4">
      <legend className="text-base font-semibold text-slate-900">Domains and DNS posture</legend>
      <form onSubmit={claim} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">Hostname
          <input required value={host} maxLength={253} onChange={event => setHost(event.target.value)}
            placeholder="www.your-salon.in" className="min-h-11 rounded-xl border border-slate-300 px-3 text-base" />
        </label>
        <button className="min-h-11 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">Add domain</button>
      </form>
      {challenge && <section aria-label="DNS proof instructions" className="rounded-xl border border-slate-300 bg-slate-50 p-4 text-sm">
        <p>Add a TXT record with host <code className="rounded bg-white px-1 py-0.5">{challenge.record}</code></p>
        <p className="mt-1">TXT value <code className="break-all rounded bg-white px-1 py-0.5">{challenge.value}</code></p>
        <p className="mt-1">Expires <time dateTime={challenge.expires_at}>{new Date(challenge.expires_at).toLocaleString()}</time></p>
      </section>}
      <button type="button" onClick={() => void run(refresh)} className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-900">Refresh</button>
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
        {snapshot.domains.length === 0 && <li className="px-4 py-3 text-sm text-slate-600">No domains added yet.</li>}
        {snapshot.domains.map(domain => <li key={domain.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
          <strong>{domain.hostname}</strong> <span className="text-slate-600">{domain.state}</span>
          {domain.state === 'pending' && <button type="button"
            className="min-h-11 rounded-xl border border-slate-300 px-3 font-semibold text-slate-900"
            onClick={() => void run(() => domainAction('verify', domain.id), 'Domain verified.')}>Verify TXT</button>}
          {domain.state !== 'revoked' && <button type="button"
            className="min-h-11 rounded-xl border border-slate-300 px-3 font-semibold text-slate-900"
            onClick={() => void run(() => domainAction('revoke', domain.id), 'Domain revoked.')}>Revoke domain</button>}
          {domain.state === 'verified' && dnsChecks && snapshot.scopes.filter(scope => scope.domain_id === domain.id &&
            !scope.revoked_at && Date.parse(scope.valid_until) > Date.now()).slice(0, 1).map(scope =>
            <button key={scope.id} type="button"
              className="min-h-11 rounded-xl bg-slate-900 px-3 font-semibold text-white"
              onClick={() => void run(async () => {
                await api('request', { id: scope.id, request_key: crypto.randomUUID() });
                await refresh();
              }, 'DNS posture request recorded.')}>Request DNS check</button>)}
        </li>)}
      </ul>
    </fieldset>
    <fieldset disabled={busy}>
      <legend className="text-base font-semibold text-slate-900">DNS re-verification alerts</legend>
      <DnsAlertList rows={alerts} onAcknowledge={row => void run(async () => {
        await api('dns_ack', { id: row.domain_id, kind: row.kind });
        await refresh();
      })} />
    </fieldset>
    <fieldset disabled={busy}>
      <legend className="text-base font-semibold text-slate-900">Check history</legend>
      <ul className="space-y-2">
        {snapshot.jobs.length === 0 && <li className="text-sm text-slate-600">No checks recorded yet.</li>}
        {snapshot.jobs.map(job => <li key={job.id} className="flex flex-wrap items-center gap-2 text-sm">
          <code className="text-xs">{job.id}</code> <span className="text-slate-600">{job.state}</span>
          {job.state === 'running' && <button type="button" className="min-h-11 rounded-xl border border-slate-300 px-3 font-semibold"
            onClick={() => void run(async () => {
              const result = await api<Job>('cancel', { id: job.id });
              await refresh();
              if (result.state !== 'cancelled') throw new Error('The check already ended: ' + result.state);
            }, 'Cancellation recorded.')}>Cancel</button>}
          {job.state === 'completed' && <ReportButtons onDownload={format => void run(async () => {
            await api('report', { id: job.id, format }, true);
          })} />}
        </li>)}
      </ul>
    </fieldset>
  </section>;
}

export function AdminSecurityCenter({ getAccessToken }: Credentials) {
  const api = useSecurityApi(getAccessToken);
  const { run, error, status, busy } = useAction();
  const [ticket, setTicket] = useState('');
  const [id, setId] = useState('');
  const [domains, setDomains] = useState<Domain[]>([]);
  const [audit, setAudit] = useState<{ id: number; action: string; created_at: string }[]>([]);
  const [confirmStop, setConfirmStop] = useState(false);
  const [alerts, setAlerts] = useState<DnsAlert[]>([]);

  return <section aria-label="Admin Security Center" className="space-y-4">
    <h2 className="text-xl font-bold text-slate-900">NEXORA Security Center</h2>
    <StatusLine busy={busy} status={status} error={error} />
    <fieldset disabled={busy} className="space-y-3">
      <legend className="text-base font-semibold text-slate-900">Admin operations</legend>
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">Case reference
        <input value={ticket} maxLength={64} onChange={event => setTicket(event.target.value)}
          className="min-h-11 rounded-xl border border-slate-300 px-3 text-base" /></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold"
          onClick={() => void run(async () => setDomains(await api<Domain[]>('inventory', { ticket })))}>
          Load domain inventory
        </button>
        <button type="button" className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold"
          onClick={() => void run(async () => setAudit(await api<typeof audit>('audit', { ticket })))}>
          Load audit activity
        </button>
        <button type="button" className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold"
          onClick={() => void run(async () => setAlerts(await api<DnsAlert[]>('dns_admin_alerts', { ticket })))}>
          Load DNS alerts
        </button>
      </div>
      <DnsAlertList rows={alerts} />
      <ul>{domains.map(domain => <li key={domain.id}>
        {domain.hostname} · {domain.state} · {domain.running ?? 0} active tenant checks
        {domain.state === 'verified' && <button type="button" onClick={() => void run(async () => {
          await api('approve', { id: domain.id, ticket });
        }, 'DNS posture scope approved.')}>Approve DNS scope</button>}
      </li>)}</ul>
      <label>Job ID <input value={id} onChange={event => setId(event.target.value)} /></label>
      <button type="button" onClick={() => void run(async () => { const result = await api<Job>('admin_cancel', { id, ticket });
        if (result.state !== 'cancelled') throw new Error('The check already ended: ' + result.state); },
        'Cancellation recorded.')}>Cancel job</button>
      <ReportButtons onDownload={format => void run(async () => { await api('admin_report', { id, ticket, format }, true); })} />
      <label><input type="checkbox" checked={confirmStop} onChange={event => setConfirmStop(event.target.checked)} />
        Confirm emergency stop</label>
      <button type="button" disabled={!confirmStop} onClick={() => void run(async () => {
        await api('stop', { ticket, stopped: true });
        setConfirmStop(false);
      }, 'New DNS checks are paused.')}>Stop checks</button>
      <ul>{audit.map(event => <li key={event.id}>{event.action} · {new Date(event.created_at).toLocaleString()}</li>)}</ul>
    </fieldset>
  </section>;
}

export type ReportFormat = 'json' | 'pdf';

export function ReportButtons({ onDownload }: { onDownload: (format: ReportFormat) => void }) {
  return <span className="inline-flex flex-wrap gap-2">
    <button type="button" className="min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-semibold" onClick={() => onDownload('pdf')}>Download PDF</button>
    <button type="button" className="min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-semibold" onClick={() => onDownload('json')}>Download JSON</button>
  </span>;
}

type DnsAlert = { domain_id: string; kind: 'renew_soon' | 'proof_missing' | 'delegation_changed' |
  'resolver_unavailable' | 'expired'; hostname: string; created_at: string; acknowledged_at?: string };
const alertText: Record<DnsAlert['kind'],string> = {
  renew_soon: 'Verification expires within seven days. Plan a fresh TXT verification.',
  proof_missing: 'The verification record is missing. Re-verify to request a new approval.',
  delegation_changed: 'The approved zone name servers changed. Re-verify the domain.',
  resolver_unavailable: 'The DNS resolver did not return a usable answer. The monitor will retry.',
  expired: 'Verification expired. Create a new TXT challenge.',
};

function DnsAlertList({ rows, onAcknowledge }: { rows: DnsAlert[]; onAcknowledge?: (row: DnsAlert) => void }) {
  if (!rows.length) return <p className="text-sm text-slate-600">No DNS alerts loaded.</p>;
  return <ul>{rows.map(row => <li key={row.domain_id + row.kind}>
    <strong>{row.hostname}</strong> · {alertText[row.kind]}
    {' '}<time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString()}</time>
    {row.acknowledged_at ? ' · Acknowledged' : onAcknowledge && <button type="button"
      onClick={() => onAcknowledge(row)}>Acknowledge</button>}
  </li>)}</ul>;
}
