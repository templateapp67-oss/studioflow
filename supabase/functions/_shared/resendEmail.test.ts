import {
  bookingEmailTemplate,
  paymentReceiptTemplate,
  loadTransactionalEmailAttachments,
  EmailAttachmentUnavailable,
  formatINR,
} from "./resendEmail.ts";
import { subscriptionPaymentSuccessTemplate } from "./subscriptionPaymentEmail.ts";

Deno.test("booking confirmation renders safe customer and appointment details", () => {
  const mail = bookingEmailTemplate({
    bookingId: "booking-1",
    bookingReference: "NX-JPR-12345",
    recipientEmail: "customer@example.com",
    customerName: "<script>alert(1)</script>",
    salonName: "NEXORA Jaipur",
    serviceName: "Hair spa",
    stylistName: "Asha",
    date: "Friday, 27 November 2026",
    time: "5:30 PM",
    totalAmount: 2000,
    amountPaid: 500,
    salonAddress: "Jaipur",
  });

  if (!mail.html.includes("&lt;script&gt;")) {
    throw new Error("Customer-supplied names must be HTML-escaped");
  }
  if (!mail.html.includes("NX-JPR-12345") || !mail.text.includes("Hair spa")) {
    throw new Error("Booking reference and service must be present");
  }
  if (!mail.html.includes("₹") || !mail.html.includes("Balance due")) {
    throw new Error("Booking email must include INR totals and balance");
  }
});

Deno.test("home-service booking includes customer address and instructions", () => {
  const mail = bookingEmailTemplate({
    bookingId: "booking-2",
    bookingReference: "NX-JPR-12346",
    recipientEmail: "customer@example.com",
    customerName: "Customer",
    salonName: "NEXORA Jaipur",
    serviceName: "Bridal makeup",
    date: "27 November 2026",
    time: "11:00 AM",
    totalAmount: 10000,
    amountPaid: 2500,
    serviceType: "home_service",
    homeServiceAddress: "Mansarovar, Jaipur",
    homeServiceInstructions: "Call on arrival",
  });

  if (!mail.html.includes("Mansarovar, Jaipur") || !mail.text.includes("Call on arrival")) {
    throw new Error("Home service location and instructions must be included");
  }
  if (!mail.html.includes("Home service")) {
    throw new Error("Home-service type must be explicit");
  }
});

Deno.test("payment receipt contains payment reference, INR and advance summary", () => {
  const mail = paymentReceiptTemplate({
    bookingId: "booking-3",
    paymentId: "pay_test_123",
    recipientEmail: "customer@example.com",
    customerName: "Customer",
    salonName: "NEXORA Jaipur",
    bookingReference: "NX-JPR-12347",
    paymentDate: "27 Nov 2026, 5:30 pm IST",
    paymentMethod: "upi",
    transactionAmount: 250,
    totalAmount: 1000,
    amountPaidToDate: 250,
    balanceDue: 750,
    depositPercent: 25,
  });

  if (!mail.subject.includes("pay_test_123")) {
    throw new Error("Receipt subject must contain the payment reference");
  }
  if (!mail.html.includes("25%") || !mail.html.includes("Balance due")) {
    throw new Error("Receipt must describe deposit percentage and remaining balance");
  }
  if (!mail.text.includes("₹250.00") || !mail.text.includes("₹750.00")) {
    throw new Error("Receipt plain-text fallback must include INR totals");
  }
});


Deno.test("subscription payment success email contains activation, validity, feature descriptions and GST invoice summary", () => {
  const mail = subscriptionPaymentSuccessTemplate({
    customerName: "<owner>",
    planKey: "standard",
    billingPeriod: "annual",
    activationStatus: "scheduled",
    startsAt: "2026-12-10T16:30:00.000Z",
    endsAt: "2027-12-10T16:30:00.000Z",
    paymentId: "pay_123456",
    orderId: "order_123456",
    paymentAmountPaise: 2499000,
    paidAt: "2026-12-05T04:00:00.000Z",
    features: {
      "mini-website": { label: "Mini Website", description: "Published salon website experience." },
      "online-booking": { label: "Online Booking", description: "Appointment booking from a salon website." },
      "whatsapp-api": { label: "WhatsApp API", description: "Meta/WhatsApp Business API integrations." },
    },
    limits: { active_staff: { maximum: 8 }, ai_credits: { configured: false } },
    commissionBps: 0,
    invoiceStatus: "issued",
    invoicePdfAttached: true,
    invoice: {
      invoiceNumber: "NX-2026-0001", invoiceType: "b2c",
      issuedAt: "2026-12-05T04:05:00.000Z", taxRateBps: 1800,
      taxablePaise: 2117797, cgstPaise: 190602, sgstPaise: 190601,
      igstPaise: 0, grossPaise: 2499000, currency: "INR",
    },
  });
  for (const field of [
    "₹24,990.00", "pay_123456", "order_123456", "Annual",
    "10 Dec 2026", "10 Dec 2027", "365 calendar days",
    "Online Booking — Appointment booking from a salon website.",
    "Active Staff: 8 seats", "Ai Credits: Not configured",
    "NX-2026-0001", "GST rate: 18.00%", "Taxable amount:",
    "CGST:", "SGST:", "IGST:", "GST-inclusive invoice total:",
    "Tax invoice issued:", "The separately issued GST tax invoice PDF is attached.",
    "This payment confirmation is a receipt of payment and is not itself a tax invoice.",
  ]) {
    if (!mail.text.includes(field) && !mail.html.includes(field)) throw new Error("Missing email field " + field);
  }
  if (!mail.html.includes("&lt;owner&gt;")) throw new Error("Owner name must be HTML escaped");
  if (!mail.html.includes("scheduled to begin on")) throw new Error("Future subscription must be described as scheduled");
  if (!mail.text.includes("The separate GST tax invoice PDF is attached.")) throw new Error("Invoice attachment must be disclosed");
});
Deno.test("subscription payment receipt does not pretend an unissued tax invoice exists", () => {
  const mail = subscriptionPaymentSuccessTemplate({
    customerName: "Salon Owner",
    planKey: "lite",
    billingPeriod: "days_30",
    activationStatus: "active",
    startsAt: "2026-12-12T00:00:00.000Z",
    endsAt: "2027-01-11T00:00:00.000Z",
    paymentId: "pay_noinvoice",
    orderId: "order_noinvoice",
    paymentAmountPaise: 799000,
    paidAt: "2026-12-12T00:05:00.000Z",
    features: { "online-booking": { label: "Online Booking", description: "Website appointments." } },
    limits: {},
    commissionBps: 0,
    invoiceStatus: "not_issued",
    invoicePdfAttached: false,
  });
  if (!mail.text.includes("No tax invoice was issued for this payment.")) throw new Error("Receipt must state no tax invoice was issued");
  if (!mail.text.includes("This payment receipt is not a tax invoice.")) throw new Error("Receipt must never be represented as a tax invoice");
  if (mail.text.includes("GST invoice PDF is attached")) throw new Error("No-invoice receipt must not claim an invoice attachment");
  if (mail.html.includes("GST-inclusive invoice total")) throw new Error("No-invoice receipt must not show invented GST invoice breakdown");
});
Deno.test("INR formatter rejects invalid amounts", () => {
  let rejected = false;
  try { formatINR(Number.NaN); } catch { rejected = true; }
  if (!rejected) throw new Error("Non-finite INR amounts must be rejected");
});


Deno.test("subscription invoice attachment is loaded from the private bucket as a bounded PDF", async () => {
  const pdfText = "%PDF-1.7\\nNEXORA invoice\\n%%EOF";
  const pdf = new TextEncoder().encode(pdfText);
  const db = {
    storage: {
      from(bucket: string) {
        if (bucket !== "subscription-invoices") throw new Error("Unexpected storage bucket");
        return {
          async download(path: string) {
            if (path !== "live/123e4567-e89b-12d3-a456-426614174000/NX-2026-0001.pdf") {
              throw new Error("Unexpected invoice path");
            }
            return { data: new Blob([pdfText]), error: null };
          },
        };
      },
    },
  };
  const attachments = await loadTransactionalEmailAttachments(db, [{
    bucket: "subscription-invoices",
    path: "live/123e4567-e89b-12d3-a456-426614174000/NX-2026-0001.pdf",
    filename: "NEXORA-NX-2026-0001.pdf",
    contentType: "application/pdf",
  }]);
  if (attachments.length !== 1 || attachments[0].content_type !== "application/pdf") {
    throw new Error("One PDF attachment must be produced");
  }
  const decoded = Uint8Array.from(atob(attachments[0].content), value => value.charCodeAt(0));
  if (new TextDecoder().decode(decoded) !== new TextDecoder().decode(pdf)) {
    throw new Error("Attached PDF bytes must match the private storage object");
  }
});

Deno.test("subscription invoice attachment rejects non-private or malformed references", async () => {
  let rejected = false;
  try {
    await loadTransactionalEmailAttachments({}, [{
      bucket: "public",
      path: "invoice.pdf",
      filename: "invoice.pdf",
      contentType: "application/pdf",
    }]);
  } catch (error) {
    rejected = error instanceof Error && error.message === "INVALID_EMAIL_ATTACHMENT_REFERENCE";
  }
  if (!rejected) throw new Error("Public or malformed invoice references must be rejected");
});

Deno.test("missing private invoice object remains retryable", async () => {
  const db = {
    storage: {
      from() {
        return {
          async download() {
            return { data: null, error: new Error("temporarily unavailable") };
          },
        };
      },
    },
  };
  let retryable = false;
  try {
    await loadTransactionalEmailAttachments(db, [{
      bucket: "subscription-invoices",
      path: "live/123e4567-e89b-12d3-a456-426614174000/NX-2026-0001.pdf",
      filename: "NEXORA-NX-2026-0001.pdf",
      contentType: "application/pdf",
    }]);
  } catch (error) {
    retryable = error instanceof EmailAttachmentUnavailable;
  }
  if (!retryable) throw new Error("Unavailable private invoice objects must be retried");
});
