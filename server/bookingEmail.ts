/**
 * Shared booking-email handler for the legacy Express API and Vercel Node
 * functions. It keeps the existing request/response shape, but binds delivery
 * to an authenticated owner/customer of the stored booking instead of trusting
 * caller-supplied recipients or booking details.
 */

import { BOOKING_EMAIL_SCHEMA, safeOutboundFetch, validateBody } from './httpValidation.js';
// Shared with supabase/functions/studioflow-booking-emails: one template, one
// subject, one escaping rule for both runtimes (gap G-05).
import { DEFAULT_SALON_NAME, bookingEmailTemplate } from '../supabase/functions/_shared/bookingEmailTemplate.js';
import { claimDistributedRateLimit, hashBucketKey } from './distributedRateLimit.js';

const DEFAULT_SUPABASE_URL = 'https://zilwgiuiygqqardzutxi.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_Xck8H8PcTCCnEwkvBfiSLw_c973vJkH';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WINDOW_SECONDS = 600;
const MAX_PER_WINDOW = 5;

type JsonResponder = {
  status: (code: number) => JsonResponder;
  json: (body: unknown) => unknown;
  setHeader?: (name: string, value: string) => unknown;
};

type BookingEmailRequest = {
  method?: string;
  body?: any;
  headers?: Record<string, string | string[] | undefined>;
  get?: (name: string) => string | undefined;
};

// Per-process fallback for local development only (the shared Postgres store
// is used whenever a service key is configured). Bound the map: an attacker
// cycling distinct keys must not grow memory without limit. At capacity,
// unknown callers are refused until a window expires rather than evicting
// active budgets.
const windows = new Map<string, { count: number; resetAt: number }>();
const MAX_TRACKED_KEYS = 10_000;

function env(name: string): string {
  return (process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
}

function header(req: BookingEmailRequest, name: string): string {
  const direct = req.get?.(name);
  if (direct) return direct;
  const value = req.headers?.[name.toLowerCase()] ?? req.headers?.[name];
  return Array.isArray(value) ? value[0] || '' : value || '';
}

function cleanText(value: unknown, max = 200): string {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function money(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function fallbackQuota(key: string): boolean {
  const now = Date.now();
  for (const [candidate, window] of windows) {
    if (window.resetAt <= now) windows.delete(candidate);
  }
  const current = windows.get(key);
  if (!current) {
    if (windows.size >= MAX_TRACKED_KEYS) return false;
    windows.set(key, { count: 1, resetAt: now + WINDOW_SECONDS * 1000 });
    return true;
  }
  if (current.count >= MAX_PER_WINDOW) return false;
  current.count += 1;
  return true;
}

/**
 * Shared store first (survives cold starts and parallel instances); the
 * bounded per-process budget only engages when no service key is configured.
 * @returns 0 when the send may proceed, otherwise seconds until the window
 *          resets. Throws when the configured store is unreachable — callers
 *          fail closed with 503.
 */
async function consumeQuota(key: string): Promise<number> {
  const claimed = await claimDistributedRateLimit(
    hashBucketKey('booking-email', key),
    { windowSeconds: WINDOW_SECONDS, maxAttempts: MAX_PER_WINDOW },
  );
  if (claimed === 'unconfigured') return fallbackQuota(key) ? 0 : WINDOW_SECONDS;
  return claimed.allowed ? 0 : claimed.retryAfterSeconds;
}

function supabaseConfig() {
  return {
    url: (env('SUPABASE_URL') || DEFAULT_SUPABASE_URL).replace(/\/+$/, ''),
    key: env('SUPABASE_ANON_KEY') || env('SUPABASE_PUBLISHABLE_KEY') || DEFAULT_SUPABASE_ANON_KEY,
  };
}

async function supabaseFetch(path: string, token: string): Promise<Response> {
  const { url, key } = supabaseConfig();
  // Outbound guard: HTTPS only, public hosts only, redirects not followed.
  return safeOutboundFetch(`${url}${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
}

async function authenticatedUser(token: string): Promise<{ id: string; email: string } | null> {
  try {
    const response = await supabaseFetch('/auth/v1/user', token);
    if (!response.ok) return null;
    const user = await response.json();
    if (typeof user?.id !== 'string' || typeof user?.email !== 'string') return null;
    return { id: user.id, email: user.email.trim().toLowerCase() };
  } catch {
    return null;
  }
}

async function storedBooking(token: string, bookingId: string): Promise<any | null> {
  try {
    const response = await supabaseFetch(
      `/rest/v1/studioflow_bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,owner_id,customer_id,payload,status`,
      token,
    );
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  } catch {
    return null;
  }
}

function fail(res: JsonResponder, status: number, error: string, extra: Record<string, unknown> = {}) {
  res.setHeader?.('Cache-Control', 'no-store');
  return res.status(status).json({ success: false, delivered: false, error, ...extra });
}

export async function emailStatusHandler(_req: BookingEmailRequest, res: JsonResponder) {
  const resendApiKey = env('RESEND_API_KEY');
  const fromEmail = env('RESEND_FROM_EMAIL') || 'StudioFlow <onboarding@resend.dev>';
  res.setHeader?.('Cache-Control', 'no-store');
  return res.status(200).json({
    status: 'ok',
    provider: 'resend',
    configured: Boolean(resendApiKey),
    from: fromEmail,
    mode: resendApiKey ? 'live' : 'unconfigured',
  });
}

export async function bookingEmailHandler(req: BookingEmailRequest, res: JsonResponder) {
  if (req.method && req.method !== 'POST') return fail(res, 405, 'POST method required.');
  try {
    const bodyResult = validateBody(req.body, BOOKING_EMAIL_SCHEMA, 32 * 1024);
    if (bodyResult.ok === false) {
      return fail(res, bodyResult.status, bodyResult.status === 413 ? 'The request is too large.' : 'Request body failed validation.');
    }
    const body = bodyResult.data;
    const type = body.type === 'reminder' ? 'reminder' : 'confirmation';
    const bookingRef = cleanText(body.bookingRef, 64);
    if (!UUID.test(bookingRef)) return fail(res, 400, 'A valid booking reference is required.');

    const authorization = header(req, 'authorization');
    const token = /^Bearer\s+\S+/i.test(authorization) ? authorization.replace(/^Bearer\s+/i, '').trim() : '';
    if (!token) return fail(res, 401, 'Sign in before sending booking email.');
    const user = await authenticatedUser(token);
    if (!user) return fail(res, 401, 'Your session expired. Sign in again.');

    // RLS returns the booking only for its owner or customer. No service-role
    // bypass is used, so tenant isolation stays in the database policy layer.
    const booking = await storedBooking(token, bookingRef);
    if (!booking) return fail(res, 404, 'Booking not found for this account.');
    if (booking.owner_id !== user.id && booking.customer_id !== user.id) {
      return fail(res, 403, 'Booking not found for this account.');
    }

    const payload = booking.payload && typeof booking.payload === 'object' ? booking.payload : {};
    const storedRecipient = cleanText(payload.clientEmail, 254).toLowerCase();
    const recipient = storedRecipient || (booking.customer_id === user.id ? user.email : '');
    if (!EMAIL.test(recipient)) return fail(res, 409, 'This booking has no verified recipient email address.');
    // Placeholder addresses used for walk-in bookings must never reach Resend.
    if (recipient.endsWith('@guest.in')) {
      return fail(res, 409, 'This booking has no customer email address. Add a valid email before sending.');
    }
    if (body.to !== undefined && cleanText(body.to, 254).toLowerCase() !== recipient) {
      return fail(res, 403, 'Booking email recipient must match the email saved on the booking.');
    }

    let quotaRetry = 0;
    try {
      quotaRetry = await consumeQuota(`${user.id}:${bookingRef}:${type}`);
    } catch {
      res.setHeader?.('Retry-After', '30');
      return fail(res, 503, 'Email sending is temporarily unavailable. Try again shortly.', { code: 'rate_limit_unavailable', retryAfterSeconds: 30 });
    }
    if (quotaRetry > 0) {
      res.setHeader?.('Retry-After', String(quotaRetry));
      return fail(res, 429, 'Email send limit reached. Try again in a few minutes.', { code: 'rate_limited', retryAfterSeconds: quotaRetry });
    }

    const resendApiKey = env('RESEND_API_KEY');
    // Resend's shared sandbox sender is the documented degrade path for an
    // unconfigured deployment (docs/SECRETS-AND-TOKENS-HARDENING.md), so the
    // Node adapter keeps it instead of refusing to send.
    const fromEmail = env('RESEND_FROM_EMAIL') || 'StudioFlow <onboarding@resend.dev>';
    if (!resendApiKey) {
      return fail(res, 503, 'Email delivery is not configured. Set RESEND_API_KEY before sending customer emails.', {
        notice: 'Email delivery is not configured; no message was sent.',
      });
    }

    // Descriptive fields come from the stored booking first; the body stays a
    // legacy fallback for values older booking records never persisted.
    const salonName = cleanText(payload.salonName || body.salonName || DEFAULT_SALON_NAME, 120);
    const clientName = cleanText(payload.clientName || body.clientName || 'Guest', 120);
    const serviceName = cleanText(payload.serviceName || body.serviceName || 'Salon Service', 160);
    // Never invent a professional name: the template drops the row when unknown.
    const stylistName = cleanText(payload.stylistName || body.stylistName || '', 120);
    const date = cleanText(payload.date || body.date || '', 80);
    const time = cleanText(payload.time || body.time || '', 40);
    const totalAmount = money(payload.servicePrice ?? body.servicePrice);
    const amountPaid = money(payload.amountPaid ?? body.amountPaid);
    const serviceType = cleanText(
      payload.serviceType || payload.service_mode || payload.bookingType || payload.serviceMode || '',
      40,
    );
    const homeAddress = cleanText(
      payload.homeServiceAddress || payload.home_service_address ||
      payload.customerAddress || payload.serviceAddress || '',
      350,
    );
    const homeInstructions = cleanText(
      payload.homeServiceInstructions || payload.home_service_instructions || '',
      500,
    );
    const salonAddress = cleanText([
      body.salonAddress || payload.salonAddress || payload.branchAddress,
      body.salonCity || payload.salonCity,
    ].filter(Boolean).join(', '), 350);
    const salonPhone = cleanText(body.salonPhone || payload.salonPhone || '', 40);

    const email = bookingEmailTemplate({
      bookingId: bookingRef,
      bookingReference: cleanText(payload.bookingReference || bookingRef, 80),
      recipientEmail: recipient,
      customerName: clientName,
      salonName,
      serviceName,
      stylistName,
      date,
      time,
      timeZone: cleanText(payload.timeZone || payload.time_zone || 'Asia/Kolkata', 60),
      totalAmount,
      amountPaid,
      salonAddress,
      salonPhone,
      serviceType,
      homeServiceAddress: homeAddress,
      homeServiceInstructions: homeInstructions,
    }, type === 'reminder');

    const response = await safeOutboundFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromEmail, to: [recipient], subject: email.subject, html: email.html, text: email.text }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = typeof data?.message === 'string' ? data.message : typeof data?.error === 'string' ? data.error : 'Failed to send via Resend';
      return fail(res, 502, message);
    }
    if (typeof data?.id !== 'string') return fail(res, 502, 'Email provider returned an incomplete delivery response.');
    // Resend acceptance is not delivery: only the signed webhook confirms it,
    // which is the contract src/lib/emailService.ts and bookingEmailFeedback()
    // already apply to the Edge function.
    return res.status(200).json({
      success: true,
      delivered: false,
      accepted: true,
      duplicate: false,
      emailId: data.id,
      to: recipient,
      type,
      subject: email.subject,
      notice: 'Email accepted by Resend; delivery will be confirmed by webhook.',
    });
  } catch {
    return fail(res, 500, 'Failed to process booking email.');
  }
}
