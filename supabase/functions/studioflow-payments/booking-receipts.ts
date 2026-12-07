import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.117.3';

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
};

export async function sendBookingReceipts(service: SupabaseClient, env: Env, bookingId?: string) {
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
    };
    const retry = () => update(job.attempts < 8 ? 'pending' : 'review');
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

    const key = env('RAZORPAY_KEY_ID') || env('RZP_KEY_ID') || env('RAZORPAY_KEY');
    const mode = env('BOOKING_RAZORPAY_MODE') || (key.startsWith('rzp_live_') ? 'live' : 'test');
    if (mode !== 'live') {
      const allowlist = env(whatsapp ? 'BOOKING_TEST_WHATSAPP_RECIPIENTS' : 'BOOKING_TEST_EMAIL_RECIPIENTS')
        .toLowerCase().split(',').map(value => value.trim());
      if (!allowlist.includes(recipient.toLowerCase())) return retry();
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
        }, job);
    if (!request) return retry();

    let response: Response;
    try {
      response = await fetch(request.url, {
        method: 'POST', headers: request.headers, body: JSON.stringify(request.body),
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
    return update('accepted', providerId);
  }));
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
