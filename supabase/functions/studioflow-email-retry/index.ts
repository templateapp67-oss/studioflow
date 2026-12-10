import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import { loadTransactionalEmailAttachments } from "../_shared/resendEmail.ts";
import { bookingEmailInput, bookingEmailTemplate } from "../_shared/bookingEmailTemplate.ts";
import { safeLogger } from "../_shared/safeLogger.ts";

function serviceKey(): string {
  const direct = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (direct) return direct;
  try {
    const parsed = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    return typeof parsed?.default === "string" ? parsed.default : "";
  } catch {
    return "";
  }
}

function equalSecret(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const url = Deno.env.get("SUPABASE_URL")?.trim() || "";
const key = serviceKey();
const workerToken = Deno.env.get("EMAIL_RETRY_WORKER_TOKEN")?.trim() || "";
const resendKey = Deno.env.get("RESEND_API_KEY")?.trim() || "";
const from = Deno.env.get("RESEND_FROM_EMAIL")?.trim() || "";
const replyTo = Deno.env.get("RESEND_REPLY_TO")?.trim() || "";
if (!url || !key || !workerToken || !resendKey || !from) {
  throw new Error("Transactional email retry worker configuration is incomplete");
}

const db = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const supplied = req.headers.get("x-email-worker-token") || "";
  if (!equalSecret(supplied, workerToken)) return new Response("Unauthorized", { status: 401 });

  const { data: jobs, error: claimError } = await db.rpc("studioflow_email_claim_due", {
    p_limit: 20,
  });
  if (claimError) return new Response("Email retry queue unavailable", { status: 500 });

  let sent = 0;
  let deferred = 0;
  for (const job of Array.isArray(jobs) ? jobs : []) {
    const eventKey = String(job.event_key || "");
    const recipient = String(job.recipient_email || "").trim().toLowerCase();
    const payload = job.email_payload || {};

    // Scheduled 24-hour reminders carry booking data, not pre-rendered HTML.
    // Render with the shared template only after checking the live revision and
    // status: a claimed row can become stale while the provider is in flight.
    if (job.kind === "booking_reminder" && payload.bookingData && typeof payload.bookingData === "object") {
      const reminder = payload.bookingData;
      const { data: current, error: currentError } = await db
        .from("studioflow_bookings")
        .select("id,status,slot_revision,starts_at,ends_at")
        .eq("id", String(job.booking_id || ""))
        .maybeSingle();
      const now = Date.now();
      const start = Date.parse(String(current?.starts_at || ""));
      const end = Date.parse(String(current?.ends_at || ""));
      if (currentError) {
        await db.rpc("studioflow_email_mark_failed", {
          p_event_key: eventKey, p_error_code: "reminder_verification_unavailable", p_retryable: true,
        });
        deferred++;
        continue;
      }
      if (!current || current.status !== "confirmed"
        || Number(current.slot_revision) !== Number(reminder.slotRevision)
        || !Number.isFinite(start) || start <= now || start > now + 24 * 60 * 60 * 1000
        || !Number.isFinite(end) || end <= now) {
        await db.rpc("studioflow_email_mark_failed", {
          p_event_key: eventKey, p_error_code: "stale_booking_reminder", p_retryable: false,
        });
        deferred++;
        continue;
      }
      const template = bookingEmailTemplate(bookingEmailInput({
        bookingId: String(job.booking_id || ""),
        bookingReference: reminder.bookingReference,
        recipientEmail: recipient,
        payload: reminder.payload,
      }), true);
      payload.subject = template.subject;
      payload.html = template.html;
      payload.text = template.text;
    }

    const { data: suppression, error: suppressionError } = await db
      .from("studioflow_email_suppressions")
      .select("email_address")
      .eq("email_address", recipient)
      .maybeSingle();

    if (suppressionError) {
      await db.rpc("studioflow_email_mark_failed", {
        p_event_key: eventKey, p_error_code: "suppression_check_unavailable", p_retryable: true,
      });
      deferred++;
      continue;
    }
    if (suppression) {
      await db.rpc("studioflow_email_mark_suppressed", { p_event_key: eventKey });
      deferred++;
      continue;
    }
    if (job.kind === "subscription_payment_success" && (!Array.isArray(payload.attachments) || payload.attachments.length !== 1)) {
      await db.rpc("studioflow_email_mark_failed", {
        p_event_key: eventKey, p_error_code: "subscription_invoice_attachment_missing", p_retryable: false,
      });
      safeLogger.error("Subscription payment email cannot send without its issued invoice", "SUBSCRIPTION_INVOICE_ATTACHMENT_MISSING");
      deferred++;
      continue;
    }
    if (!payload.subject || !payload.html || !payload.text || !recipient || !eventKey) {
      await db.rpc("studioflow_email_mark_failed", {
        p_event_key: eventKey, p_error_code: "invalid_queued_payload", p_retryable: false,
      });
      deferred++;
      continue;
    }

    try {
      const attachments = await loadTransactionalEmailAttachments(db, payload.attachments);
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `nexora/${eventKey}`,
        },
        body: JSON.stringify({
          from,
          to: [recipient],
          reply_to: replyTo ? [replyTo] : undefined,
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
          ...(attachments.length ? { attachments } : {}),
          tags: [
            { name: "application", value: "nexora-salonos" },
            { name: "email_kind", value: String(job.kind || "transactional") },
          ],
        }),
        signal: AbortSignal.timeout(12000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result?.id !== "string") {
        const retryable = response.status === 429 || response.status >= 500;
        await db.rpc("studioflow_email_mark_failed", {
          p_event_key: eventKey,
          p_error_code: String(result?.name || `http_${response.status}`).toLowerCase().replace(/[^a-z0-9_.-]/g, "_").slice(0, 80) || "send_failed",
          p_retryable: retryable,
        });
        deferred++;
        continue;
      }
      const { error: markError } = await db.rpc("studioflow_email_mark_sent", {
        p_event_key: eventKey, p_resend_email_id: result.id,
      });
      if (markError) {
        // Outbox remains sending; a recovery claim reuses the same Resend key.
        deferred++;
        continue;
      }
      sent++;
    } catch (error) {
      // Invoice attachment failures can only occur on subscription jobs
      // (the only kind carrying attachments); other kinds record the
      // generic network/timeout code so outbox diagnostics stay truthful.
      const errorCode = error instanceof Error && error.message === "INVALID_EMAIL_ATTACHMENT_REFERENCE"
        ? "invalid_invoice_attachment_reference"
        : error instanceof Error && error.message === "INVALID_EMAIL_ATTACHMENT_SIZE"
          ? "invalid_invoice_attachment_size"
          : job.kind === "subscription_payment_success" ? "invoice_attachment_or_network_unavailable" : "network_or_timeout";
      await db.rpc("studioflow_email_mark_failed", {
        p_event_key: eventKey, p_error_code: errorCode,
        p_retryable: errorCode === "invoice_attachment_or_network_unavailable" || errorCode === "network_or_timeout",
      });
      safeLogger.error("Transactional email send deferred", errorCode);
      deferred++;
    }
  }

  const { data: paymentJobs, error: paymentJobsError } = await db.rpc(
    "claim_subscription_payment_success_email_jobs",
    { p_limit: 10 },
  );
  if (paymentJobsError) {
    return Response.json({ processed: sent + deferred, accepted: sent, deferred, subscriptionEmailQueueError: true }, { status: 500 });
  }

  let subscriptionAccepted = 0;
  let subscriptionDeferred = 0;
  for (const paymentJob of Array.isArray(paymentJobs) ? paymentJobs : []) {
    const paymentId = String(paymentJob.payment_id || "");
    if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      await db.rpc("finish_subscription_payment_success_email_job", {
        p_payment_id: paymentId,
        p_success: false,
        p_retryable: false,
        p_error_code: "invalid_payment_job",
        p_resend_email_id: null,
      });
      subscriptionDeferred++;
      continue;
    }

    try {
      const response = await fetch(
        url.replace(/\/+$/, "") + "/functions/v1/studioflow-subscriptions",
        {
          method: "POST",
          headers: {
            apikey: key,
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
            "x-email-worker-token": workerToken,
          },
          body: JSON.stringify({
            action: "retry_subscription_payment_success_email",
            payment_id: paymentId,
          }),
          signal: AbortSignal.timeout(25000),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        await db.rpc("finish_subscription_payment_success_email_job", {
          p_payment_id: paymentId,
          p_success: false,
          p_retryable: response.status === 429 || response.status >= 500,
          p_error_code: "subscription_email_dispatch_http_" + response.status,
          p_resend_email_id: null,
        });
        subscriptionDeferred++;
        continue;
      }
      if (result?.sent === true || result?.success === true) subscriptionAccepted++;
      else subscriptionDeferred++;
    } catch {
      await db.rpc("finish_subscription_payment_success_email_job", {
        p_payment_id: paymentId,
        p_success: false,
        p_retryable: true,
        p_error_code: "subscription_email_dispatch_unavailable",
        p_resend_email_id: null,
      });
      subscriptionDeferred++;
    }
  }

  return Response.json({
    processed: sent + deferred + subscriptionAccepted + subscriptionDeferred,
    accepted: sent + subscriptionAccepted,
    deferred: deferred + subscriptionDeferred,
    subscriptionEmailJobs: subscriptionAccepted + subscriptionDeferred,
  });
});
