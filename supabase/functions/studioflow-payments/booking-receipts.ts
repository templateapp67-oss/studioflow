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

type EventKind = 'booking_confirmation' | 'booking_cancellation' | 'booking_reschedule' | 'booking_reminder';
type Receipt = {
  booking_id: string;
  channel: 'customer_email' | 'admin_email' | 'whatsapp';
  event_kind?: EventKind;
  slot_revision?: number;
  attempts: number;
  details: {
    eventKind?: EventKind;
    bookingReference?: string;
    slotPassCode?: string | null;
    slotRevision?: number;
    customerName?: string;
    salonName?: string;
    salonAddress?: string;
    stylist?: string;
    status?: string;
    method: 'online' | 'venue' | null;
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
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const eventText: Record<EventKind, { subject: string; heading: string; intro: string; action: string }> = {
  booking_confirmation: { subject: 'Booking confirmed', heading: 'Your booking is confirmed', intro: 'Your salon appointment has been confirmed.', action: 'Please show your slot pass at check-in.' },
  booking_cancellation: { subject: 'Booking cancelled', heading: 'Your booking was cancelled', intro: 'The salon appointment listed below is cancelled.', action: 'Any previously issued slot pass is no longer valid.' },
  booking_reschedule: { subject: 'Booking updated', heading: 'Your appointment was rescheduled', intro: 'Your appointment has moved to the updated time below.', action: 'Use the active slot pass shown here; older passes are invalid.' },
  booking_reminder: { subject: 'Appointment reminder', heading: 'Your appointment is tomorrow', intro: 'This is a reminder about your upcoming salon appointment.', action: 'Please arrive on time and show your active slot pass at check-in.' },
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GUEST_IN_RE = /@guest\.in$/i;

const cleanText = (value: unknown, max = 350): string =>
  typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
    : '';

const amount = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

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
  if (error) throw new Error('Booking notification queue unavailable');
  const jobs = (data ?? []) as Receipt[];
  await Promise.all(jobs.map(async (job) => {
    const kind = job.event_kind || job.details.eventKind || 'booking_confirmation';
    const revision = Number(job.slot_revision ?? job.details.slotRevision ?? 1);
    const update = async (status: string, providerId?: string) => {
      const { error: writeError } = await service.from('studioflow_booking_receipts').update({
        status, provider_message_id: providerId ?? null,
        next_attempt_at: new Date(Date.now() + Math.min(60, 2 ** job.attempts) * 60_000).toISOString(),
      }).eq('booking_id', job.booking_id).eq('channel', job.channel).eq('event_kind', kind)
        .eq('slot_revision', revision).eq('status', 'sending').eq('attempts', job.attempts);
      if (writeError) throw new Error('Could not update booking notification status');
  if (error) throw new Error('Booking receipt queue unavailable');
  const jobs = (Array.isArray(data) ? data : []) as Receipt[];
  const results = await Promise.allSettled(jobs.map(async (job) => {
    const update = async (
      status: 'pending' | 'accepted' | 'review' | 'skipped',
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
        skip_reason: status === 'skipped' ? errorCode ?? null : null,
      }).eq('booking_id', job.booking_id).eq('channel', job.channel)
        .eq('status', 'sending').eq('attempts', job.attempts);
      if (writeError) throw new Error('Could not update booking receipt status');
    };
    const retry = (code: string) => update(job.attempts < 8 ? 'pending' : 'review', undefined, code);
    const review = (code: string) => update('review', undefined, code);

    if (job.channel === 'customer_email') {
      return sendCustomerConfirmation(service, env, job, update, () => retry('transactional_email_retry'));
    }

    const details = job.details;

    // Revalidate lifecycle state immediately before provider I/O, so a queue
    // delay cannot send a stale confirmation/pass after cancel or reschedule.
    const { data: booking, error: bookingError } = await service.from('studioflow_bookings')
      .select('status,slot_revision,slot_pass_code,starts_at,web_receipt_whatsapp,owner_id,customer_id')
      .eq('id', job.booking_id).maybeSingle();
    if (bookingError) return retry();
    if (!booking) return update('skipped');
    const stateValid = kind === 'booking_cancellation'
      ? booking.status === 'cancelled'
      : booking.status === 'confirmed' && Number(booking.slot_revision || 1) === revision
        && (kind !== 'booking_reminder' || new Date(booking.starts_at).getTime() > Date.now());
    if (!stateValid) return update('skipped');

    const total = Math.max(0, Number(details.total ?? 0));
    const paid = Math.max(0, Number(details.advancePaid ?? details.paid ?? 0));
    const remaining = details.remainingBalance !== undefined && Number.isFinite(Number(details.remainingBalance))
      ? Math.max(0, Number(details.remainingBalance))
      : Math.max(0, Math.round((total - paid) * 100) / 100);
    const cleanService = String(details.service || 'Salon appointment').replace(/\s+/g, ' ').slice(0, 350);
    const date = String(details.date || '').slice(0, 10);
    const time = String(details.time || '').slice(0, 5);
    const appointmentText = `${date} ${time} IST`;
    const bookingReference = String(details.bookingReference || job.booking_id).slice(0, 64);
    const activePass = booking.status === 'confirmed' ? String(booking.slot_pass_code || details.slotPassCode || '') : '';

    const whatsapp = job.channel === 'whatsapp';
    const recipient = whatsapp ? String(details.phone || '').replace(/\D/g, '')
      : job.channel === 'admin_email' ? env('BOOKING_ADMIN_EMAIL') : String(details.email || '').trim().toLowerCase();
    if (!recipient) return retry();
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
      : cleanText(env('BOOKING_ADMIN_EMAIL'), 254).toLowerCase();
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

    if (whatsapp) {
      // Recheck WhatsApp consent and suppression immediately before every send.
      const { data: preference, error: preferenceError } = await service
        .from('studioflow_customer_marketing_preferences').select('whatsapp_opt_in')
        .eq('customer_id', booking.customer_id).eq('owner_id', booking.owner_id).maybeSingle();
      const { data: contact, error: contactError } = await service
        .from('studioflow_owner_contact_notes').select('do_not_contact')
        .eq('customer_id', booking.customer_id).eq('owner_id', booking.owner_id).maybeSingle();
      if (preferenceError || contactError) return retry();
      const consented = kind === 'booking_confirmation' && booking.web_receipt_whatsapp === true
        || preference?.whatsapp_opt_in === true;
      if (!consented || contact?.do_not_contact === true) return update('skipped');
    }

    const event = eventText[kind];
    const request = whatsapp
      ? whatsappRequest(env, recipient, kind === 'booking_confirmation'
        ? [job.booking_id, cleanService, appointmentText,
          details.method === 'venue' ? `INR 0.00 (Total INR ${total.toFixed(2)})` : `INR ${paid.toFixed(2)} (25% advance of INR ${total.toFixed(2)})`,
          details.method === 'venue' ? `Balance due at salon: INR ${total.toFixed(2)}` : `${details.transaction ? `${details.transaction} · ` : ''}Balance due at salon: INR ${remaining.toFixed(2)}`]
        : [bookingReference, activePass || 'No active slot pass', cleanService, appointmentText,
          `${event.action}${details.stylist ? ` Specialist: ${details.stylist}.` : ''}`], kind)
      : emailRequest(env, recipient, {
          bookingId: job.booking_id, bookingReference, slotPassCode: activePass,
          customerName: String(details.customerName || 'Customer'), service: cleanService,
          appointment: appointmentText, salonName: String(details.salonName || 'NEXORA Salon'),
          salonAddress: String(details.salonAddress || ''), stylist: String(details.stylist || ''),
          total, paid, remaining, method: details.method, transaction: details.transaction,
          eventKind: kind,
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
      // A timeout can hide provider acceptance; never claim delivery or blindly replay WhatsApp.
      return update('review');
    }
    if (!response.ok) return response.status >= 500 ? update('review') : retry();
    const result = await response.json().catch(() => null);
    const providerId = whatsapp ? result?.messages?.[0]?.id : result?.id;
    if (typeof providerId !== 'string' || !providerId) return update('review');
    // Provider accepted the request. Delivery/read receipts arrive separately;
    // this state is intentionally `accepted`, never `delivered`.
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

function emailRequest(env: Env, to: string, summary: {
  bookingId: string; bookingReference: string; slotPassCode: string; customerName: string;
  service: string; appointment: string; salonName: string; salonAddress: string; stylist: string;
  total: number; paid: number; remaining: number; method: 'online' | 'venue' | null;
  transaction: string | null; eventKind: EventKind;
}, job: Receipt) {
  const token = env('EMAIL_API_KEY') || env('RESEND_API_KEY');
  const from = env('RESEND_FROM_EMAIL');
  if (!token || !from || !validEmail(to)) return null;
  const event = eventText[summary.eventKind];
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
    ['Booking reference', summary.bookingReference],
    ...(summary.slotPassCode ? [['Active slot pass', summary.slotPassCode] as [string,string]] : []),
    ['Salon', summary.salonName],
    ...(summary.salonAddress ? [['Salon address', summary.salonAddress] as [string,string]] : []),
    ['Service', summary.service],
    ['Appointment', summary.appointment],
    ...(summary.stylist ? [['Specialist', summary.stylist] as [string,string]] : []),
    ['Total amount', `INR ${summary.total.toFixed(2)}`],
    ['Paid', `INR ${summary.paid.toFixed(2)}`],
    ['Balance', `INR ${summary.remaining.toFixed(2)}`],
    ...(summary.transaction ? [['Transaction', summary.transaction] as [string,string]] : []),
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
  const text = [
    `NEXORA — ${event.subject}`, `Hello ${summary.customerName},`, event.intro,
    ...entries.map(([label, value]) => `${label}: ${value}`), event.action,
    `Internal booking ID: ${summary.bookingId}`,
  ].join('\n');
  const idempotency = `studioflow-booking/${job.booking_id}/${summary.eventKind}/${job.slot_revision ?? job.details.slotRevision ?? 1}/${job.channel}`;
  return {
    url: 'https://api.resend.com/emails',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotency },
    body: {
      from, to, subject: `NEXORA — ${event.subject}`,
      text,
      html: `<div style="font:16px Arial,sans-serif;color:#20182e"><h1>${escapeHtml(event.heading)}</h1><p>${escapeHtml(event.intro)}</p><p>Hello ${escapeHtml(summary.customerName)},</p><table>${rows}</table><p>${escapeHtml(event.action)}</p></div>`,
    },
  };
}

function whatsappRequest(env: Env, to: string, values: string[], kind: EventKind) {
  const token = env('WHATSAPP_API_TOKEN');
  const phoneId = env('BOOKING_WHATSAPP_PHONE_NUMBER_ID');
  const version = env('BOOKING_WHATSAPP_GRAPH_VERSION');
  const templateByKind: Record<EventKind, string> = {
    booking_confirmation: env('BOOKING_WHATSAPP_TEMPLATE'),
    booking_cancellation: env('BOOKING_WHATSAPP_CANCELLATION_TEMPLATE'),
    booking_reschedule: env('BOOKING_WHATSAPP_RESCHEDULE_TEMPLATE'),
    booking_reminder: env('BOOKING_WHATSAPP_REMINDER_TEMPLATE'),
  };
  const template = templateByKind[kind];
  if (!token || !/^91[6-9]\d{9}$/.test(to) || !/^\d+$/.test(phoneId) ||
      !/^v\d+\.\d+$/.test(version) || !/^[a-z0-9_]{1,512}$/i.test(template)) return null;
  return {
    url: `https://graph.facebook.com/${version}/${phoneId}/messages`,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: {
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name: template, language: { code: env('BOOKING_WHATSAPP_TEMPLATE_LANGUAGE') || 'en' },
        components: [{ type: 'body', parameters: values.map(text => ({ type: 'text', text: text.slice(0, 1024) })) }],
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
  update: (status: 'pending' | 'accepted' | 'review' | 'skipped', providerId?: string, skipReason?: string) => Promise<void>,
  retry: () => Promise<void>,
) {
  const details = job.details ?? {};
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
  const paid = toAmount(details.paid ?? payload.paidAmount ?? payload.amountPaid ?? details.advancePaid);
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
