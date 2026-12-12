import {
  cleanEmailText,
  emailRow,
  emailShell,
  escapeEmailHtml,
  formatINR,
  type EmailPayload,
} from "./bookingEmailTemplate.ts";

export type SubscriptionPaymentSuccessData = {
  customerName: string;
  planKey: string;
  billingPeriod: "days_30" | "annual";
  activationStatus: "active" | "scheduled";
  startsAt: string;
  endsAt: string;
  paymentId: string;
  orderId: string;
  paymentAmountPaise: number;
  paidAt: string;
  features: Record<string, unknown>;
  limits: Record<string, unknown>;
  commissionBps: number;
  invoiceStatus: "issued" | "not_issued" | "not_confirmed";
  invoicePdfAttached: boolean;
  workspaceUrl?: string;
  invoice?: {
    invoiceNumber: string;
    invoiceType: "b2b" | "b2c";
    issuedAt: string;
    taxRateBps: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    grossPaise: number;
    currency: string;
  };
};

const PLAN_NAMES: Record<string, string> = {
  lite: "Lite",
  grow: "Grow",
  standard: "Standard",
  premium: "Premium",
};

function humanize(value: string): string {
  const clean = cleanEmailText(value, 100).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return clean.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function dateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error("Invalid subscription payment date");
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(parsed) + " IST";
}

function termDuration(startsAt: string, endsAt: string): string {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error("Invalid subscription term");
  }
  const days = Math.round((end - start) / 86_400_000);
  return String(days) + " calendar day" + (days === 1 ? "" : "s");
}

function limitLines(limits: Record<string, unknown>): string[] {
  return Object.entries(limits).sort(([a], [b]) => a.localeCompare(b)).map(([key, raw]) => {
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    if (value.configured === false) return humanize(key) + ": Not configured";
    if (typeof value.maximum === "number") {
      return humanize(key) + ": " + String(value.maximum) + (key === "active_staff" ? " seats" : "");
    }
    if (value.maximum === null) return humanize(key) + ": No maximum recorded";
    return humanize(key) + ": Included";
  });
}

export function subscriptionPaymentSuccessTemplate(
  data: SubscriptionPaymentSuccessData,
): EmailPayload {
  const planName = PLAN_NAMES[data.planKey] || humanize(data.planKey);
  const billingCycle = data.billingPeriod === "annual" ? "Annual" : "Every 30 days";
  const isScheduled = data.activationStatus === "scheduled";
  const startLabel = dateTime(data.startsAt);
  const endLabel = dateTime(data.endsAt);
  const duration = termDuration(data.startsAt, data.endsAt);
  const paidLabel = dateTime(data.paidAt);
  const amount = formatINR(data.paymentAmountPaise / 100);
  const includedFeatures = Object.entries(data.features)
    .filter(([, enabled]) => enabled === true || (enabled && typeof enabled === "object"))
    .map(([key, enabled]) => {
      const details = enabled && typeof enabled === "object" ? enabled as Record<string, unknown> : {};
      const label = typeof details.label === "string" ? cleanEmailText(details.label, 100) : humanize(key);
      const description = typeof details.description === "string" ? cleanEmailText(details.description, 180) : "";
      return description ? label + " — " + description : label;
    })
    .sort((a, b) => a.localeCompare(b));
  const limits = limitLines(data.limits);
  const invoice = data.invoice;

  const featureHtml = includedFeatures.length
    ? "<ul style=\"margin:8px 0 16px;padding-left:22px;\">" +
      includedFeatures.map((feature) => "<li style=\"margin:4px 0;\">" + escapeEmailHtml(feature) + "</li>").join("") +
      "</ul>"
    : "<p>No included feature flags were recorded for this plan version.</p>";
  const limitHtml = limits.length
    ? "<ul style=\"margin:8px 0 16px;padding-left:22px;\">" +
      limits.map((line) => "<li style=\"margin:4px 0;\">" + escapeEmailHtml(line) + "</li>").join("") +
      "</ul>"
    : "<p>No additional quotas were configured for this plan version.</p>";

  const invoiceRows = invoice ? [
    emailRow("Invoice number", invoice.invoiceNumber),
    emailRow("Invoice type", invoice.invoiceType.toUpperCase()),
    emailRow("GST rate", (invoice.taxRateBps / 100).toFixed(2) + "%"),
    emailRow("Taxable amount", formatINR(invoice.taxablePaise / 100)),
    emailRow("CGST", formatINR(invoice.cgstPaise / 100)),
    emailRow("SGST", formatINR(invoice.sgstPaise / 100)),
    emailRow("IGST", formatINR(invoice.igstPaise / 100)),
    emailRow("GST-inclusive invoice total", formatINR(invoice.grossPaise / 100)),
  ].join("") : "";
  const invoiceHtml = data.invoiceStatus === "issued"
    ? "<p><strong>Tax invoice issued:</strong> " + escapeEmailHtml(invoice?.invoiceNumber || "Verified invoice record") +
      (invoice?.issuedAt ? " · " + escapeEmailHtml(dateTime(invoice.issuedAt)) : "") + ".</p>" +
      (data.invoicePdfAttached
        ? "<p>The separately issued GST tax invoice PDF is attached.</p>"
        : "<p>The tax invoice is recorded as issued, but its PDF could not be attached to this email. Check Billing history for document availability.</p>") +
      "<p>This payment confirmation is a receipt of payment and is not itself a tax invoice.</p>" +
      (invoiceRows ? "<table role=\"presentation\" width=\"100%\" border=\"0\" cellspacing=\"0\" cellpadding=\"0\">" + invoiceRows + "</table>" : "")
    : data.invoiceStatus === "not_issued"
      ? "<p><strong>Tax invoice status:</strong> Not issued for this payment.</p><p>This document confirms payment only. It is not a tax invoice and must not be treated as one.</p>"
      : "<p><strong>Tax invoice status:</strong> Could not be confirmed.</p><p>This document confirms payment only. It is not a tax invoice. Check Billing history or contact NEXORA support for the invoice record.</p>";
  const workspaceHtml = data.workspaceUrl
    ? "<p style=\"margin-top:20px;\"><a href=\"" + escapeEmailHtml(data.workspaceUrl) +
      "\" style=\"display:inline-block;padding:12px 18px;background:#172033;color:#ffffff;text-decoration:none;border-radius:8px;\">Open NEXORA SalonOS</a></p>"
    : "";

  const subject = "Payment successful — " + planName + " plan";
  const html = emailShell(
    subject,
    isScheduled
      ? "Payment confirmed. Your " + planName + " plan is scheduled to start on " + startLabel + "."
      : "Thank you. Your " + planName + " plan is active.",
    "<h1 style=\"font-size:24px;line-height:1.3;margin:0 0 12px;\">Thank you — your payment was successful</h1>" +
    "<p>Namaste <strong>" + escapeEmailHtml(data.customerName || "there") + "</strong>,</p>" +
    (isScheduled
      ? "<p>Your payment is confirmed and your NEXORA SalonOS subscription is scheduled to begin on <strong>" + escapeEmailHtml(startLabel) + "</strong>. Your paid plan benefits become available from that date.</p>"
      : "<p>We have confirmed your payment and activated your NEXORA SalonOS subscription. Your paid plan benefits are available now.</p>") +
    "<p>Your payment receipt is separate from any statutory tax invoice.</p>" +
    "<h2 style=\"font-size:17px;margin:22px 0 8px;\">Payment details</h2>" +
    "<table role=\"presentation\" width=\"100%\" border=\"0\" cellspacing=\"0\" cellpadding=\"0\">" +
    emailRow("Amount paid", amount) +
    emailRow("Payment reference", data.paymentId) +
    emailRow("Razorpay order ID", data.orderId) +
    emailRow("Payment confirmed at", paidLabel) +
    "</table>" +
    "<h2 style=\"font-size:17px;margin:22px 0 8px;\">Your plan and validity</h2>" +
    "<table role=\"presentation\" width=\"100%\" border=\"0\" cellspacing=\"0\" cellpadding=\"0\">" +
    emailRow("Plan", planName) +
    emailRow("Billing cycle", billingCycle) +
    emailRow("Valid from", startLabel) +
    emailRow("Valid until / renewal date", endLabel) +
    emailRow("Term duration", duration) +
    "</table>" +
    "<h2 style=\"font-size:17px;margin:22px 0 8px;\">Included features and benefits</h2>" + featureHtml +
    "<h2 style=\"font-size:17px;margin:22px 0 8px;\">Plan quotas and limits</h2>" + limitHtml +
    "<p>NEXORA booking commission: " + escapeEmailHtml((data.commissionBps / 100).toFixed(2)) + "%.</p>" +
    "<h2 style=\"font-size:17px;margin:22px 0 8px;\">Tax invoice status</h2>" +
    invoiceHtml + workspaceHtml +
    (isScheduled
      ? "<p style=\"margin-top:20px;color:#16845b;font-weight:700;\">Your paid plan is scheduled to begin on " + escapeEmailHtml(startLabel) + ".</p>"
      : "<p style=\"margin-top:20px;color:#16845b;font-weight:700;\">Your paid plan is active on your workspace.</p>") +
    "<p style=\"font-size:13px;color:#777;\">Please keep this payment confirmation for your records. Any tax invoice issued for this purchase is a separate document and is identified above.</p>",
  );

  const text = [
    "NEXORA SALONOS — Payment successful",
    "Thank you, " + cleanEmailText(data.customerName || "there", 120) + ".",
    isScheduled
      ? "Your payment was confirmed. Your subscription is scheduled to begin on " + startLabel + "."
      : "Your payment was confirmed and your subscription was activated.",
    "",
    "PAYMENT DETAILS",
    "Amount paid: " + amount,
    "Payment reference: " + data.paymentId,
    "Razorpay order ID: " + data.orderId,
    "Payment confirmed at: " + paidLabel,
    "",
    "PLAN AND VALIDITY",
    "Plan: " + planName,
    "Billing cycle: " + billingCycle,
    "Valid from: " + startLabel,
    "Valid until / renewal date: " + endLabel,
    "Term duration: " + duration,
    "",
    "INCLUDED FEATURES AND BENEFITS",
    ...(includedFeatures.length ? includedFeatures.map((feature) => "- " + feature) : ["No included feature flags recorded."]),
    "",
    "PLAN QUOTAS AND LIMITS",
    ...(limits.length ? limits.map((line) => "- " + line) : ["No additional quotas configured."]),
    "NEXORA booking commission: " + (data.commissionBps / 100).toFixed(2) + "%",
    "",
    "TAX INVOICE STATUS",
    ...(data.invoiceStatus === "issued"
      ? [
          "Tax invoice issued: " + (invoice?.invoiceNumber || "Verified invoice record"),
          invoice?.issuedAt ? "Issued at: " + dateTime(invoice.issuedAt) : "",
          ...(invoice ? [
            "Invoice type: " + invoice.invoiceType.toUpperCase(),
            "GST rate: " + (invoice.taxRateBps / 100).toFixed(2) + "%",
            "Taxable amount: " + formatINR(invoice.taxablePaise / 100),
            "CGST: " + formatINR(invoice.cgstPaise / 100),
            "SGST: " + formatINR(invoice.sgstPaise / 100),
            "IGST: " + formatINR(invoice.igstPaise / 100),
            "GST-inclusive invoice total: " + formatINR(invoice.grossPaise / 100),
          ] : []),
          data.invoicePdfAttached ? "The separate GST tax invoice PDF is attached." : "The invoice PDF could not be attached to this email.",
          "This payment confirmation is a receipt and is not itself a tax invoice.",
        ]
      : data.invoiceStatus === "not_issued"
        ? ["No tax invoice was issued for this payment.", "This payment receipt is not a tax invoice."]
        : ["Tax invoice status could not be confirmed.", "This payment receipt is not a tax invoice."]),
    "",
    ...(data.workspaceUrl ? ["Open NEXORA SalonOS: " + data.workspaceUrl] : []),
  ].join("\n");

  return { subject, html, text };
}
