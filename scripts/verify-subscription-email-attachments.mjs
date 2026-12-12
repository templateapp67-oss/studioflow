import assert from "node:assert/strict";
import { register } from "tsx/esm/api";

const unregister = register();

try {
const {
  EmailAttachmentUnavailable,
  loadTransactionalEmailAttachments,
} = await import("../supabase/functions/_shared/resendEmail.ts");
const { subscriptionPaymentSuccessTemplate } = await import("../supabase/functions/_shared/subscriptionPaymentEmail.ts");

const validPath = "live/123e4567-e89b-12d3-a456-426614174000/NX-2026-0001.pdf";
const pdfText = "%PDF-1.7\nNEXORA invoice\n%%EOF";
const pdfBytes = new TextEncoder().encode(pdfText);

function storageDb({ data = new Blob([pdfBytes]), error = null, expectedPath = validPath } = {}) {
  return {
    storage: {
      from(bucket) {
        assert.equal(bucket, "subscription-invoices", "invoice downloads must use the private invoice bucket");
        return {
          async download(path) {
            assert.equal(path, expectedPath, "invoice download must use the verified scoped path");
            return { data, error };
          },
        };
      },
    },
  };
}

const reference = {
  bucket: "subscription-invoices",
  path: validPath,
  filename: "NEXORA-NX-2026-0001.pdf",
  contentType: "application/pdf",
};

const attachments = await loadTransactionalEmailAttachments(storageDb(), [reference]);
assert.equal(attachments.length, 1);
assert.equal(attachments[0].filename, reference.filename);
assert.equal(attachments[0].content_type, "application/pdf");
assert.deepEqual(Buffer.from(attachments[0].content, "base64"), Buffer.from(pdfBytes));

await assert.rejects(
  () => loadTransactionalEmailAttachments(storageDb(), [{
    ...reference,
    bucket: "public",
  }]),
  (error) => error instanceof Error && error.message === "INVALID_EMAIL_ATTACHMENT_REFERENCE",
);

await assert.rejects(
  () => loadTransactionalEmailAttachments(storageDb(), [{
    ...reference,
    path: "../public/invoice.pdf",
  }]),
  (error) => error instanceof Error && error.message === "INVALID_EMAIL_ATTACHMENT_REFERENCE",
);

await assert.rejects(
  () => loadTransactionalEmailAttachments(storageDb({ data: null, error: new Error("storage unavailable") }), [reference]),
  (error) => error instanceof EmailAttachmentUnavailable,
);

const oversized = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)]);
await assert.rejects(
  () => loadTransactionalEmailAttachments(storageDb({ data: oversized }), [reference]),
  (error) => error instanceof Error && error.message === "INVALID_EMAIL_ATTACHMENT_SIZE",
);

const template = subscriptionPaymentSuccessTemplate({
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
  features: { "online-booking": { label: "Online Booking", description: "Appointment booking from a salon website." } },
  limits: { active_staff: { maximum: 8 } },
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
assert.ok(template.html.includes("&lt;owner&gt;"), "owner names must be HTML escaped");
assert.ok(template.text.includes("₹24,990.00"));
assert.ok(template.text.includes("NX-2026-0001"));
assert.ok(template.text.includes("GST-inclusive invoice total: ₹24,990.00"));
assert.ok(template.text.includes("The separate GST tax invoice PDF is attached."));
assert.ok(template.text.includes("This payment confirmation is a receipt and is not itself a tax invoice."));
assert.ok(template.html.includes("scheduled to begin on"));

const paymentOnlyReceipt = subscriptionPaymentSuccessTemplate({
  customerName: "Owner",
  planKey: "lite",
  billingPeriod: "days_30",
  activationStatus: "active",
  startsAt: "2026-12-12T00:00:00.000Z",
  endsAt: "2027-01-11T00:00:00.000Z",
  paymentId: "pay_noinvoice",
  orderId: "order_noinvoice",
  paymentAmountPaise: 799000,
  paidAt: "2026-12-12T00:05:00.000Z",
  features: { "online-booking": { label: "Online Booking", description: "Appointments." } },
  limits: {},
  commissionBps: 0,
  invoiceStatus: "not_issued",
  invoicePdfAttached: false,
});
assert.ok(paymentOnlyReceipt.text.includes("No tax invoice was issued for this payment."));
assert.ok(paymentOnlyReceipt.text.includes("This payment receipt is not a tax invoice."));
assert.ok(!paymentOnlyReceipt.text.includes("GST-inclusive invoice total"));
assert.ok(paymentOnlyReceipt.html.includes("Not issued for this payment."));

console.log("PASS: private invoice attachment validation, bounded PDF downloads, retryable storage failure, issued-invoice and payment-only receipt templates, and HTML escaping.");
} finally {
  await unregister();
}
