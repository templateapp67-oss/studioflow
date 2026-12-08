// Booking receipts, the drain for studioflow_booking_receipts.
//
// Phase 05 — customer confirmations travel the transactional email outbox
// (sendTransactionalEmail → api.resend.com) with the Phase 05 template and
// event key `booking-confirmation:<booking uuid>`, which deduplicates against
// the browser-triggered send in studioflow-booking-emails. Admin email and
// WhatsApp receipts keep their existing direct fetch paths unchanged. Skipped
// rows (migration 20261208040000) are terminal and never claimed.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.117.3';
import { sendTransactionalEmail } from '../_shared/resendEmail.ts';
import {
  bookingConfirmationEmail,
  formatIstDate,
  formatIstTime,
  googleCalendarUrl,
  manageBookingsUrl,
} from '../_shared/bookingConfirmationEmail.ts';

type Receipt = {
  booking_id: string;
  channel: 'customer_email' | 'admin_email' | 'whatsapp';
  attempts: number;
  details: {
    method: 'online' | 'venue';
    email: string;
    phone: string;
    service: string;
    date: string;
    time: string;
    paid: number;
    advancePaid?: number;
    total: number;
    remainingBalance?: number;
    paymentStatus?: string;
    transaction: string | null;
  };
};
type Env = (key: string) => string;

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GUEST_IN_RE = /@guest\.in$/i;

export async function sendBookingReceipts(service: SupabaseClient, env: Env, bookingId?: string) {
  // Repair any recent confirmed non-web booking whose trigger enqueue failed.
  // Keep targeted/manual drains scoped to their requested booking.
  if (!bookingId) {
    const { error: reconcileError } = await service.rpc('studioflow_reconcile_booking_confirmation_receipts', {
      p_limit: 100,
    });
    if (reconcileError) throw new Error('Booking confirmation reconciliation unavailable');
  }
  const { data, error } = await service.rpc('studioflow_claim_booking_receipts', { p_booking: bookingId ?? null });
  if (error) throw new Error('Booking receipt queue unavailable');
  const jobs = (data ?? []) as Receipt[];
  await Promise.all(jobs.map(async (job) => {
    const update = async (status: string, providerId?: string, skipReason?: string) => {
      const { error: writeError } = await service.from('studioflow_booking_receipts').update({
        status, provider_message_id: providerId ?? null,
        ...(skipReason ? { skip_reason: skipReason } : {}),
        next_attempt_at: new Date(Date.now() + Math.min(60, 2 ** job.attempts) * 60_000).toISOString(),
      }).eq('booking_id', job.booking_id).eq('channel', job.channel).eq('status', 'sending').eq('attempts', job.attempts);
      if (writeError) throw new Error('Could not update booking receipt status');
    };
    const retry = () => update(job.attempts < 8 ? 'pending' : 'review');
    if (job.channel === 'customer_email') {
      // Phase 05: transactional path — idempotent by event key, recipient
      // resolved authoritatively, every dead end recorded as skipped + reason.
      return sendCustomerConfirmation(service, env, job, update, retry);
    }
    const details = job.details;
    const total = Math.max(0, Number(details.total ?? 0));
    const paid = Math.max(0, Number(details.advancePaid ?? details.paid ?? 0));
    const remaining = details.remainingBalance !== undefined && Number.isFinite(Number(details.remainingBalance))
      ? Math.max(0, Number(details.remainingBalance))
      : Math.max(0, Math.round((total - paid) * 100) / 100);
    const cleanService = details.service.replace(/\s+/g, ' ').slice(0, 350);
    const appointmentText = `${details.date} ${details.time.slice(0, 5)} IST`;
    const whatsappValues = [
      job.booking_id,
      cleanService,
      appointmentText,
      details.method === 'venue'
        ? `INR 0.00 (Total INR ${total.toFixed(2)})`
        : `INR ${paid.toFixed(2)} (25% advance of INR ${total.toFixed(2)})`,
      details.method === 'venue'
        ? `Balance due at salon: INR ${total.toFixed(2)}`
        : `${details.transaction ? `${details.transaction} · ` : ''}Balance due at salon: INR ${remaining.toFixed(2)}`,
    ];
    const whatsapp = job.channel === 'whatsapp';
    const recipient = whatsapp ? details.phone.replace(/\D/g, '') :
      job.channel === 'admin_email' ? env('BOOKING_ADMIN_EMAIL') : details.email;
    if (!recipient) return retry();

    const key = env('RAZORPAY_KEY_ID') || env('RZP_KEY_ID') || env('RAZORPAY_KEY');
    const mode = env('BOOKING_RAZORPAY_MODE') || (key.startsWith('rzp_live_') ? 'live' : 'test');
    if (mode !== 'live') {
      const allowlist = env(whatsapp ? 'BOOKING_TEST_WHATSAPP_RECIPIENTS' : 'BOOKING_TEST_EMAIL_RECIPIENTS')
        .toLowerCase().split(',').map(value => value.trim());
      if (!allowlist.includes(recipient.toLowerCase())) return retry();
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
          method: details.method,
          transaction: details.transaction,
        }, job);
    if (!request) return retry();

    let response: Response;
    try {
      response = await fetch(request.url, {
        method: 'POST', headers: request.headers, body: JSON.stringify(request.body),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      // Meta has no client-supplied send idempotency key. A timeout can hide an accepted send.
      return whatsapp ? update('review') : retry();
    }
    if (!response.ok) return whatsapp && response.status >= 500 ? update('review') : retry();
    const result = await response.json().catch(() => null);
    const providerId = whatsapp ? result?.messages?.[0]?.id : result?.id;
    if (typeof providerId !== 'string' || !providerId) return whatsapp ? update('review') : retry();
    return update('accepted', providerId);
  }));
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
  const token = env('EMAIL_API_KEY') || env('RESEND_API_KEY');
  const from = env('RESEND_FROM_EMAIL');
  if (!token || !from || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return null;
  const entries: Array<[string, string]> = [
    ['Booking ID', summary.bookingId],
    ['Service', summary.service],
    ['Appointment', summary.appointment],
    ['Total service amount', `INR ${summary.total.toFixed(2)}`],
    ['25% advance paid', `INR ${summary.paid.toFixed(2)}`],
    ['Balance due at salon', `INR ${summary.remaining.toFixed(2)}`],
    [
      'Transaction / payment method',
      summary.method === 'venue'
        ? `Pay INR ${summary.total.toFixed(2)} at salon`
        : summary.transaction ?? 'Online Razorpay 25% advance',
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

// Phase 05 — customer confirmation via the transactional outbox. Every dead
// end records why (skipped + skip_reason) instead of retrying into review.
async function sendCustomerConfirmation(
  service: SupabaseClient,
  env: Env,
  job: Receipt,
  update: (status: string, providerId?: string, skipReason?: string) => Promise<void>,
  retry: () => Promise<void>,
) {
  const details = job.details;
  const skip = (reason: string) => update('skipped', undefined, reason);

  const { data: booking, error: bookingError } = await service
    .from('studioflow_bookings')
    .select('id, owner_id, customer_id, payload, starts_at, ends_at, status')
    .eq('id', job.booking_id)
    .maybeSingle();
  if (bookingError || !booking) return retry();
  const payload: Record<string, unknown> = booking.payload && typeof booking.payload === 'object' && !Array.isArray(booking.payload)
    ? booking.payload as Record<string, unknown>
    : {};
  if (String(payload.demo ?? '') === 'true') return skip('demo_booking');
  if (String(booking.status ?? '') !== 'confirmed') return skip('booking_not_confirmed');

  // Authoritative recipient: the booking payload first (web checkout locks it
  // in prepare_web_checkout), then the enqueue snapshot, then the customer's
  // account email. Never fall back to a global recipient.
  let recipient = '';
  for (const candidate of [payload.clientEmail, details.email]) {
    const value = String(candidate ?? '').trim().toLowerCase();
    if (EMAIL_RE.test(value)) { recipient = value; break; }
  }
  if (!recipient && booking.customer_id) {
    try {
      const { data: authResult } = await service.auth.admin.getUserById(String(booking.customer_id));
      const value = String(authResult?.user?.email ?? '').trim().toLowerCase();
      if (EMAIL_RE.test(value)) recipient = value;
    } catch { /* no account email for this customer */ }
  }
  if (!recipient) return skip('missing_or_invalid_recipient');
  if (GUEST_IN_RE.test(recipient)) return skip('guest_recipient');

  const key = env('RAZORPAY_KEY_ID') || env('RZP_KEY_ID') || env('RAZORPAY_KEY');
  const mode = env('BOOKING_RAZORPAY_MODE') || (key.startsWith('rzp_live_') ? 'live' : 'test');
  if (mode !== 'live') {
    const allowlist = env('BOOKING_TEST_EMAIL_RECIPIENTS').toLowerCase().split(',').map(value => value.trim());
    if (!allowlist.includes(recipient)) return skip('test_recipient_not_allowlisted');
  }

  // Published salon content: name, address, cancellation policy, support.
  const { data: websiteRow, error: websiteError } = await service
    .from('studioflow_websites')
    .select('content')
    .eq('owner_id', booking.owner_id)
    .maybeSingle();
  const site = websiteError ? null : websiteRow?.content;
  const profile = site && typeof site === 'object' && site.profile && typeof site.profile === 'object'
    ? site.profile as Record<string, unknown> : {};
  const policies = site && typeof site === 'object' && site.policies && typeof site.policies === 'object'
    ? site.policies as Record<string, unknown> : {};
  const branding = site && typeof site === 'object' && site.branding && typeof site.branding === 'object'
    ? site.branding as Record<string, unknown> : {};
  const firstString = (...values: unknown[]): string => {
    for (const value of values) if (typeof value === 'string' && value.trim()) return value.trim();
    return '';
  };
  const salonName = firstString(profile.businessName, payload.salonName) || undefined;

  // Branch context is best-effort: legacy bookings carry no branch id.
  let branch: Record<string, unknown> | null = null;
  const branchId = typeof payload.branchId === 'string' ? payload.branchId : '';
  if (branchId) {
    try {
      const { data: branchRow } = await service
        .from('branches')
        .select('name, address, city')
        .eq('site_id', booking.owner_id)
        .eq('id', branchId)
        .maybeSingle();
      branch = branchRow ?? null;
    } catch { branch = null; }
  }
  const addressLines: string[] = [];
  const pushAddressLine = (value: unknown) => {
    const line = String(value ?? '').trim();
    if (line && !addressLines.includes(line)) addressLines.push(line);
  };
  pushAddressLine(branch?.name ?? payload.branchName);
  pushAddressLine(branch?.address || profile.address);
  pushAddressLine(branch?.city || profile.city);

  const startIso = typeof booking.starts_at === 'string' ? booking.starts_at : '';
  const endIso = typeof booking.ends_at === 'string' ? booking.ends_at : '';
  const dateLabel = (formatIstDate(startIso) ?? firstString(payload.date, details.date)) || undefined;
  const startLabel = (formatIstTime(startIso) ?? firstString(payload.time, details.time).slice(0, 5)) || undefined;
  const endLabel = formatIstTime(endIso) || undefined;

  let durationMinutes = Number(payload.durationMinutes);
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    durationMinutes = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.round((endMs - startMs) / 60000)
      : 0;
  }

  const serviceItems = Array.isArray(payload.serviceItems) ? payload.serviceItems : [];
  const itemNames = serviceItems
    .map((item: unknown) => item && typeof item === 'object' ? firstString((item as Record<string, unknown>).name) : '')
    .filter(Boolean);
  const servicesLabel = itemNames.length
    ? itemNames.join(' + ')
    : firstString(payload.serviceName, details.service) || undefined;

  const toAmount = (value: unknown) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric >= 0 ? Math.round(numeric * 100) / 100 : 0;
  };
  const total = toAmount(details.total ?? payload.totalAmount ?? payload.servicePrice);
  const paid = toAmount(details.advancePaid ?? details.paid ?? payload.paidAmount ?? payload.amountPaid);
  const remaining = details.remainingBalance !== undefined && details.remainingBalance !== null
    && Number.isFinite(Number(details.remainingBalance))
    ? toAmount(details.remainingBalance)
    : Math.max(0, Math.round((total - paid) * 100) / 100);

  const bookingReference = firstString(payload.bookingReference, payload.refCode, payload.booking_reference)
    || String(booking.id);
  const slotCode = firstString(payload.slotPassCode, payload.slot_pass_code, payload.bookingReference, payload.refCode)
    || String(booking.id).slice(0, 8).toUpperCase();

  const rawSupportEmail = firstString(branding.supportEmail);
  const supportEmail = EMAIL_RE.test(rawSupportEmail) && !/@yourbrand\.com$/i.test(rawSupportEmail)
    ? rawSupportEmail
    : undefined;

  const manageUrl = manageBookingsUrl(env('APP_BASE_URL'));
  const calendarUrl = googleCalendarUrl({
    title: `${salonName || 'Salon appointment'}${servicesLabel ? ` · ${servicesLabel}` : ''}`,
    startIso,
    endIso,
    location: addressLines.join(', '),
    details: `Booking ID: ${booking.id}`,
  });

  const content = bookingConfirmationEmail({
    bookingId: String(booking.id),
    bookingReference,
    slotCode,
    customerName: firstString(payload.clientName) || undefined,
    salonName,
    addressLines,
    dateLabel,
    startLabel,
    endLabel,
    stylistName: firstString(payload.stylistName) || undefined,
    servicesLabel,
    durationMinutes: durationMinutes > 0 ? durationMinutes : undefined,
    totalAmount: total,
    paidAmount: paid,
    remainingAmount: remaining,
    paymentStatus: firstString(details.paymentStatus, payload.paymentStatus),
    transactionRef: firstString(details.transaction, payload.paymentId, payload.razorpay_payment_id) || undefined,
    manageUrl,
    calendarUrl,
    policyText: firstString(policies.cancellation) || undefined,
    supportPhone: firstString(profile.phone, profile.whatsapp) || undefined,
    supportEmail,
  });

  // Shared event key with the browser-triggered confirmation: whoever sends
  // first wins, the other observes the stored outcome and does not re-send.
  const eventKey = `booking-confirmation:${job.booking_id}`;
  const result = await sendTransactionalEmail(service, {
    eventKey,
    kind: 'booking_confirmation',
    recipientEmail: recipient,
    bookingId: job.booking_id,
    content,
  });
  if (result.suppressed) return skip('recipient_suppressed');
  if (result.success) {
    let providerId = result.emailId;
    if (!providerId) {
      const { data: outboxRow } = await service
        .from('studioflow_transactional_email_outbox')
        .select('resend_email_id')
        .eq('event_key', eventKey)
        .maybeSingle();
      providerId = outboxRow?.resend_email_id ?? undefined;
    }
    return update('accepted', typeof providerId === 'string' && providerId ? providerId : undefined);
  }
  // accepted without success = queued retry (provider outage, outbox already
  // failed/retryable, or Resend not configured yet) — keep the row pending.
  if (result.retryable || result.accepted) return retry();
  if (String(result.error ?? '').includes('No valid customer email')) return skip('invalid_recipient');
  return update('review');
}
