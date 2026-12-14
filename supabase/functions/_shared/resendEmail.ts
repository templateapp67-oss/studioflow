// Server-only Resend transport and durable send bookkeeping.
// Customer-facing templates live in bookingEmailTemplate.ts so the Node/Vercel
// booking-email handler renders the exact same subject, HTML and text.
// Do not import this module from browser code. Never pass OTPs through the outbox.

import {
  cleanEmailText,
  emailRow as row,
  emailShell as shell,
  escapeEmailHtml,
  formatINR,
  type EmailPayload,
} from "./bookingEmailTemplate.ts";

export {
  DEFAULT_SALON_NAME,
  bookingEmailTemplate,
  displayDate,
  escapeEmailHtml,
  formatINR,
} from "./bookingEmailTemplate.ts";
export type { BookingEmailData, EmailPayload } from "./bookingEmailTemplate.ts";

const clean = cleanEmailText;

type SendResult = {
  success: boolean;
  delivered: false;
  accepted?: boolean;
  duplicate?: boolean;
  suppressed?: boolean;
  emailId?: string;
  status?: string;
  notice?: string;
  error?: string;
  retryable?: boolean;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;


export type TransactionalEmailAttachmentReference = {
  bucket: "subscription-invoices";
  path: string;
  filename: string;
  contentType: "application/pdf";
};

export type ResendEmailAttachment = {
  filename: string;
  content: string;
  content_type: "application/pdf";
};

export class EmailAttachmentUnavailable extends Error {
  constructor() {
    super("EMAIL_ATTACHMENT_UNAVAILABLE");
    this.name = "EmailAttachmentUnavailable";
  }
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

export async function loadTransactionalEmailAttachments(
  db: any,
  references: unknown,
): Promise<ResendEmailAttachment[]> {
  if (references === undefined || references === null) return [];
  if (!Array.isArray(references) || references.length > 2) {
    throw new Error("INVALID_EMAIL_ATTACHMENT_REFERENCE");
  }
  const attachments: ResendEmailAttachment[] = [];
  for (const reference of references) {
    if (
      !reference || typeof reference !== "object" ||
      reference.bucket !== "subscription-invoices" ||
      typeof reference.path !== "string" ||
      !/^(?:live|test)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Z0-9-]+\.pdf$/i.test(reference.path) ||
      typeof reference.filename !== "string" ||
      !/^[A-Z0-9._-]{1,120}\.pdf$/i.test(reference.filename) ||
      reference.contentType !== "application/pdf"
    ) {
      throw new Error("INVALID_EMAIL_ATTACHMENT_REFERENCE");
    }
    const { data, error } = await db.storage.from("subscription-invoices").download(reference.path);
    if (error || !data) throw new EmailAttachmentUnavailable();
    if (data.size < 1 || data.size > 5 * 1024 * 1024) {
      throw new Error("INVALID_EMAIL_ATTACHMENT_SIZE");
    }
    attachments.push({
      filename: reference.filename,
      content: base64(new Uint8Array(await data.arrayBuffer())),
      content_type: "application/pdf",
    });
  }
  return attachments;
}



export type PaymentReceiptData = {
  bookingId: string;
  paymentId: string;
  recipientEmail: string;
  customerName: string;
  salonName: string;
  bookingReference: string;
  invoiceNumber?: string;
  paymentDate: string;
  paymentMethod?: string;
  transactionAmount: number;
  totalAmount: number;
  amountPaidToDate: number;
  balanceDue: number;
  depositPercent?: number;
};

export function paymentReceiptTemplate(p: PaymentReceiptData): EmailPayload {
  const subject = `Payment receipt — ${clean(p.paymentId, 80)}`;
  const html = shell(subject, "Your Nexora salon payment has been recorded.",
    `<h1 style="font-size:24px;margin:0 0 12px;">Payment received</h1>
     <p>Namaste <strong>${escapeEmailHtml(p.customerName || "there")}</strong>,</p>
     <p>Your payment to <strong>${escapeEmailHtml(p.salonName)}</strong> has been successfully recorded.</p>
     <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
       ${row("Booking reference", p.bookingReference)}
       ${p.invoiceNumber ? row("Invoice reference", p.invoiceNumber) : ""}
       ${row("Payment reference", p.paymentId)}
       ${row("Payment date", p.paymentDate)}
       ${p.paymentMethod ? row("Payment method", p.paymentMethod) : ""}
       ${row("This payment", formatINR(p.transactionAmount))}
       ${p.depositPercent ? row("Advance deposit", `${p.depositPercent}%`) : ""}
       ${row("Booking total", formatINR(p.totalAmount))}
       ${row("Total paid to date", formatINR(p.amountPaidToDate))}
       ${row("Balance due", formatINR(p.balanceDue))}
     </table>
     <p style="margin-top:20px;color:#16845b;font-weight:700;">${p.balanceDue > 0 ? "Advance payment recorded" : "Payment complete"}</p>
     <p style="font-size:13px;color:#777;">Keep this email as your payment receipt. This receipt confirms only the payment shown above.</p>`);
  const text = [
    "NEXORA SALONOS — Payment receipt",
    `Salon: ${clean(p.salonName)}`,
    `Booking: ${clean(p.bookingReference)}`,
    p.invoiceNumber ? `Invoice: ${clean(p.invoiceNumber)}` : "",
    `Payment reference: ${clean(p.paymentId)}`,
    `Payment date: ${clean(p.paymentDate)}`,
    p.paymentMethod ? `Method: ${clean(p.paymentMethod)}` : "",
    `This payment: ${formatINR(p.transactionAmount)}`,
    `Booking total: ${formatINR(p.totalAmount)}`,
    `Total paid: ${formatINR(p.amountPaidToDate)}`,
    `Balance due: ${formatINR(p.balanceDue)}`,
  ].filter(Boolean).join("\n");
  return { subject, html, text };
}


function safeCode(value: unknown): string {
  return clean(value, 80).toLowerCase().replace(/[^a-z0-9_.-]/g, "_") || "send_failed";
}

async function saveFailure(db: any, eventKey: string, code: string, retryable: boolean): Promise<void> {
  const { error } = await db.rpc("studioflow_email_mark_failed", {
    p_event_key: eventKey,
    p_error_code: safeCode(code),
    p_retryable: retryable,
  });
  if (error) throw new Error("EMAIL_OUTBOX_FAILURE_UPDATE_FAILED");
}

export async function sendTransactionalEmail(
  db: any,
  input: {
    eventKey: string;
    kind: "booking_confirmation" | "booking_reminder" | "payment_receipt" | "subscription_payment_success";
    recipientEmail: string;
    bookingId?: string;
    paymentId?: string;
    content: EmailPayload;
    attachments?: TransactionalEmailAttachmentReference[];
  },
): Promise<SendResult> {
  const recipient = clean(input.recipientEmail, 254).toLowerCase();
  if (!EMAIL_RE.test(recipient)) return { success: false, delivered: false, error: "No valid customer email is available." };
  if (!input.eventKey || input.eventKey.length > 200) return { success: false, delivered: false, error: "Invalid email event key." };

  const { data: suppression, error: suppressionError } = await db
    .from("studioflow_email_suppressions")
    .select("email_address")
    .eq("email_address", recipient)
    .maybeSingle();
  if (suppressionError) return { success: false, delivered: false, retryable: true, error: "Email suppression check is unavailable." };
  if (suppression) return { success: false, delivered: false, suppressed: true, error: "This address is suppressed by a previous bounce or complaint." };

  if (input.kind === "subscription_payment_success" && (input.attachments?.length ?? 0) > 1) {
    return { success: false, delivered: false, error: "Subscription payment receipts allow at most one separately issued invoice PDF." };
  }

  const payload = {
    subject: input.content.subject,
    html: input.content.html,
    text: input.content.text,
    ...(input.attachments?.length ? { attachments: input.attachments } : {}),
  };
  const { data: claim, error: claimError } = await db.rpc("studioflow_email_claim", {
    p_event_key: input.eventKey,
    p_kind: input.kind,
    p_recipient_email: recipient,
    p_email_payload: payload,
    p_booking_id: input.bookingId ?? null,
    p_payment_id: input.paymentId ?? null,
  });
  if (claimError) return { success: false, delivered: false, retryable: true, error: "Email outbox is unavailable." };
  if (claim?.claimed !== true) {
    const status = String(claim?.status || "unknown");
    const completed = ["sent", "delivered"].includes(status);
    const suppressed = ["bounced", "complained", "suppressed"].includes(status);
    // Older claim definitions do not return the row's retryable flag, so a
    // failed-but-retryable outbox row would be misread as terminal. Read the
    // row's own flag on this duplicate path only.
    let existingRetryable = claim?.retryable === true;
    if (!completed && !suppressed && !existingRetryable && status === "failed") {
      const { data: existing } = await db
        .from("studioflow_transactional_email_outbox")
        .select("status,retryable")
        .eq("event_key", input.eventKey)
        .maybeSingle();
      existingRetryable = existing?.retryable === true;
    }
    return {
      success: completed,
      delivered: false,
      accepted: completed,
      duplicate: true,
      suppressed,
      status,
      notice: completed
        ? "This notification was already accepted by the email provider."
        : suppressed
          ? "This recipient is suppressed or the previous message was rejected."
          : "This notification is already being processed or is waiting for retry.",
      error: completed || suppressed ? undefined : "The existing email attempt has not completed.",
      retryable: !completed && !suppressed && (existingRetryable || ["pending", "sending", "unknown"].includes(status)),
    };
  }

  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const from = Deno.env.get("RESEND_FROM_EMAIL")?.trim();
  const replyTo = Deno.env.get("RESEND_REPLY_TO")?.trim();
  if (!apiKey || !from) {
    await saveFailure(db, input.eventKey, "resend_not_configured", true);
    return { success: false, delivered: false, accepted: true, error: "Email is queued until Resend is configured." };
  }

  try {
    const attachments = await loadTransactionalEmailAttachments(db, input.attachments);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `nexora/${input.eventKey}`,
      },
      body: JSON.stringify({
        from,
        to: [recipient],
        reply_to: replyTo ? [replyTo] : undefined,
        subject: input.content.subject,
        html: input.content.html,
        text: input.content.text,
        ...(attachments.length ? { attachments } : {}),
        tags: [
          { name: "application", value: "nexora-salonos" },
          { name: "email_kind", value: input.kind },
        ],
      }),
      signal: AbortSignal.timeout(12000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || typeof result?.id !== "string") {
      const code = safeCode(result?.name || result?.code || `http_${response.status}`);
      const retryable = response.status === 429 || response.status >= 500 || response.status === 0 || (response.status === 409 && result?.name === "concurrent_idempotent_requests");
      await saveFailure(db, input.eventKey, code, retryable);
      return { success: false, delivered: false, accepted: retryable, retryable, error: retryable ? "Email is queued for retry after a temporary provider failure." : "Email provider rejected the message; the outbox records the failure." };
    }

    const { error: updateError } = await db.rpc("studioflow_email_mark_sent", {
      p_event_key: input.eventKey,
      p_resend_email_id: result.id,
    });
    if (updateError) {
      // The provider may have accepted the email. A retry will reuse the same
      // idempotency key and retrieve the original provider result.
      return { success: false, delivered: false, accepted: true, retryable: true, emailId: result.id, error: "Email was accepted, but delivery tracking could not be saved." };
    }
    return { success: true, delivered: false, accepted: true, emailId: result.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const attachmentUnavailable = error instanceof EmailAttachmentUnavailable;
    const permanentAttachmentError = message === "INVALID_EMAIL_ATTACHMENT_REFERENCE" || message === "INVALID_EMAIL_ATTACHMENT_SIZE";
    const retryable = attachmentUnavailable || !permanentAttachmentError;
    const errorCode = attachmentUnavailable ? "invoice_attachment_unavailable" :
      permanentAttachmentError ? message.toLowerCase() : "network_or_timeout";
    await saveFailure(db, input.eventKey, errorCode, retryable);
    return {
      success: false,
      delivered: false,
      accepted: true,
      error: attachmentUnavailable
        ? "Invoice attachment is temporarily unavailable; email retry is queued."
        : permanentAttachmentError
          ? "The invoice attachment reference or file is invalid; the outbox records the failure."
          : "Email provider is temporarily unavailable; retry is queued.",
    };
  }
}
