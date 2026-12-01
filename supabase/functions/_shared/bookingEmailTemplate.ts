// Environment-neutral transactional email templates shared by the Deno Edge
// Functions and the legacy Node/Vercel booking-email handler.
// No Deno, Node, network or environment access belongs in this module: it must
// typecheck under both tsconfig.json (Node) and tsconfig.edge.json (Deno).

export type EmailPayload = { subject: string; html: string; text: string };

export const cleanEmailText = (value: unknown, max = 300): string =>
  String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

const clean = cleanEmailText;

export function escapeEmailHtml(value: unknown, max = 500): string {
  return clean(value, max).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]!);
}

export function formatINR(value: unknown): string {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Invalid INR amount");
  return new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR",
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(amount);
}

export function displayDate(date: unknown, time: unknown, timeZone = "Asia/Kolkata"): string {
  const d = clean(date, 80);
  const t = clean(time, 40);
  if (d || t) return [d, t].filter(Boolean).join(" · ") + (timeZone === "Asia/Kolkata" ? " IST" : "");
  return "To be confirmed by the salon";
}

export function emailShell(title: string, preview: string, content: string): string {
  return `<!DOCTYPE html>
<html lang="en-IN" dir="ltr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeEmailHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f9;color:#252535;font-family:Arial,Helvetica,sans-serif;">
<div lang="en-IN" dir="ltr" style="padding:24px 12px;">
<span style="display:none!important;max-height:0;overflow:hidden;opacity:0;">${escapeEmailHtml(preview)}</span>
<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
<tr><td align="center">
<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #e8e8ef;border-radius:14px;">
<tr><td style="padding:26px 26px 12px;"><p style="margin:0;color:#6154c8;font-size:19px;font-weight:700;letter-spacing:.3px;">NEXORA SALONOS</p></td></tr>
<tr><td style="padding:12px 26px 28px;line-height:1.6;">${content}</td></tr>
<tr><td style="padding:18px 26px;background:#fafaff;color:#777788;font-size:12px;line-height:1.6;">
This is a service notification about your salon appointment or payment. For assistance, reply to this email or contact the salon directly.<br>© NEXORA SalonOS
</td></tr></table></td></tr></table>
</div></body></html>`;
}

export function emailRow(label: string, value: unknown): string {
  return `<tr><td style="padding:9px 0;color:#737383;font-size:14px;border-bottom:1px solid #f0f0f4;">${escapeEmailHtml(label)}</td>
<td align="right" style="padding:9px 0;color:#242433;font-size:14px;font-weight:600;border-bottom:1px solid #f0f0f4;">${escapeEmailHtml(value)}</td></tr>`;
}

// Internal aliases keep the template body identical to the pre-split module.
const shell = emailShell;
const row = emailRow;

/**
 * Single fallback for every runtime that renders a booking email. Node and Edge
 * used different salon names here, so the same malformed booking produced two
 * different customer emails depending on which path sent it.
 */
export const DEFAULT_SALON_NAME = "NEXORA Salon";

export type BookingEmailData = {
  bookingId: string;
  bookingReference: string;
  recipientEmail: string;
  customerName: string;
  salonName: string;
  serviceName: string;
  stylistName?: string;
  date?: string;
  time?: string;
  timeZone?: string;
  totalAmount: number;
  amountPaid: number;
  salonAddress?: string;
  salonPhone?: string;
  serviceType?: string;
  homeServiceAddress?: string;
  homeServiceInstructions?: string;
};

export function bookingEmailTemplate(b: BookingEmailData, reminder = false): EmailPayload {
  const salonName = clean(b.salonName, 200) || DEFAULT_SALON_NAME;
  const isHome = /home|at_home|home_service/i.test(b.serviceType || "");
  const homeAddress = clean(b.homeServiceAddress, 350);
  const homeDetails = isHome
    ? `<h2 style="font-size:16px;margin:20px 0 8px;">Home service details</h2>
       <p style="margin:4px 0;">${escapeEmailHtml(homeAddress || "The salon will confirm the service address.")}</p>
       ${b.homeServiceInstructions ? `<p style="margin:4px 0;color:#666;">Instructions: ${escapeEmailHtml(b.homeServiceInstructions, 500)}</p>` : ""}`
    : "";
  const address = isHome ? "" : clean(b.salonAddress, 350);
  const balance = Math.max(0, Number(b.totalAmount) - Number(b.amountPaid));
  const subject = reminder
    ? `Appointment reminder — ${clean(b.bookingReference, 60)}`
    : `Booking confirmed — ${clean(b.bookingReference, 60)}`;
  const html = shell(subject, reminder ? "A reminder about your upcoming salon appointment." : "Your salon appointment is confirmed.",
    `<h1 style="font-size:24px;line-height:1.25;margin:0 0 12px;">${reminder ? "Your appointment is coming up" : "Your appointment is confirmed"}</h1>
     <p>Namaste <strong>${escapeEmailHtml(b.customerName || "there")}</strong>,</p>
     <p>${reminder ? "This is a reminder for your appointment at" : "Your appointment at"} <strong>${escapeEmailHtml(salonName)}</strong>.</p>
     <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
       ${row("Booking reference", b.bookingReference)}
       ${row("Service", b.serviceName)}
       ${b.stylistName ? row("Professional", b.stylistName) : ""}
       ${row("Date and time", displayDate(b.date, b.time, b.timeZone))}
       ${row("Service type", isHome ? "Home service" : "At salon")}
       ${!isHome && address ? row("Salon address", address) : ""}
       ${row("Service total", formatINR(b.totalAmount))}
       ${row("Paid so far", formatINR(b.amountPaid))}
       ${row("Balance due", formatINR(balance))}
     </table>
     ${homeDetails}
     ${b.salonPhone ? `<p style="margin-top:18px;">Need to make a change? Contact the salon at ${escapeEmailHtml(b.salonPhone, 40)}.</p>` : ""}
     <p style="margin-top:20px;color:#777;font-size:13px;">Please keep your booking reference for your visit.</p>`);
  const text = [
    `NEXORA SALONOS — ${reminder ? "Appointment reminder" : "Booking confirmed"}`,
    `Hello ${clean(b.customerName || "there")}`,
    `Salon: ${clean(salonName)}`,
    `Booking: ${clean(b.bookingReference)}`,
    `Service: ${clean(b.serviceName)}`,
    b.stylistName ? `Professional: ${clean(b.stylistName)}` : "",
    `Date/time: ${displayDate(b.date, b.time, b.timeZone)}`,
    isHome ? `Home service address: ${homeAddress || "To be confirmed"}` : `Salon address: ${address || "See booking details"}`,
    b.homeServiceInstructions ? `Instructions: ${clean(b.homeServiceInstructions, 500)}` : "",
    `Total: ${formatINR(b.totalAmount)}`,
    `Paid: ${formatINR(b.amountPaid)}`,
    `Balance due: ${formatINR(balance)}`,
  ].filter(Boolean).join("\n");
  return { subject, html, text };
}
