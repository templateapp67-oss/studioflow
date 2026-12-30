// Server-only transport for a dedicated Nexora new-registration OpenWA app.
// Never import into the browser or forward raw provider messages to clients.
// Caller must reserve a durable registration challenge before send and atomically
// consume a successful verification. This module does not authorize an account.
type GatewayConfig = { origin: string; slug: string; apiKey: string; timeoutMs?: number };
type GatewayErrorCode = 'invalid_input' | 'configuration' | 'rate_limited' | 'not_verified' | 'unavailable';
export class RegistrationGatewayError extends Error {
  readonly code: GatewayErrorCode;
  constructor(code: GatewayErrorCode) { super(code); this.name = 'RegistrationGatewayError'; this.code = code; }
}

export function registrationPhone(value: string): string {
  if (typeof value !== 'string') throw new RegistrationGatewayError('invalid_input');
  const digits = value.trim().replace(/^\+/, '');
  const phone = /^[6-9]\d{9}$/.test(digits) ? '91' + digits : digits;
  if (!/^91[6-9]\d{9}$/.test(phone)) throw new RegistrationGatewayError('invalid_input');
  return phone;
}

export function createRegistrationGateway(config: GatewayConfig, fetcher: typeof fetch = fetch) {
  let origin: URL;
  try { origin = new URL(config.origin); } catch { throw new RegistrationGatewayError('configuration'); }
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
      !/^[a-z0-9][a-z0-9-]{1,79}$/.test(config.slug) || !/^wa_live_[a-zA-Z0-9_-]{16,}$/.test(config.apiKey)) {
    throw new RegistrationGatewayError('configuration');
  }
  const timeout = config.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 30_000) throw new RegistrationGatewayError('configuration');
  const base = origin.origin;
  const slug = config.slug;
  // Copy secret once from trusted server configuration, never from request data.
  const key = config.apiKey;
  async function request(path: string, body?: Record<string, string>): Promise<{ status: number; data: Record<string, unknown> }> {
    try {
      const response = await fetcher(base + path, {
        method: body ? 'POST' : 'GET',
        headers: body ? {'Content-Type':'application/json','x-api-key':key} : {},
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(timeout),
      });
      const data: unknown = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid response');
      return {status: response.status, data: data as Record<string, unknown>};
    } catch {
      throw new RegistrationGatewayError('unavailable');
    }
  }
  async function ensureReady() {
    const h = await request('/health');
    if (h.status !== 200 || h.data.ok !== true || h.data.service !== 'openwa-otp' ||
        h.data.provider !== 'baileys' || h.data.whatsappReady !== true || typeof h.data.activeSenders !== 'number' || !Number.isSafeInteger(h.data.activeSenders) ||
        h.data.activeSenders < 1) throw new RegistrationGatewayError('unavailable');
  }
  return {
    async send(phoneValue: string): Promise<{ expiresIn: number }> {
      const phone = registrationPhone(phoneValue);
      await ensureReady();
      const r = await request('/api/v1/apps/' + slug + '/send-otp', {phone});
      if (r.status === 429) throw new RegistrationGatewayError('rate_limited');
      const expiresIn = r.data.expiresIn;
      if (r.status !== 200 || r.data.ok !== true || r.data.app !== slug ||
          typeof r.data.messageId !== 'string' || !r.data.messageId ||
          expiresIn !== 300)
        throw new RegistrationGatewayError('unavailable');
      // No phone, message ID, provider message or raw OTP leaves this adapter.
      return {expiresIn};
    },
    async verify(phoneValue: string, otp: string): Promise<void> {
      const phone = registrationPhone(phoneValue);
      if (typeof otp !== 'string' || !/^\d{6}$/.test(otp)) throw new RegistrationGatewayError('invalid_input');
      await ensureReady();
      const r = await request('/api/v1/apps/' + slug + '/verify-otp', {phone, otp});
      if (r.status === 429) throw new RegistrationGatewayError('rate_limited');
      if ([400, 404, 410, 422].includes(r.status) && r.data.verified === false) throw new RegistrationGatewayError('not_verified');
      if (r.status !== 200 || r.data.ok !== true || r.data.verified !== true || r.data.app !== slug)
        throw new RegistrationGatewayError('unavailable');
    },
  };
}
