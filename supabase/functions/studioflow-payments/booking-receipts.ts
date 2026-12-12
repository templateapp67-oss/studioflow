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
  revision?: number;
  source?: 'lifecycle';
  channel: 'customer_email' | 'admin_email' | 'whatsapp' | 'admin_lifecycle' | 'customer_reschedule' | 'customer_cancellation';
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
    lifecycleKind?: 'rescheduled' | 'cancelled' | 'completed';
    revision?: number;
    eventKey?: string | null;
    emailEventKey?: string | null;
    bookingReference?: string | null;
    slotPass?: string | null;
    customerName?: string | null;
    staff?: string | null;
    branch?: string | null;
    previous?: Record<string, unknown> | null;
  } | null;
};
type Env = (key: string) => string;

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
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
  if (error) throw new Error('Booking receipt queue unavailable');
  const { data: lifecycleData, error: lifecycleError } = await service.rpc(
    'studioflow_claim_booking_lifecycle_deliveries', { p_booking: bookingId ?? null },
  );
  if (lifecycleError) throw new Error('Booking lifecycle queue unavailable');
  const jobs = [
    ...((Array.isArray(data) ? data : []) as Receipt[]),
    ...((Array.isArray(lifecycleData) ? lifecycleData : []) as Receipt[]).map(job => ({ ...job, source: 'lifecycle' as const })),
  ];
  const results = await Promise.allSettled(jobs.map(async (job) => {
    const update = async (
      status: 'pending' | 'accepted' | 'review' | 'skipped',
      providerId?: string,
      errorCode?: string,
      options?: { attempts?: number; delayMinutes?: number },
    ) => {
      const now = new Date().toISOString();
      let write = service.from(job.source === 'lifecycle'
        ? 'studioflow_booking_lifecycle_deliveries'
        : 'studioflow_booking_receipts').update({
        status,
        attempts: options?.attempts ?? job.attempts,
        provider_message_id: providerId ?? null,
        next_attempt_at: new Date(Date.now() + (options?.delayMinutes !== undefined
          ? options.delayMinutes * 60_000
          : Math.min(60, 2 ** Math.max(0, job.attempts)) * 60_000)).toISOString(),
        last_attempt_at: now,
        accepted_at: status === 'accepted' ? now : null,
        last_error_code: errorCode ?? null,
        skip_reason: status === 'skipped' ? errorCode ?? null : null,
      }).eq('booking_id', job.booking_id).eq('channel', job.channel)
        .eq('status', 'sending').eq('attempts', job.attempts);
      if (job.source === 'lifecycle') write = write.eq('revision', job.revision ?? 1);
      const { error: writeError } = await write;
      if (writeError) throw new Error('Could not update booking receipt status');
    };
    const retry = (code: string) => update(job.attempts < 8 ? 'pending' : 'review', undefined, code);
    const review = (code: string) => update('review', undefined, code);
    // The outbox already holds this confirmation in a retryable state and the
    // email-retry worker owns the next provider attempt. Requeue the receipt
    // WITHOUT burning one of its eight attempts, aligned to the five-minute
    // retry cadence, so the receipt cannot exhaust itself while the outbox
    // still has a live retry horizon (previously it reached attempts=8 and
    // was silently abandoned even if the retry worker later sent the email).
    const waitForOutbox = (code: string) => update('pending', undefined, code, {
      attempts: Math.max(0, job.attempts - 1),
      delayMinutes: 5,
    });

    if (job.channel === 'customer_email') {
      return sendCustomerConfirmation(service, env, job, update, () => retry('transactional_email_retry'), waitForOutbox);
    }
    if (job.channel === 'admin_lifecycle' || job.channel === 'customer_reschedule' || job.channel === 'customer_cancellation') {
      return sendLifecycleNotice(service, env, job, update, () => retry('transactional_email_retry'), waitForOutbox);
    }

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
    let whatsappValues = [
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

    if (whatsapp && env('BOOKING_WHATSAPP_TEMPLATE') === '_nexora_booking_confirmed') {
      // This approved template explicitly says an advance was received.
      if (method !== 'online' || paid <= 0) return review('whatsapp_template_requires_advance_payment');
      const { data: booking, error: bookingError } = await service.from('studioflow_bookings')
        .select('owner_id, status, slot_revision, starts_at, booking_reference, payload')
        .eq('id', job.booking_id).maybeSingle();
      if (bookingError || !booking) return retry('whatsapp_booking_lookup_failed');
      if (booking.status !== 'confirmed') return update('skipped', undefined, 'booking_not_confirmed');
      if (Number(booking.slot_revision) > 1 && Number(details.revision) !== Number(booking.slot_revision)) {
        return update('skipped', undefined, 'stale_receipt_revision');
      }
      const payload = booking.payload;
      if (String(payload?.demo ?? '') === 'true') return update('skipped', undefined, 'demo_booking');
      let salon = cleanText(payload?.salonName, 160);
      if (!salon) {
        const { data: website, error: websiteError } = await service.from('studioflow_websites')
          .select('content').eq('owner_id', booking.owner_id)
          .order('published_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
        if (websiteError) return retry('whatsapp_salon_lookup_failed');
        salon = cleanText(website?.content?.profile?.businessName, 160);
      }
      if (!salon) return review('whatsapp_salon_name_missing');
      whatsappValues = [
        cleanText(details.customerName, 120) || cleanText(payload?.clientName, 120) || 'Customer',
        salon,
        cleanService,
        formatIstDate(booking.starts_at) ?? date,
        formatIstTime(booking.starts_at) ?? `${time.slice(0, 5)} IST`,
        cleanText(booking.booking_reference, 80) || cleanText(details.bookingReference, 80) || job.booking_id,
        total.toFixed(2),
        paid.toFixed(2),
        remaining.toFixed(2),
      ];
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
          customer: cleanText(details.customerName, 120) || null,
          staff: cleanText(details.staff, 120) || null,
          branch: cleanText(details.branch, 160) || null,
          reference: cleanText(details.bookingReference, 80) || null,
          slotPass: cleanText(details.slotPass, 80) || null,
          revision: details.revision ?? null,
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
    customer?: string | null;
    staff?: string | null;
    branch?: string | null;
    reference?: string | null;
    slotPass?: string | null;
    revision?: number | null;
  },
  job: Receipt,
) {
  const token = env('RESEND_API_KEY').trim() || env('EMAIL_API_KEY').trim();
  const from = env('RESEND_FROM_EMAIL').trim();
  if (!token || !from || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return null;
  const entries: Array<[string, string]> = [
    ['Booking ID', summary.bookingId],
    ['Customer', summary.customer || 'Not provided'],
    ['Booking reference', summary.reference || summary.bookingId],
    ['Slot pass', summary.slotPass || 'Not active'],
    ['Appointment revision', String(summary.revision ?? 1)],
    ['Service', summary.service],
    ['Professional', summary.staff || 'Not assigned'],
    ['Branch', summary.branch || 'Salon'],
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

// Phase 05 — customer confirmation via the transactional outbox. Every dead
// end records why (skipped + skip_reason) instead of retrying into review.
async function sendCustomerConfirmation(
  service: SupabaseClient,
  env: Env,
  job: Receipt,
  update: (status: 'pending' | 'accepted' | 'review' | 'skipped', providerId?: string, skipReason?: string) => Promise<void>,
  retry: () => Promise<void>,
  waitForOutbox: (code: string) => Promise<void>,
) {
  const details = job.details ?? {};
  const skip = (reason: string) => update('skipped', undefined, reason);

  const { data: booking, error: bookingError } = await service
    .from('studioflow_bookings')
    .select('id, owner_id, customer_id, payload, starts_at, ends_at, status, booking_reference, slot_pass_code, slot_revision')
    .eq('id', job.booking_id)
    .maybeSingle();
  if (bookingError || !booking) return retry();
  const payload: Record<string, unknown> = booking.payload && typeof booking.payload === 'object' && !Array.isArray(booking.payload)
    ? booking.payload as Record<string, unknown>
    : {};
  if (String(payload.demo ?? '') === 'true') return skip('demo_booking');
  if (String(booking.status ?? '') !== 'confirmed') return skip('booking_not_confirmed');
  // A confirmation claimed before a reschedule must not turn into a second
  // confirmation carrying the replacement slot. The distinct reschedule event
  // owns that notification; accepted confirmations are never recalled.
  if (Number(booking.slot_revision) > 1 && Number(details.revision) !== Number(booking.slot_revision)) {
    return skip('stale_receipt_revision');
  }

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

  const bookingReference = firstString(booking.booking_reference, payload.bookingReference, payload.refCode, payload.booking_reference)
    || String(booking.id);
  const slotCode = firstString(booking.slot_pass_code, payload.slotPassCode, payload.slot_pass_code)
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
  let result: Awaited<ReturnType<typeof sendTransactionalEmail>>;
  try {
    result = await sendTransactionalEmail(service, {
      eventKey,
      kind: 'booking_confirmation',
      recipientEmail: recipient,
      bookingId: job.booking_id,
      content,
    });
  } catch {
    // A transport bookkeeping failure (e.g. the failure marker itself could
    // not be written) must requeue this receipt, not reject the whole drain
    // and strand the row in 'sending' until its claim lease expires.
    return retry();
  }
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
  // A pre-existing outbox attempt that is still retryable owns the next send
  // (email-retry worker): wait for it without burning a receipt attempt.
  if (result.duplicate && result.retryable) return waitForOutbox('awaiting_outbox_retry');
  // accepted without success = queued retry (provider outage, outbox already
  // failed/retryable, or Resend not configured yet) — keep the row pending.
  if (result.retryable || result.accepted) return retry();
  if (String(result.error ?? '').includes('No valid customer email')) return skip('invalid_recipient');
  return update('review', undefined, 'transactional_email_failed');
}

// Cancellation/reschedule/owner lifecycle alerts use the existing transactional
// outbox and approved confirmation template. A distinct event key per revision
// prevents both duplicate sends and mislabelling a reschedule as confirmation.
async function sendLifecycleNotice(
  service: SupabaseClient,
  env: Env,
  job: Receipt,
  update: (status: 'pending' | 'accepted' | 'review' | 'skipped', providerId?: string, skipReason?: string) => Promise<void>,
  retry: () => Promise<void>,
  waitForOutbox: (code: string) => Promise<void>,
) {
  const details = job.details ?? {};
  const kind = details.lifecycleKind;
  if (!['rescheduled', 'cancelled', 'completed'].includes(String(kind))) return update('review', undefined, 'invalid_lifecycle_event');
  const lifecycleKind = kind as 'rescheduled' | 'cancelled' | 'completed';
  const revision = Number(details.revision);
  if (!Number.isInteger(revision) || revision < 1) return update('review', undefined, 'invalid_lifecycle_revision');
  const eventKey = cleanText(details.emailEventKey, 200) || `${job.booking_id}:${lifecycleKind}:${revision}`;

  const { data: booking, error } = await service.from('studioflow_bookings')
    .select('id, owner_id, customer_id, status, slot_revision, starts_at, ends_at, booking_reference, slot_pass_code, payload')
    .eq('id', job.booking_id).maybeSingle();
  if (error || !booking) return retry();
  if (Number(booking.slot_revision) !== revision) return update('skipped', undefined, 'stale_lifecycle_event');
  const expectedStatus = lifecycleKind === 'rescheduled' ? 'confirmed' : lifecycleKind;
  if (String(booking.status) !== expectedStatus) return update('skipped', undefined, 'stale_lifecycle_event');
  if (String((booking.payload as Record<string, unknown> | null)?.demo ?? '') === 'true') {
    return update('skipped', undefined, 'demo_booking');
  }

  const adminNotice = job.channel === 'admin_lifecycle';
  const recipient = adminNotice
    ? cleanText(env('BOOKING_ADMIN_EMAIL'), 254).toLowerCase()
    : cleanText(details.email ?? (booking.payload as Record<string, unknown> | null)?.clientEmail, 254).toLowerCase();
  if (!EMAIL_RE.test(recipient) || GUEST_IN_RE.test(recipient)) return update('review', undefined, 'invalid_or_missing_recipient');
  const key = env('RAZORPAY_KEY_ID') || env('RZP_KEY_ID') || env('RAZORPAY_KEY');
  const mode = env('BOOKING_RAZORPAY_MODE') || (key.startsWith('rzp_live_') ? 'live' : 'test');
  if (!['live', 'test'].includes(mode)) return update('review', undefined, 'invalid_receipt_delivery_mode');
  if (mode !== 'live') {
    const allowlist = env(adminNotice ? 'BOOKING_TEST_EMAIL_RECIPIENTS' : 'BOOKING_TEST_EMAIL_RECIPIENTS')
      .toLowerCase().split(',').map(value => value.trim());
    if (!allowlist.includes(recipient)) return update('skipped', undefined, 'test_recipient_not_allowlisted');
  }

  const { data: website } = await service.from('studioflow_websites').select('content')
    .eq('owner_id', booking.owner_id).maybeSingle();
  const content = website?.content && typeof website.content === 'object' ? website.content as Record<string, unknown> : {};
  const profile = content.profile && typeof content.profile === 'object' ? content.profile as Record<string, unknown> : {};
  const payload = booking.payload && typeof booking.payload === 'object' ? booking.payload as Record<string, unknown> : {};
  const serviceLabel = cleanText(payload.serviceName ?? details.service, 300) || 'Salon service';
  const startLabel = formatIstDate(booking.starts_at) ?? cleanText(details.date, 80);
  const timeLabel = formatIstTime(booking.starts_at) ?? cleanText(details.time, 40);
  const addressLines = [cleanText(details.branch || payload.branchName, 160), cleanText(profile.address, 200), cleanText(profile.city, 100)].filter(Boolean);
  const total = amount(details.total ?? payload.servicePrice);
  const paid = amount(details.paid ?? payload.amountPaid);
  const remaining = details.remainingBalance !== undefined && details.remainingBalance !== null
    ? amount(details.remainingBalance) : Math.max(0, Math.round((total - paid) * 100) / 100);
  const previous = details.previous && typeof details.previous === 'object' ? details.previous : {};
  const previousWhen = [formatIstDate(previous.startsAt), formatIstTime(previous.startsAt)].filter(Boolean).join(' · ');
  const reference = cleanText(booking.booking_reference ?? details.bookingReference, 80) || String(booking.id);
  const template = bookingConfirmationEmail({
    bookingId: String(booking.id), bookingReference: reference,
    slotCode: lifecycleKind === 'cancelled' ? reference : cleanText(booking.slot_pass_code ?? details.slotPass, 80) || reference,
    customerName: cleanText(payload.clientName ?? details.customerName, 120) || undefined,
    salonName: cleanText(profile.businessName ?? payload.salonName, 120) || undefined,
    addressLines, dateLabel: startLabel || undefined, startLabel: timeLabel || undefined,
    endLabel: formatIstTime(booking.ends_at) || undefined,
    stylistName: cleanText(payload.stylistName ?? details.staff, 120) || undefined,
    servicesLabel: serviceLabel, totalAmount: total, paidAmount: paid, remainingAmount: remaining,
    paymentStatus: cleanText(details.paymentStatus ?? payload.paymentStatus, 40) || undefined,
    manageUrl: manageBookingsUrl(env('APP_BASE_URL')),
    calendarUrl: lifecycleKind === 'cancelled' ? undefined : googleCalendarUrl({
      title: `${cleanText(profile.businessName, 120) || 'Salon appointment'} · ${serviceLabel}`,
      startIso: String(booking.starts_at ?? ''), endIso: String(booking.ends_at ?? ''), details: `Booking reference: ${reference}`,
    }),
    policyText: cleanText((content.policies as Record<string, unknown> | undefined)?.cancellation, 1200) || undefined,
    supportPhone: cleanText(profile.phone, 40) || undefined,
    supportEmail: cleanText((content.branding as Record<string, unknown> | undefined)?.supportEmail, 120) || undefined,
    event: lifecycleKind,
  });
  if (previousWhen) template.text += `\nPrevious appointment: ${previousWhen} IST`;

  let result: Awaited<ReturnType<typeof sendTransactionalEmail>>;
  try {
    result = await sendTransactionalEmail(service, {
      eventKey,
      kind: 'booking_confirmation', recipientEmail: recipient, bookingId: job.booking_id, content: template,
    });
  } catch { return retry(); }
  if (result.suppressed) return update('skipped', undefined, 'recipient_suppressed');
  if (result.success) return update('accepted', result.emailId);
  if (result.duplicate && result.retryable) return waitForOutbox('awaiting_outbox_retry');
  if (result.retryable || result.accepted) return retry();
  return update('review', undefined, 'transactional_email_failed');
}
