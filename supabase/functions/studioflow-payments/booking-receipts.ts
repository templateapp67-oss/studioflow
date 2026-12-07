import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.117.3';

type Receipt = {
  booking_id: string;
  channel: 'customer_email' | 'admin_email' | 'whatsapp';
  attempts: number;
  details?: {
    method?: 'online' | 'venue';
    email?: string | null;
    phone?: string | null;
    service?: string | null;
    date?: string | null;
    time?: string | null;
    paid?: number | string | null;
    advancePaid?: number | string | null;
    total?: number | string | null;
    remainingBalance?: number | string | null;
    paymentStatus?: string | null;
    transaction?: string | null;
  } | null;
};
type Env = (key: string) => string;

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);

const cleanText = (value: unknown, max = 350): string =>
  typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
    : '';

const amount = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

export async function sendBookingReceipts(service: SupabaseClient, env: Env, bookingId?: string) {
  const { data, error } = await service.rpc('studioflow_claim_booking_receipts', { p_booking: bookingId ?? null });
  if (error) throw new Error('Booking receipt queue unavailable');

  const jobs = (Array.isArray(data) ? data : []) as Receipt[];
  const results = await Promise.allSettled(jobs.map(async (job) => {
    const update = async (
      status: 'pending' | 'accepted' | 'review',
      providerId?: string,
      errorCode?: string,
    ) => {
      const now = new Date().toISOString();
      const { error: writeError } = await service.from('studioflow_booking_receipts').update({
        status,
        provider_message_id: providerId ?? null,
        next_attempt_at: new Date(Date.now() + Math.min(60, 2 ** Math.max(0, job.attempts)) * 60_000).toISOString(),
        last_attempt_at: now,
        accepted_at: status === 'accepted' ? now : null,
        last_error_code: errorCode ?? null,
      }).eq('booking_id', job.booking_id).eq('channel', job.channel)
        .eq('status', 'sending').eq('attempts', job.attempts);
      if (writeError) throw new Error('Could not update booking receipt status');
    };
    const retry = (code: string) => update(job.attempts < 8 ? 'pending' : 'review', undefined, code);
    const review = (code: string) => update('review', undefined, code);

    const details = job.details;
    if (!details || typeof details !== 'object' || !job.booking_id) {
      return review('invalid_receipt_details');
    }

    const total = amount(details.total);
    const paid = amount(details.paid ?? details.advancePaid);
    const remaining = details.remainingBalance !== undefined && details.remainingBalance !== null
      ? amount(details.remainingBalance)
      : Math.max(0, Math.round((total - paid) * 100) / 100);
    const cleanService = cleanText(details.service, 350) || 'Salon service';
    const date = cleanText(details.date, 80);
    const time = cleanText(details.time, 40);
    if (!date || !time) return review('missing_appointment_datetime');
    const appointmentText = `${date} ${time.slice(0, 5)} IST`;
    const method = details.method === 'venue' ? 'venue' : 'online';
    const whatsappValues = [
      job.booking_id,
      cleanService,
      appointmentText,
      method === 'venue'
        ? `INR 0.00 (Total INR ${total.toFixed(2)})`
        : `INR ${paid.toFixed(2)} (advance of INR ${total.toFixed(2)})`,
      method === 'venue'
        ? `Balance due at salon: INR ${total.toFixed(2)}`
        : `${cleanText(details.transaction, 120) ? `${cleanText(details.transaction, 120)} · ` : ''}Balance due at salon: INR ${remaining.toFixed(2)}`,
    ];

    const whatsapp = job.channel === 'whatsapp';
    const recipient = whatsapp
      ? cleanText(details.phone, 32).replace(/\D/g, '')
      : job.channel === 'admin_email'
        ? cleanText(env('BOOKING_ADMIN_EMAIL'), 254).toLowerCase()
        : cleanText(details.email, 254).toLowerCase();
    if (whatsapp ? !/^91[6-9]\d{9}$/.test(recipient) : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return review('invalid_or_missing_recipient');
    }

    const key = env('RAZORPAY_KEY_ID') || env('RZP_KEY_ID') || env('RAZORPAY_KEY');
    const configuredMode = (env('BOOKING_RAZORPAY_MODE') || '').toLowerCase();
    const mode = configuredMode || (key.startsWith('rzp_live_') ? 'live' : 'test');
    if (mode !== 'live' && mode !== 'test') return review('invalid_receipt_delivery_mode');
    if (mode !== 'live') {
      const allowlist = env(whatsapp ? 'BOOKING_TEST_WHATSAPP_RECIPIENTS' : 'BOOKING_TEST_EMAIL_RECIPIENTS')
        .toLowerCase().split(',').map(value => value.trim()).filter(Boolean);
      if (!allowlist.includes(recipient.toLowerCase())) return review('test_recipient_not_allowlisted');
    }

    const request = whatsapp
      ? whatsappRequest(env, recipient, whatsappValues)
      : emailRequest(env, recipient, {
          bookingId: job.booking_id,
          service: cleanService,
          appointment: appointmentText,
          total,
          paid,
          remaining,
          method,
          transaction: cleanText(details.transaction, 120) || null,
        }, job);
    if (!request) {
      if (whatsapp) return review('whatsapp_provider_not_configured');
      if (!(env('RESEND_API_KEY').trim() || env('EMAIL_API_KEY').trim())) return review('resend_api_key_missing');
      if (!env('RESEND_FROM_EMAIL').trim()) return review('resend_sender_missing');
      return review('email_provider_not_configured');
    }

    let response: Response;
    try {
      response = await fetch(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(request.body),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      // A timeout may hide a WhatsApp send accepted by Meta; never auto-repeat it.
      return whatsapp ? review('ambiguous_whatsapp_send') : retry('resend_network_error');
    }

    if (!response.ok) {
      // Persist only an allowlisted provider error identifier, never a raw body
      // (provider error messages can contain recipient addresses or credentials).
      const errorBody = await response.json().catch(() => null);
      const providerError = !whatsapp && typeof errorBody?.name === 'string'
        && /^[a-z][a-z0-9_]{0,63}$/.test(errorBody.name) ? errorBody.name : '';
      const resendCode = `resend_http_${response.status}${providerError ? '_' + providerError : ''}`;
      if (whatsapp && response.status >= 500) {
        return review(`ambiguous_whatsapp_http_${response.status}`);
      }
      if (!whatsapp && (response.status === 429 || response.status >= 500)) {
        return retry(resendCode);
      }
      if (whatsapp && response.status === 429) {
        return retry('whatsapp_rate_limited');
      }
      return review(whatsapp ? `whatsapp_http_${response.status}` : resendCode);
    }

    const result = await response.json().catch(() => null);
    const providerId = whatsapp ? result?.messages?.[0]?.id : result?.id;
    if (typeof providerId !== 'string' || !providerId) {
      // Resend accepts a stable idempotency key; WhatsApp does not.
      return whatsapp ? review('ambiguous_whatsapp_provider_response') : retry('resend_provider_id_missing');
    }
    return update('accepted', providerId);
  }));

  if (results.some(result => result.status === 'rejected')) {
    throw new Error('One or more booking receipt jobs could not persist their state');
  }
  return jobs.length;
}

function emailRequest(
  env: Env,
  to: string,
  summary: {
    bookingId: string;
    service: string;
    appointment: string;
    total: number;
    paid: number;
    remaining: number;
    method: 'online' | 'venue';
    transaction: string | null;
  },
  job: Receipt,
) {
  const token = env('RESEND_API_KEY').trim() || env('EMAIL_API_KEY').trim();
  const from = env('RESEND_FROM_EMAIL').trim();
  if (!token || !from || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return null;
  const entries: Array<[string, string]> = [
    ['Booking ID', summary.bookingId],
    ['Service', summary.service],
    ['Appointment', summary.appointment],
    ['Total service amount', `INR ${summary.total.toFixed(2)}`],
    ['Amount paid', `INR ${summary.paid.toFixed(2)}`],
    ['Balance due at salon', `INR ${summary.remaining.toFixed(2)}`],
    [
      'Transaction / payment method',
      summary.method === 'venue'
        ? `Pay INR ${summary.total.toFixed(2)} at salon`
        : summary.transaction ?? 'Online Razorpay payment',
    ],
  ];
  const rows = entries.map(([label, value]) =>
    `<tr><th scope="row" align="left" style="padding:8px">${escapeHtml(label)}</th><td style="padding:8px">${escapeHtml(value)}</td></tr>`).join('');
  const text = ['Nexora booking confirmed', ...entries.map(([label, value]) => `${label}: ${value}`)].join('\n');
  return {
    url: 'https://api.resend.com/emails',
    headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
      'Idempotency-Key': `studioflow-receipt/${job.booking_id}/${job.channel}`,
    },
    body: {
      from,
      to,
      subject: 'Nexora booking confirmed',
      text,
      html: `<div style="font:16px Arial,sans-serif;color:#20182e"><h1>Booking confirmed</h1><table>${rows}</table></div>`,
    },
  };
}

function whatsappRequest(env: Env, to: string, values: string[]) {
  const token = env('WHATSAPP_API_TOKEN');
  const phoneId = env('BOOKING_WHATSAPP_PHONE_NUMBER_ID');
  const version = env('BOOKING_WHATSAPP_GRAPH_VERSION');
  const template = env('BOOKING_WHATSAPP_TEMPLATE');
  if (!token || !/^91[6-9]\d{9}$/.test(to) || !/^\d+$/.test(phoneId) ||
      !/^v\d+\.\d+$/.test(version) || !template) return null;
  return {
    url: `https://graph.facebook.com/${version}/${phoneId}/messages`,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: {
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name: template, language: { code: env('BOOKING_WHATSAPP_TEMPLATE_LANGUAGE') || 'en' },
        components: [{ type: 'body', parameters: values.map(text => ({ type: 'text', text })) }],
      },
    },
  };
}
