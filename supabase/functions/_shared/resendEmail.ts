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


export type SubscriptionPaymentSuccessData = {
  recipientName: string;
  planName: string;
  billingCycle: string;
  amountPaise: number;
  currency: string;
  paymentId: string;
  orderId: string;
  paymentDate: string;
  startsAt: string;
  endsAt: string;
  duration: string;
  includedFeatures: string[];
  quotaDetails: string[];
  commissionBps: number;
  invoiceNumber: string;
  invoiceIssuedAt: string;
};

export function subscriptionPaymentSuccessTemplate(p: SubscriptionPaymentSuccessData): EmailPayload {
  const subject = "Payment successful — " + clean(p.planName, 80) + " subscription confirmed";
  const amount = formatINR(p.amountPaise / 100);
  const featureItems = p.includedFeatures.map((feature) =>
    "<li style=\"margin:0 0 6px;\">" + escapeEmailHtml(feature) + "</li>"
  ).join("");
  const quotaItems = p.quotaDetails.map((quota) =>
    "<li style=\"margin:0 0 6px;\">" + escapeEmailHtml(quota) + "</li>"
  ).join("");
  const html = shell(subject, "Thank you. Your NEXORA SalonOS subscription payment is confirmed.",
    "<h1 style=\"font-size:24px;margin:0 0 12px;\">Thank you — payment successful</h1>" +
    "<p>Namaste <strong>" + escapeEmailHtml(p.recipientName || "there") + "</strong>,</p>" +
    "<p>We have confirmed your subscription payment and activated the plan shown below. Your GST invoice is attached to this email as a PDF.</p>" +
    "<h2 style=\"font-size:18px;margin:24px 0 8px;\">Payment details</h2>" +
    "<table role=\"presentation\" width=\"100%\" border=\"0\" cellspacing=\"0\" cellpadding=\"0\">" +
    row("Amount paid", amount) +
    row("Payment reference", p.paymentId) +
    row("Razorpay order ID", p.orderId) +
    row("Payment date and time (IST)", p.paymentDate) +
    row("Invoice number", p.invoiceNumber) +
    row("Invoice issued", p.invoiceIssuedAt) +
    "</table>" +
    "<h2 style=\"font-size:18px;margin:24px 0 8px;\">Your plan and validity</h2>" +
    "<table role=\"presentation\" width=\"100%\" border=\"0\" cellspacing=\"0\" cellpadding=\"0\">" +
    row("Plan", p.planName) +
    row("Billing cycle", p.billingCycle) +
    row("Valid from", p.startsAt) +
    row("Expires / renewal date", p.endsAt) +
    row("Term duration", p.duration) +
    "</table>" +
    "<h2 style=\"font-size:18px;margin:24px 0 8px;\">Included features and benefits</h2>" +
    "<ul style=\"padding-left:22px;margin:8px 0;\">" + featureItems + "</ul>" +
    (quotaItems ? "<h2 style=\"font-size:18px;margin:24px 0 8px;\">Plan limits and allowances</h2><ul style=\"padding-left:22px;margin:8px 0;\">" + quotaItems + "</ul>" : "") +
    "<p style=\"margin-top:20px;color:#16845b;font-weight:700;\">" +
      (p.commissionBps === 0 ? "Your plan includes zero per-booking platform commission." : "Platform commission is " + (p.commissionBps / 100) + "%.") +
    "</p>" +
    "<p style=\"font-size:13px;color:#777;\">The attached PDF contains the invoice and GST breakup recorded for this payment. Keep it for your accounts.</p>"
  );
  const text = [
    "NEXORA SALONOS — PAYMENT SUCCESS",
    "Thank you, " + clean(p.recipientName || "there", 120) + ". Your subscription payment is confirmed.",
    "Amount paid: " + amount + " " + p.currency,
    "Payment reference: " + clean(p.paymentId, 80),
    "Razorpay order ID: " + clean(p.orderId, 80),
    "Payment date and time (IST): " + clean(p.paymentDate, 100),
    "Invoice number: " + clean(p.invoiceNumber, 100),
    "Invoice issued: " + clean(p.invoiceIssuedAt, 100),
    "Plan: " + clean(p.planName, 80),
    "Billing cycle: " + clean(p.billingCycle, 80),
    "Valid from: " + clean(p.startsAt, 100),
    "Expires / renewal date: " + clean(p.endsAt, 100),
    "Term duration: " + clean(p.duration, 80),
    "Included features and benefits:",
    ...p.includedFeatures.map((feature) => "- " + clean(feature, 160)),
    p.quotaDetails.length ? "Plan limits and allowances:" : "",
    ...p.quotaDetails.map((quota) => "- " + clean(quota, 160)),
    p.commissionBps === 0 ? "Platform commission: 0%." : "Platform commission: " + (p.commissionBps / 100) + "%.",
    "Your GST invoice PDF is attached.",
  ].filter(Boolean).join("\n");
  return { subject, html, text };
}

function safeCode(value: unknown): string {
  return clean(value, 80).toLowerCase().replace(/[^a-z0-9_.-]/g, "_") || "send_failed";
}

async function saveFailure(db: any, eventKey: string, code: string, retryable: boolean): Promise<void> {
  await db.rpc("studioflow_email_mark_failed", {
    p_event_key: eventKey,
    p_error_code: safeCode(code),
    p_retryable: retryable,
  });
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
    attachments?: Array<{ filename: string; content: string; content_type?: string }>;
  },
): Promise<SendResult> {
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const from = Deno.env.get("RESEND_FROM_EMAIL")?.trim();
  const replyTo = Deno.env.get("RESEND_REPLY_TO")?.trim();
  if (!apiKey || !from) return { success: false, delivered: false, error: "Resend sender is not configured." };

  const recipient = clean(input.recipientEmail, 254).toLowerCase();
  if (!EMAIL_RE.test(recipient)) return { success: false, delivered: false, error: "No valid customer email is available." };
  if (!input.eventKey || input.eventKey.length > 200) return { success: false, delivered: false, error: "Invalid email event key." };

  const { data: suppression, error: suppressionError } = await db
    .from("studioflow_email_suppressions")
    .select("email_address")
    .eq("email_address", recipient)
    .maybeSingle();
  if (suppressionError) return { success: false, delivered: false, error: "Email suppression check is unavailable." };
  if (suppression) return { success: false, delivered: false, suppressed: true, error: "This address is suppressed by a previous bounce or complaint." };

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
  if (claimError) return { success: false, delivered: false, error: "Email outbox is unavailable." };
  if (claim?.claimed !== true) {
    const status = String(claim?.status || "unknown");
    const completed = ["sent", "delivered"].includes(status);
    const suppressed = ["bounced", "complained", "suppressed"].includes(status);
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
      retryable: !completed && !suppressed && (["pending", "sending", "unknown"].includes(status) || claim?.retryable === true),
    };
  }

  try {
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
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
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
      return { success: false, delivered: false, retryable, error: retryable ? "Email provider is temporarily unavailable." : "Email provider rejected the message." };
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
  } catch {
    await saveFailure(db, input.eventKey, "network_or_timeout", true);
    return { success: false, delivered: false, error: "Email provider is temporarily unavailable." };
  }
}
