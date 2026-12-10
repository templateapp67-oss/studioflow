// Phase 05 — automatic booking confirmation email (customer-facing).
//
// Environment-neutral: rendered by the studioflow-payments receipts worker in
// Deno and bundled directly by the offline Node test harness. Reuses the shared
// NEXORA email shell, row helper and INR formatter so branding, viewport and
// the footer stay identical to the browser-triggered booking emails. This
// module owns the Phase 05 subject (`Booking Confirmed — salon | reference`);
// the legacy browser template and its parity/security suites are untouched.
//
// Rules encoded here (see the Phase 05 spec):
//   - every customer/salon string passes through escapeEmailHtml/cleanEmailText
//   - only https URLs reach an href (safeHttpsUrl); http/javascript/data fail
//   - missing optional fields drop their row instead of rendering "undefined"
//   - amounts are clamped to non-negative finite numbers before formatINR
//   - no auth tokens, phones of third parties, or payment credentials are
//     rendered — only the booking transaction reference when present

import {
  DEFAULT_SALON_NAME,
  cleanEmailText,
  emailRow as row,
  emailShell as shell,
  escapeEmailHtml,
  formatINR,
  type EmailPayload,
} from "./bookingEmailTemplate.ts";

const clean = cleanEmailText;

export type BookingConfirmationInput = {
  bookingId: string;
  bookingReference: string;
  /** Large display code: slot pass, human reference, or short booking id. */
  slotCode: string;
  customerName?: string;
  salonName?: string;
  /** Branch name first, then salon/branch address lines. */
  addressLines?: string[];
  dateLabel?: string;
  startLabel?: string;
  endLabel?: string;
  /** Never invent a professional: the row disappears when empty. */
  stylistName?: string;
  servicesLabel?: string;
  durationMinutes?: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus?: string;
  transactionRef?: string;
  manageUrl?: string;
  calendarUrl?: string;
  policyText?: string;
  supportPhone?: string;
  supportEmail?: string;
  /** Lifecycle notices reuse the same approved template, never a new design. */
  event?: 'rescheduled' | 'cancelled' | 'completed';
};

/** Fallback when the salon never wrote a cancellation policy: no invented notice period. */
export const NEUTRAL_CANCELLATION_POLICY =
  "To cancel or reschedule this booking, contact the salon before your appointment time.";

const VERIFIED_PAYMENT_STATUSES = new Set(["paid_deposit", "paid_full", "partial_paid"]);

/** https-only, no embedded credentials — anything else is dropped. */
export function safeHttpsUrl(value: unknown, maxLength = 2000): string | undefined {
  const raw = clean(value, maxLength);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return undefined;
    if (url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

/** Authenticated customer-app bookings tab. Invalid bases fall back to the canonical origin. */
export function manageBookingsUrl(appBaseUrl: unknown): string {
  const fallback = "https://nexorasalon.online/customer-app?app=1&tab=bookings";
  const base = safeHttpsUrl(appBaseUrl, 300) ?? "https://nexorasalon.online";
  try {
    const url = new URL("/customer-app", base);
    url.searchParams.set("app", "1");
    url.searchParams.set("tab", "bookings");
    return url.toString();
  } catch {
    return fallback;
  }
}

const icsStamp = (date: Date): string =>
  date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

export type CalendarLinkInput = {
  title: string;
  startIso?: string;
  endIso?: string;
  location?: string;
  details?: string;
};

/** Google Calendar template URL (https, fully encoded). Missing/invalid times drop the link. */
export function googleCalendarUrl(input: CalendarLinkInput): string | undefined {
  const start = input.startIso ? new Date(input.startIso) : null;
  const end = input.endIso ? new Date(input.endIso) : null;
  if (!start || !end) return undefined;
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return undefined;
  if (end.getTime() <= start.getTime()) return undefined;
  const url = new URL("https://calendar.google.com/calendar/render");
  url.searchParams.set("action", "TEMPLATE");
  url.searchParams.set("text", clean(input.title, 200) || "Salon appointment");
  url.searchParams.set("dates", `${icsStamp(start)}/${icsStamp(end)}`);
  const location = clean(input.location, 300);
  if (location) url.searchParams.set("location", location);
  const details = clean(input.details, 500);
  if (details) url.searchParams.set("details", details);
  return url.toString();
}

const istDateFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const istTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

function parseDate(value: unknown): Date | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

export function formatIstDate(value: unknown): string | undefined {
  const date = parseDate(value);
  return date ? istDateFormatter.format(date) : undefined;
}

export function formatIstTime(value: unknown): string | undefined {
  const date = parseDate(value);
  return date ? istTimeFormatter.format(date) : undefined;
}

export function bookingConfirmationSubject(input: {
  salonName?: string;
  bookingReference: string;
}): string {
  const salon = clean(input.salonName, 120) || DEFAULT_SALON_NAME;
  const reference = clean(input.bookingReference, 80) || "booking";
  return `Booking Confirmed — ${salon} | ${reference}`;
}

function amount(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? Math.round(numeric * 100) / 100 : 0;
}

function paymentLabels(input: BookingConfirmationInput): { paidLabel: string; dueLabel: string } {
  const paid = amount(input.paidAmount);
  const remaining = amount(input.remainingAmount);
  const status = clean(input.paymentStatus, 40).toLowerCase();
  const paidSuffix = VERIFIED_PAYMENT_STATUSES.has(status)
    ? " · verified"
    : status === "pay_at_salon"
      ? " · pay at salon"
      : "";
  const dueSuffix = status === "pay_at_salon" && remaining > 0 ? " · due at salon" : "";
  return {
    paidLabel: `${formatINR(paid)}${paidSuffix}`,
    dueLabel: `${formatINR(remaining)}${dueSuffix}`,
  };
}

function timeLabel(input: BookingConfirmationInput): string {
  const start = clean(input.startLabel, 40);
  const end = clean(input.endLabel, 40);
  if (start && end) return `${start} – ${end} IST`;
  if (start) return `${start} IST`;
  if (end) return `${end} IST`;
  return "";
}

function addressLabel(input: BookingConfirmationInput): string {
  return (input.addressLines ?? [])
    .map((line) => clean(line, 200))
    .filter(Boolean)
    .join(", ");
}

function supportLabel(input: BookingConfirmationInput): string {
  return [clean(input.supportPhone, 40), clean(input.supportEmail, 120)]
    .filter(Boolean)
    .join(" · ");
}

export function bookingConfirmationEmail(input: BookingConfirmationInput): EmailPayload {
  const salonName = clean(input.salonName, 120) || DEFAULT_SALON_NAME;
  const reference = clean(input.bookingReference, 80) || clean(input.bookingId, 80) || "booking";
  const slotCode = clean(input.slotCode, 80) || reference;
  const customerName = clean(input.customerName, 120);
  const eventTitle = input.event === 'rescheduled' ? 'Appointment Rescheduled'
    : input.event === 'cancelled' ? 'Appointment Cancelled'
    : input.event === 'completed' ? 'Appointment Completed' : 'Booking Confirmed';
  const subject = input.event
    ? `${eventTitle} — ${salonName} | ${reference}`
    : bookingConfirmationSubject({ salonName, bookingReference: reference });
  const { paidLabel, dueLabel } = paymentLabels(input);
  const when = timeLabel(input);
  const dateLabel = clean(input.dateLabel, 80);
  const address = addressLabel(input);
  const stylist = clean(input.stylistName, 120);
  const services = clean(input.servicesLabel, 300);
  const duration = Number(input.durationMinutes);
  const durationLabel = Number.isFinite(duration) && duration > 0
    ? `${Math.round(duration)} min`
    : "";
  const total = amount(input.totalAmount);
  const transaction = clean(input.transactionRef, 80);
  const manageUrl = safeHttpsUrl(input.manageUrl, 500);
  const calendarUrl = input.event === 'cancelled' ? undefined : safeHttpsUrl(input.calendarUrl, 1500);
  const policy = clean(input.policyText, 1200) || NEUTRAL_CANCELLATION_POLICY;
  const support = supportLabel(input);

  const detailRows = [
    row("Booking ID", reference),
    customerName ? row("Customer", customerName) : "",
    address ? row("Address", address) : "",
    dateLabel ? row("Date", dateLabel) : "",
    when ? row("Time", when) : "",
    stylist ? row("Professional", stylist) : "",
    services ? row("Services", services) : "",
    durationLabel ? row("Duration", durationLabel) : "",
    row("Total", formatINR(total)),
    row("Paid", paidLabel),
    row("Remaining due", dueLabel),
    transaction ? row("Transaction", transaction) : "",
  ].filter(Boolean).join("\n");

  const buttons = [
    manageUrl
      ? `<a href="${escapeEmailHtml(manageUrl, 500)}" style="display:inline-block;margin:0 8px 8px 0;padding:11px 18px;background:#6154c8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:700;">Manage booking</a>`
      : "",
    calendarUrl
      ? `<a href="${escapeEmailHtml(calendarUrl, 1500)}" style="display:inline-block;margin:0 8px 8px 0;padding:11px 18px;background:#ffffff;color:#6154c8;border:1px solid #6154c8;text-decoration:none;border-radius:8px;font-size:14px;font-weight:700;">Add to calendar</a>`
      : "",
  ].filter(Boolean).join("");

  const html = shell(
    subject,
    input.event === 'cancelled' ? 'Your salon appointment has been cancelled.' : 'Your salon appointment is confirmed.',
    `<style>@media (max-width:620px){.nexora-slot-code{font-size:22px!important;letter-spacing:2px!important;}}</style>
     <h1 style="font-size:24px;line-height:1.25;margin:0 0 12px;">${eventTitle}</h1>
     <p>Namaste <strong>${escapeEmailHtml(customerName || "there")}</strong>,</p>
     <p>Your appointment at <strong>${escapeEmailHtml(salonName)}</strong> ${input.event === 'cancelled' ? 'has been cancelled. Keep this email as your cancellation record.' : input.event === 'rescheduled' ? 'has been rescheduled. Use the replacement slot pass below.' : 'is confirmed. Keep this email for your visit.'}</p>
     <div style="margin:18px 0;padding:16px 12px;text-align:center;background:#f4f2ff;border:1px solid #d9d4ff;border-radius:12px;">
       <p style="margin:0 0 6px;color:#6154c8;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Booking code</p>
       <p class="nexora-slot-code" style="margin:0;font-size:28px;font-weight:700;letter-spacing:4px;color:#242433;">${escapeEmailHtml(slotCode)}</p>
     </div>
     <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
       ${detailRows}
     </table>
     ${buttons ? `<p style="margin:20px 0 4px;">${buttons}</p>` : ""}
     <h2 style="font-size:16px;margin:22px 0 6px;">Cancellation &amp; rescheduling</h2>
     <p style="margin:0;white-space:pre-line;font-size:14px;line-height:1.6;color:#444455;">${escapeEmailHtml(policy, 1200)}</p>
     ${support ? `<p style="margin:16px 0 0;font-size:14px;color:#444455;">Support: ${escapeEmailHtml(support)}</p>` : ""}
     <p style="margin:18px 0 0;color:#777788;font-size:13px;">${input.event === 'cancelled' ? 'This slot pass is no longer active.' : 'Show the booking code at the salon. Thank you for choosing NEXORA!'}</p>`,
  );

  const text = [
    `NEXORA — ${eventTitle.toUpperCase()}`,
    `Hello ${customerName || "there"}`,
    `Booking ID: ${reference}`,
    `Slot Pass: ${slotCode}`,
    input.event === 'cancelled' ? 'This slot pass is no longer active.' : '',
    `Salon: ${salonName}`,
    address ? `Address: ${address}` : "",
    dateLabel ? `Date: ${dateLabel}` : "",
    when ? `Time: ${when}` : "",
    stylist ? `Professional: ${stylist}` : "",
    services ? `Services: ${services}` : "",
    durationLabel ? `Duration: ${durationLabel}` : "",
    `Total: ${formatINR(total)}`,
    `Paid: ${paidLabel}`,
    `Due: ${dueLabel}`,
    transaction ? `Transaction: ${transaction}` : "",
    manageUrl ? `Manage booking: ${manageUrl}` : "",
    calendarUrl ? `Add to calendar: ${calendarUrl}` : "",
    `Cancellation & rescheduling: ${policy}`,
    support ? `Support: ${support}` : "",
    "Thank you for choosing NEXORA!",
  ].filter(Boolean).join("\n");

  return { subject, html, text };
}
