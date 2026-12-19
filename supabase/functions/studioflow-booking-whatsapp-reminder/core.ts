export type BookingReminderTemplateData = {
  phone: string;
  customerName: string;
  serviceName: string;
  salonName: string;
  startsAt: string;
};

export type ReminderProvider = {
  phoneId: string;
  token: string;
  version: string;
  template: string;
  language: string;
};

export type ProviderOutcome = {
  outcome: 'accepted' | 'retry' | 'failed' | 'review';
  messageId?: string;
  errorCode?: string;
  httpStatus?: number;
  retryAfterSeconds?: number;
};

function safeText(value: unknown, max = 120): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
    : '';
}

export function normalizeWhatsAppPhone(value: unknown): string | null {
  const digits = safeText(value, 40).replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return '91' + digits;
  if (digits.length === 12 && /^91[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length >= 11 && digits.length <= 15 && /^[1-9]\d{10,14}$/.test(digits)) return digits;
  return null;
}

export function formatReminderDateTime(startsAt: string): string | null {
  const date = new Date(startsAt);
  if (!Number.isFinite(date.getTime())) return null;
  const day = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: 'short', day: 'numeric',
  }).format(date);
  const time = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(date);
  return `${day} at ${time} IST`;
}

export function bookingReminderTemplate(
  job: BookingReminderTemplateData,
  template: string,
  language: string,
) {
  const dateTime = formatReminderDateTime(job.startsAt);
  if (!dateTime) throw new Error('invalid_booking_start');
  const parameters = [
    safeText(job.customerName, 100) || 'there',
    safeText(job.serviceName, 100) || 'appointment',
    safeText(job.salonName, 100) || 'the salon',
    dateTime,
  ].map((text) => ({ type: 'text', text }));
  return {
    messaging_product: 'whatsapp',
    to: job.phone,
    type: 'template',
    template: {
      name: template,
      language: { code: language },
      components: [{ type: 'body', parameters }],
    },
  };
}

export function retryAfterSeconds(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Math.min(3600, Math.max(0, Number(trimmed)));
  const date = Date.parse(trimmed);
  if (!Number.isFinite(date)) return undefined;
  return Math.min(3600, Math.max(0, Math.ceil((date - now) / 1000)));
}

function providerErrorCode(status: number, value: unknown): string {
  const error = value && typeof value === 'object' ? (value as Record<string, unknown>).error : null;
  const code = error && typeof error === 'object' ? (error as Record<string, unknown>).code : null;
  const safeCode = String(code ?? 'unknown').replace(/[^A-Za-z0-9_]/g, '').slice(0, 20) || 'unknown';
  return `meta_http_${status}_code_${safeCode}`.toLowerCase();
}

function hasStructuredGraphError(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const error = (value as Record<string, unknown>).error;
  return Boolean(error && typeof error === 'object' && !Array.isArray(error));
}

export async function sendBookingReminderTemplate(
  job: BookingReminderTemplateData,
  provider: ReminderProvider,
  transport: typeof fetch = fetch,
): Promise<ProviderOutcome> {
  const body = bookingReminderTemplate(job, provider.template, provider.language);
  try {
    const response = await transport(
      `https://graph.facebook.com/${provider.version}/${provider.phoneId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + provider.token,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(12_000),
        body: JSON.stringify(body),
      },
    );
    const data = await response.json().catch(() => null) as Record<string, any> | null;
    const messageId = data?.messages?.[0]?.id;
    if (response.ok && typeof messageId === 'string' && messageId.length > 0 && messageId.length <= 200) {
      return { outcome: 'accepted', messageId, httpStatus: response.status };
    }
    if (response.ok) {
      // A 2xx response without a provider ID is ambiguous. Never auto-retry it.
      return { outcome: 'review', errorCode: 'provider_ack_missing', httpStatus: response.status };
    }
    const errorCode = providerErrorCode(response.status, data);
    const retryAfter = retryAfterSeconds(response.headers.get('retry-after'));
    if (response.status === 429) {
      return { outcome: 'retry', errorCode, httpStatus: response.status, retryAfterSeconds: retryAfter };
    }
    if (response.status >= 500) {
      // Retry a structured Graph API rejection with bounded backoff. An empty,
      // malformed, or otherwise ambiguous 5xx response goes to manual review
      // because Meta does not provide an idempotency key for sends.
      return hasStructuredGraphError(data)
        ? { outcome: 'retry', errorCode, httpStatus: response.status, retryAfterSeconds: retryAfter }
        : { outcome: 'review', errorCode: 'meta_5xx_ambiguous', httpStatus: response.status };
    }
    return { outcome: 'failed', errorCode, httpStatus: response.status };
  } catch {
    // A timeout/network error may happen after Meta accepted the request. Keep
    // it out of automatic retries to avoid duplicate customer messages.
    return { outcome: 'review', errorCode: 'ambiguous_transport_failure' };
  }
}
