// One-minute scheduled worker for explicitly consented, revision-bound
// appointment reminders. It only sends Meta-approved WhatsApp templates.
// The per-salon Meta token remains AES-GCM encrypted in the connection table.
// @ts-ignore Supabase Edge runtime pinned npm import.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import {
  normalizeWhatsAppPhone,
  sendBookingReminderTemplate,
  type ProviderOutcome,
  type ReminderProvider,
} from './core.ts';

type Json = Record<string, any>;
type Job = {
  booking_id: string;
  owner_id: string;
  revision: number;
  event_key: string;
  attempt_count: number;
};
type SenderResult = { sender: { phoneId: string; token: string } | null; errorCode?: string };

const headers = { 'Cache-Control': 'no-store' };
const encoder = new TextEncoder();

function env(name: string) { return (Deno.env.get(name) || '').trim(); }
function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}
function constantTimeEqual(left: string, right: string) {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    difference |= (a[index] || 0) ^ (b[index] || 0);
  }
  return difference === 0;
}
function safeText(value: unknown, max = 120) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
    : '';
}
function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normalized), (character) => character.charCodeAt(0));
}

async function decryptConnectionToken(db: any, connection: Json): Promise<string | null> {
  const keyResult = await db.rpc('nexora_whatsapp_token_key');
  if (keyResult.error || typeof keyResult.data !== 'string' || !keyResult.data) return null;
  try {
    const keyBytes = decodeBase64(keyResult.data);
    if (keyBytes.length !== 32) return null;
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decodeBase64(connection.access_token_iv) },
      key,
      decodeBase64(connection.access_token_ciphertext),
    );
    const token = new TextDecoder().decode(plaintext).trim();
    return token || null;
  } catch {
    return null;
  }
}

async function loadSender(db: any, ownerId: string): Promise<SenderResult> {
  const result = await db.from('salon_whatsapp_connections')
    .select('owner_id,phone_number_id,access_token_ciphertext,access_token_iv,connection_status,webhook_subscribed')
    .eq('owner_id', ownerId)
    .eq('connection_status', 'connected')
    .eq('webhook_subscribed', true)
    .maybeSingle();
  if (result.error) return { sender: null, errorCode: 'whatsapp_connection_lookup_failed' };
  if (!result.data || !/^\d{5,30}$/.test(result.data.phone_number_id || '')) {
    return { sender: null, errorCode: 'whatsapp_sender_not_connected' };
  }
  const token = await decryptConnectionToken(db, result.data);
  if (!token) return { sender: null, errorCode: 'whatsapp_sender_credential_unavailable' };
  return { sender: { phoneId: result.data.phone_number_id, token } };
}

async function finishJob(db: any, job: Job, outcome: ProviderOutcome | {
  outcome: 'skipped' | 'retry' | 'failed'; errorCode: string;
}) {
  const { data, error } = await db.rpc('studioflow_finish_booking_whatsapp_reminder', {
    p_booking: job.booking_id,
    p_revision: Number(job.revision),
    p_outcome: outcome.outcome,
    p_error_code: outcome.errorCode || null,
    p_provider_message_id: 'messageId' in outcome ? outcome.messageId || null : null,
    p_provider_http_status: 'httpStatus' in outcome ? outcome.httpStatus || null : null,
    p_retry_after_seconds: 'retryAfterSeconds' in outcome ? outcome.retryAfterSeconds ?? null : null,
  });
  if (error) throw new Error('Reminder status acknowledgement failed.');
  return data;
}

async function loadCurrentBooking(db: any, job: Job) {
  return db.from('studioflow_bookings')
    .select('id,owner_id,customer_id,status,slot_revision,starts_at,payload,whatsapp_reminder_opt_in,whatsapp_reminder_consented_at,whatsapp_reminder_consented_phone')
    .eq('id', job.booking_id)
    .maybeSingle();
}

function currentBookingSuppression(booking: Json | null, job: Job): string | null {
  if (!booking || booking.owner_id !== job.owner_id) return 'booking_not_found_or_owner_mismatch';
  const isDemo = booking.payload?.demo === true || booking.payload?.demo === 'true';
  if (booking.status !== 'confirmed' || Number(booking.slot_revision) !== Number(job.revision)
      || !booking.whatsapp_reminder_opt_in || !booking.whatsapp_reminder_consented_at || isDemo) {
    return 'booking_not_current_or_not_consented';
  }
  const startTime = Date.parse(typeof booking.starts_at === 'string' ? booking.starts_at : '');
  if (!Number.isFinite(startTime) || startTime <= Date.now()) {
    return 'reminder_window_elapsed_or_invalid_start';
  }
  const recipient = normalizeWhatsAppPhone(booking.payload?.clientPhone);
  if (!recipient) return 'missing_or_invalid_phone';
  const consentedPhone = normalizeWhatsAppPhone(booking.whatsapp_reminder_consented_phone);
  if (!consentedPhone || consentedPhone !== recipient) return 'consent_phone_mismatch';
  return null;
}

async function readConversation(db: any, ownerId: string, recipient: string) {
  return db.from('salon_whatsapp_conversations')
    .select('flow_state')
    .eq('owner_id', ownerId)
    .eq('customer_wa_id', recipient)
    .maybeSingle();
}

async function ensureConversation(db: any, ownerId: string, recipient: string, customerName: string) {
  const existing = await readConversation(db, ownerId, recipient);
  if (existing.error) return { error: true, optedOut: false };
  if (existing.data?.flow_state?.optOut === true) return { error: false, optedOut: true };
  if (existing.data) return { error: false, optedOut: false };

  // Make a template-only reminder visible in the existing tenant-scoped owner
  // inbox and give a later STOP reply a conversation row to update. Ignore a
  // concurrent insert without overwriting any opt-out state or flow fields.
  const inserted = await db.from('salon_whatsapp_conversations').insert({
    owner_id: ownerId,
    salon_id: null,
    customer_wa_id: recipient,
    customer_name: customerName || null,
    conversation_status: 'closed',
    flow_state: {},
    last_inbound_at: null,
    last_outbound_at: null,
  });
  if (inserted.error && inserted.error.code !== '23505') return { error: true, optedOut: false };

  const latest = await readConversation(db, ownerId, recipient);
  if (latest.error) return { error: true, optedOut: false };
  return { error: false, optedOut: latest.data?.flow_state?.optOut === true };
}

async function logQueuedAttempt(db: any, job: Job, recipient: string, template: string) {
  const result = await db.from('salon_whatsapp_message_log').insert({
    owner_id: job.owner_id,
    salon_id: null,
    booking_id: job.booking_id,
    direction: 'outbound',
    recipient_wa_id: recipient,
    message_kind: 'booking_reminder',
    delivery_status: 'queued',
    template_name: template,
    metadata: {
      eventKey: job.event_key,
      revision: Number(job.revision),
      attempt: Number(job.attempt_count),
    },
  }).select('id').maybeSingle();
  if (result.error || !result.data?.id) return null;
  return result.data.id as string;
}

async function updateAttemptLog(db: any, job: Job, logId: string, result: ProviderOutcome) {
  const deliveryStatus = result.outcome === 'accepted' ? 'sent' : 'failed';
  const response = await db.from('salon_whatsapp_message_log').update({
    delivery_status: deliveryStatus,
    provider_message_id: result.messageId || null,
    error_code: result.errorCode || null,
    metadata: {
      eventKey: job.event_key,
      revision: Number(job.revision),
      attempt: Number(job.attempt_count),
      ...(result.httpStatus ? { providerHttpStatus: result.httpStatus } : {}),
    },
    updated_at: new Date().toISOString(),
  }).eq('id', logId).eq('owner_id', job.owner_id);
  return !response.error;
}

async function markQueuedAttemptFailed(db: any, ownerId: string, logId: string, errorCode: string) {
  const result = await db.from('salon_whatsapp_message_log').update({
    delivery_status: 'failed',
    error_code: errorCode,
    updated_at: new Date().toISOString(),
  }).eq('id', logId).eq('owner_id', ownerId);
  return !result.error;
}

async function setConversationLastOutbound(db: any, ownerId: string, recipient: string) {
  const now = new Date().toISOString();
  const result = await db.from('salon_whatsapp_conversations').update({
    last_outbound_at: now,
    updated_at: now,
  }).eq('owner_id', ownerId).eq('customer_wa_id', recipient);
  return !result.error;
}

async function skip(db: any, job: Job, reason: string, counts: Record<string, number>) {
  await finishJob(db, job, { outcome: 'skipped', errorCode: reason });
  counts.skipped += 1;
}

async function processJob(
  db: any,
  job: Job,
  providerConfig: Omit<ReminderProvider, 'phoneId' | 'token'>,
  senderCache: Map<string, Promise<SenderResult>>,
  counts: Record<string, number>,
) {
  const loaded = await loadCurrentBooking(db, job);
  if (loaded.error) {
    await finishJob(db, job, { outcome: 'retry', errorCode: 'booking_lookup_failed' });
    counts.retried += 1;
    return;
  }
  let booking = loaded.data as Json | null;
  if (!booking) {
    await skip(db, job, 'booking_not_found_or_owner_mismatch', counts);
    return;
  }
  const suppression = currentBookingSuppression(booking, job);
  if (suppression) {
    await skip(db, job, suppression, counts);
    return;
  }
  let recipient = normalizeWhatsAppPhone(booking.payload?.clientPhone)!;

  if (!senderCache.has(job.owner_id)) senderCache.set(job.owner_id, loadSender(db, job.owner_id));
  const senderResult = await senderCache.get(job.owner_id)!;
  if (!senderResult.sender) {
    await finishJob(db, job, {
      outcome: 'retry',
      errorCode: senderResult.errorCode || 'whatsapp_sender_unavailable',
    });
    counts.retried += 1;
    return;
  }

  const customerName = safeText(booking.payload?.clientName, 100);
  const conversation = await ensureConversation(db, job.owner_id, recipient, customerName);
  if (conversation.error) {
    await finishJob(db, job, { outcome: 'retry', errorCode: 'opt_out_check_unavailable' });
    counts.retried += 1;
    return;
  }
  if (conversation.optedOut) {
    await skip(db, job, 'customer_opted_out', counts);
    return;
  }

  // The conversation row can be created only when none existed. Re-read the
  // persisted state immediately before dispatch so a recent STOP always wins.
  const latestConversation = await readConversation(db, job.owner_id, recipient);
  if (latestConversation.error) {
    await finishJob(db, job, { outcome: 'retry', errorCode: 'opt_out_recheck_unavailable' });
    counts.retried += 1;
    return;
  }
  if (latestConversation.data?.flow_state?.optOut === true) {
    await skip(db, job, 'customer_opted_out', counts);
    return;
  }

  const website = await db.from('studioflow_websites')
    .select('content')
    .eq('owner_id', job.owner_id)
    .maybeSingle();
  const salonName = safeText(website.data?.content?.profile?.businessName, 100) || 'the salon';
  const logId = await logQueuedAttempt(db, job, recipient, providerConfig.template);
  if (!logId) {
    await finishJob(db, job, { outcome: 'retry', errorCode: 'message_log_insert_failed' });
    counts.retried += 1;
    return;
  }

  // Re-check the booking revision, current consented phone, and STOP state
  // after all setup/logging and immediately before the external Meta request.
  const [latestBooking, finalConversation] = await Promise.all([
    loadCurrentBooking(db, job),
    readConversation(db, job.owner_id, recipient),
  ]);
  if (latestBooking.error || finalConversation.error) {
    await markQueuedAttemptFailed(db, job.owner_id, logId, 'dispatch_eligibility_recheck_failed');
    await finishJob(db, job, { outcome: 'retry', errorCode: 'dispatch_eligibility_recheck_failed' });
    counts.retried += 1;
    return;
  }
  const finalBooking = latestBooking.data as Json | null;
  const finalSuppression = currentBookingSuppression(finalBooking, job);
  if (finalSuppression) {
    await markQueuedAttemptFailed(db, job.owner_id, logId, finalSuppression);
    await skip(db, job, finalSuppression, counts);
    return;
  }
  const finalRecipient = normalizeWhatsAppPhone(finalBooking!.payload?.clientPhone)!;
  if (finalRecipient !== recipient) {
    await markQueuedAttemptFailed(db, job.owner_id, logId, 'booking_phone_changed_during_dispatch');
    await finishJob(db, job, { outcome: 'retry', errorCode: 'booking_phone_changed_during_dispatch' });
    counts.retried += 1;
    return;
  }
  if (finalConversation.data?.flow_state?.optOut === true) {
    await markQueuedAttemptFailed(db, job.owner_id, logId, 'customer_opted_out');
    await skip(db, job, 'customer_opted_out', counts);
    return;
  }

  booking = finalBooking!;
  recipient = finalRecipient;
  const finalCustomerName = safeText(booking.payload?.clientName, 100);
  const finalStartsAt = typeof booking.starts_at === 'string' ? booking.starts_at : '';
  const provider: ReminderProvider = { ...providerConfig, ...senderResult.sender };
  const result = await sendBookingReminderTemplate({
    phone: recipient,
    customerName: finalCustomerName,
    serviceName: safeText(booking.payload?.serviceName, 100) || 'appointment',
    salonName,
    startsAt: finalStartsAt,
  }, provider);

  const logUpdated = await updateAttemptLog(db, job, logId, result);
  if (result.outcome === 'accepted') {
    await setConversationLastOutbound(db, job.owner_id, recipient);
  }
  try {
    await finishJob(db, job, result);
    if (result.outcome === 'accepted') counts.accepted += 1;
    else if (result.outcome === 'retry') counts.retried += 1;
    else if (result.outcome === 'review') counts.review += 1;
    else counts.failed += 1;
  } catch {
    counts.acknowledgementErrors += 1;
  }
  if (!logUpdated) counts.acknowledgementErrors += 1;
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return json({ error: 'POST required' }, 405);

  const expectedToken = env('STUDIOFLOW_BOOKING_WHATSAPP_REMINDER_WORKER_TOKEN');
  if (!/^[a-f0-9]{64}$/.test(expectedToken)) {
    return json({ error: 'WhatsApp booking reminder worker is not configured' }, 503);
  }
  const suppliedToken = request.headers.get('x-studioflow-booking-whatsapp-reminder-token') || '';
  if (!constantTimeEqual(suppliedToken, expectedToken)) return json({ error: 'Unauthorized' }, 401);

  const template = env('STUDIOFLOW_BOOKING_REMINDER_TEMPLATE');
  const language = env('STUDIOFLOW_BOOKING_REMINDER_LANGUAGE') || 'en_US';
  const version = env('META_GRAPH_API_VERSION') || 'v27.0';
  if (!/^[a-z0-9_]{1,512}$/.test(template)
      || !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language)
      || !/^v\d+\.0$/.test(version)) {
    return json({ error: 'An approved Meta booking-reminder template is required' }, 503);
  }

  const supabaseUrl = env('SUPABASE_URL');
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return json({ error: 'Reminder worker is unavailable' }, 503);

  try {
    const db = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const claim = await db.rpc('studioflow_claim_booking_whatsapp_reminders', { p_limit: 8 });
    if (claim.error || !Array.isArray(claim.data)) return json({ error: 'Reminder queue is unavailable' }, 503);

    const counts: Record<string, number> = {
      accepted: 0, retried: 0, failed: 0, review: 0, skipped: 0, acknowledgementErrors: 0,
    };
    const senderCache = new Map<string, Promise<SenderResult>>();
    const jobs = (claim.data as Job[]).filter((job) =>
      typeof job.booking_id === 'string' && typeof job.owner_id === 'string'
      && Number.isInteger(Number(job.revision)) && Number(job.revision) > 0
      && typeof job.event_key === 'string');
    await Promise.all(jobs.map((job) => processJob(
      db,
      job,
      { version, template, language },
      senderCache,
      counts,
    ).catch(async () => {
      counts.acknowledgementErrors += 1;
      // Do not turn an unexpected failure into an automatic provider retry. A
      // stale sending lease will become review after two minutes.
    })));

    return json(counts, counts.acknowledgementErrors ? 503 : 200);
  } catch {
    return json({ error: 'WhatsApp booking reminder worker unavailable' }, 503);
  }
});
