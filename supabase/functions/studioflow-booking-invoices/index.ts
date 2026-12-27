import { resolveSupabaseServiceKey } from "../_shared/supabaseServiceKey.ts";
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { browserCorsHeaders, isAllowedBrowserOrigin } from '../_shared/browserCors.ts';
import { safeLogger } from '../_shared/safeLogger.ts';
import { buildBookingInvoicePdf } from '../_shared/bookingInvoicePdf.ts';
import { calculateBookingInvoiceGst, formatBookingPaise, rupeesToPaise } from '../_shared/bookingInvoiceTax.ts';
import { buildBookingInvoiceLineItems } from '../_shared/bookingInvoiceLineItems.ts';

const BUCKET = 'studioflow-booking-invoices';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAC_RE = /^99972[0-9]$/;

function env(name: string): string {
  return (Deno.env.get(name) || '').trim().replace(/^['"]|['"]$/g, '');
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

function safeText(value: unknown, max = 180): string {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function money(paise: number): string {
  return 'INR ' + formatBookingPaise(paise);
}

function sha256Hex(bytes: Uint8Array): Promise<string> {
  return crypto.subtle.digest('SHA-256', bytes).then((digest) =>
    Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + chunk)));
  }
  return btoa(binary);
}

function customerPayload(booking: any): Record<string, any> {
  return booking && booking.payload && typeof booking.payload === 'object' && !Array.isArray(booking.payload)
    ? booking.payload
    : {};
}

function bookingTotalPaise(booking: any, payload: Record<string, any>): number {
  const value = booking.total_amount ?? payload.totalAmount ?? payload.servicePrice;
  return rupeesToPaise(value);
}

function bookingPaidPaise(booking: any, payload: Record<string, any>): number {
  const value = booking.paid_amount ?? payload.paidAmount ?? payload.amountPaid ?? payload.advancePaid ?? 0;
  return rupeesToPaise(value);
}

function issuerFor(context: any, requireTax: boolean): Record<string, any> {
  const profile = context.billing_profile || {};
  const draftProfile = context.workspace_draft?.profile || context.workspace_draft?.content?.profile || {};
  const legalName = safeText(profile.legal_name || draftProfile.businessName, 180);
  const address = safeText(profile.billing_address || draftProfile.address, 300);
  const stateCode = safeText(profile.state_code, 2);
  const gstin = safeText(profile.gstin, 15).toUpperCase();

  if (!legalName) throw new Error('BUSINESS_NAME_REQUIRED');
  if (requireTax && (!address || !/^\d{2}$/.test(stateCode) || !/^[1-9][0-9]{5}$/.test(String(profile.postal_code || '')) ||
      !GSTIN_RE.test(gstin) || gstin.slice(0, 2) !== stateCode)) {
    throw new Error('VERIFIED_GST_BILLING_PROFILE_REQUIRED');
  }

  return {
    legal_name: legalName,
    brand_name: safeText(draftProfile.businessName || legalName, 180),
    logo_url: safeText(draftProfile.logoUrl || draftProfile.logo_url, 500),
    gstin: gstin || null,
    address: address || null,
    state_code: stateCode || null,
    postal_code: safeText(profile.postal_code, 6) || null,
    phone: safeText(draftProfile.phone, 30) || null,
    email: safeText(draftProfile.email || draftProfile.publicEmail, 254) || null,
    currency: 'INR',
  };
}

function recipientFor(payload: Record<string, any>, preference: Record<string, any> | null): Record<string, any> {
  const saved = preference || {};
  const gstin = safeText(saved.recipient_gstin || payload.customerGstin || payload.customer_gstin, 15).toUpperCase();
  const declaredState = safeText(
    saved.recipient_state_code || payload.customerStateCode || payload.customer_state_code || payload.stateCode,
    2,
  );
  const stateCode = gstin ? gstin.slice(0, 2) : (/^\d{2}$/.test(declaredState) ? declaredState : '');
  if (gstin && (!GSTIN_RE.test(gstin) || gstin.slice(0, 2) !== stateCode)) {
    throw new Error('CUSTOMER_GSTIN_INVALID');
  }
  return {
    legal_name: safeText(saved.recipient_legal_name || payload.customerBusinessName || payload.customerName || payload.clientName || 'Customer', 180),
    gstin: gstin || null,
    address: safeText(saved.recipient_address || payload.customerAddress || payload.clientAddress || payload.address, 300) || null,
    state_code: stateCode || null,
    postal_code: safeText(saved.recipient_postal_code || payload.customerPostalCode || payload.postalCode, 6) || null,
    email: safeText(saved.recipient_email || payload.clientEmail || payload.customerEmail || payload.email, 254) || null,
    phone: safeText(saved.recipient_phone || payload.clientPhone || payload.customerPhone || payload.phone, 20) || null,
  };
}

function documentLines(document: any): string[] {
  const issuer = document.issuer_snapshot;
  const recipient = document.recipient_snapshot;
  const payment = document.payment_snapshot;
  const tax = document.tax_snapshot;
  const isTaxInvoice = document.document_type === 'tax_invoice';
  const isCreditNote = document.document_type === 'credit_note';
  const lines = [
    safeText(issuer.brand_name || issuer.legal_name, 80),
    isTaxInvoice ? 'TAX INVOICE' : isCreditNote ? 'CREDIT NOTE' : 'PROFORMA / ESTIMATE - NOT A TAX INVOICE',
    'Document number: ' + document.document_number,
    'Issued: ' + document.issued_at,
    'Business: ' + issuer.legal_name,
    'Address: ' + (issuer.address || 'Not supplied'),
    'GSTIN: ' + (issuer.gstin || 'Not supplied'),
    'Customer: ' + recipient.legal_name,
    'Customer address: ' + (recipient.address || 'Not supplied'),
    'Customer state / PIN: ' + safeText(recipient.state_code || '', 2) + ' / ' + safeText(recipient.postal_code || '', 6),
    'Customer GSTIN: ' + (recipient.gstin || 'B2C'),
    'Customer email: ' + safeText(recipient.email || 'Not supplied', 100),
    'Booking: ' + document.booking_id,
    '',
    'DESCRIPTION / QTY / AMOUNT',
  ];
  for (const item of document.line_items) {
    lines.push(
      safeText(item.description, 90) + ' | ' + String(item.quantity || 1) + ' | ' + money(Math.abs(Number(item.amount_paise || 0))) +
      (Number(item.amount_paise) < 0 ? ' (discount)' : '')
    );
  }
  lines.push(
    '',
    'Taxable amount: ' + money(Number(document.taxable_paise)),
    'CGST: ' + money(Number(document.cgst_paise)),
    'SGST: ' + money(Number(document.sgst_paise)),
    'IGST: ' + money(Number(document.igst_paise)),
    'TOTAL: ' + money(Number(document.gross_paise)),
    'Total paid: ' + money(Number(payment.paid_paise || 0)),
    'Balance due: ' + money(Number(payment.balance_paise || 0)),
    'Payment status: ' + safeText(payment.payment_status, 40),
    'Payment method: ' + safeText(payment.payment_method || 'Not recorded', 40),
  );
  if (isTaxInvoice || isCreditNote) {
    lines.push(
      'SAC: ' + safeText(tax.sac_code, 20),
      'GST rate: ' + String(Number(tax.rate_bps || 0) / 100) + '%',
      'Input tax credit: Not availed (5% service-rate condition)',
      'Place of supply: ' + safeText(tax.place_of_supply_state_code, 2),
      'Supply: ' + safeText(tax.supply_kind, 20),
    );
  }
  if (isCreditNote) {
    lines.push('Original Tax Invoice: ' + safeText(document.original_document_number, 40));
    lines.push('Refund reference: ' + safeText(document.refund_provider_id, 80));
    lines.push('Adjustment reason: ' + safeText(document.adjustment_reason, 180));
    lines.push('CREDIT AMOUNT: ' + money(Number(document.gross_paise)));
  }
  lines.push('', isTaxInvoice ? 'This is a tax invoice.' : isCreditNote ? 'This credit note refers to the original tax invoice and the processed refund shown above.' : 'This is a proforma / estimate only and is not a tax invoice.');
  return lines;
}

async function issueDocument(db: any, ownerId: string, context: any, type: 'proforma' | 'tax_invoice') {
  const booking = context.booking;
  const payload = customerPayload(booking);
  const existing = (context.documents || []).find((item: any) => item.document_type === type);
  if (existing) return { id: existing.id, document_number: existing.document_number, already_issued: true };

  if (!booking || booking.owner_id !== ownerId || booking.status === 'cancelled' || payload.demo === true) {
    throw new Error('BOOKING_NOT_INVOICE_ELIGIBLE');
  }

  const totalPaise = bookingTotalPaise(booking, payload);
  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) throw new Error('POSITIVE_BOOKING_TOTAL_REQUIRED');
  const paidPaise = bookingPaidPaise(booking, payload);
  const balancePaise = Math.max(0, totalPaise - paidPaise);
  const paymentStatus = String(booking.payment_status || '');

  const providerOrder = context.provider_order;
  if (type === 'proforma' && paymentStatus === 'paid_full') throw new Error('PROFORMA_ONLY_WHILE_UNPAID');

  if (type === 'tax_invoice') {
    if (paymentStatus !== 'paid_full' || Number(booking.remaining_amount || 0) !== 0 || paidPaise < totalPaise) {
      throw new Error('FULL_PAYMENT_REQUIRED_FOR_FINAL_TAX_INVOICE');
    }
    if (providerOrder && (providerOrder.status !== 'captured' || Number(providerOrder.refunded_amount_paise || 0) > 0 ||
        ['required','pending','partial','processed','failed','refund_required','refunding','refund_failed','refunded'].includes(providerOrder.refund_status))) {
      throw new Error('PAYMENT_REFUND_STATE_BLOCKS_TAX_INVOICE');
    }
  }

  const settings = context.invoice_settings || {};
  const issuer = issuerFor(context, type === 'tax_invoice');
  const recipient = recipientFor(payload, context.preference || null);
  const items = buildBookingInvoiceLineItems(payload, totalPaise);
  const issuedAt = new Date().toISOString();
  let taxablePaise = totalPaise;
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  let taxSnapshot: Record<string, any> = {
    sac_code: null,
    rate_bps: 0,
    price_includes_tax: true,
    supply_kind: 'not_applicable',
    place_of_supply_state_code: null,
  };

  if (type === 'tax_invoice') {
    const rateBps = Number(settings.tax_rate_bps);
    const sacCode = safeText(settings.sac_code, 6);
    if (!GSTIN_RE.test(String(issuer.gstin || '')) || !SAC_RE.test(sacCode) ||
        !Number.isSafeInteger(rateBps) || rateBps !== 500 ||
        settings.prices_include_tax !== true || settings.tax_details_confirmed !== true) {
      throw new Error('TAX_CONFIGURATION_INCOMPLETE_OR_UNSUPPORTED');
    }
    const recipientState = recipient.state_code;
    if (!/^\d{2}$/.test(String(recipientState || ''))) throw new Error('PLACE_OF_SUPPLY_REQUIRED');
    if (!recipient.address || !/^[1-9][0-9]{5}$/.test(String(recipient.postal_code || ''))) {
      throw new Error('RECIPIENT_DETAILS_REQUIRED');
    }
    const supplyKind = recipientState === issuer.state_code ? 'intra_state' : 'inter_state';
    const breakdown = calculateBookingInvoiceGst(totalPaise, supplyKind, rateBps);
    taxablePaise = breakdown.taxablePaise;
    cgstPaise = breakdown.cgstPaise;
    sgstPaise = breakdown.sgstPaise;
    igstPaise = breakdown.igstPaise;
    taxSnapshot = {
      sac_code: sacCode,
      rate_bps: rateBps,
      price_includes_tax: true,
      input_tax_credit_claimed: false,
      supply_kind: supplyKind,
      place_of_supply_state_code: recipientState,
    };
  }

  const paymentSnapshot = {
    total_paise: totalPaise,
    paid_paise: paidPaise,
    balance_paise: balancePaise,
    payment_status: paymentStatus || 'pending',
    payment_method: safeText(payload.balanceMethod || payload.posMethod || payload.paymentMethod, 40) || null,
    provider_order_status: providerOrder?.status || null,
    provider_verified_at: providerOrder?.verified_at || null,
  };

  const { data: number, error: numberError } = await db.rpc('studioflow_reserve_booking_invoice_number', {
    p_owner_id: ownerId,
    p_document_type: type,
  });
  if (numberError || typeof number !== 'string') throw new Error('DOCUMENT_NUMBER_RESERVATION_FAILED');

  const document = {
    owner_id: ownerId,
    booking_id: booking.id,
    document_type: type,
    document_number: number,
    revision: 1,
    environment: 'test',
    issuer_snapshot: issuer,
    recipient_snapshot: recipient,
    line_items: items.items,
    discount_paise: items.discountPaise,
    tax_snapshot: taxSnapshot,
    payment_snapshot: paymentSnapshot,
    taxable_paise: taxablePaise,
    cgst_paise: cgstPaise,
    sgst_paise: sgstPaise,
    igst_paise: igstPaise,
    gross_paise: totalPaise,
    pdf_bucket: BUCKET,
    issued_at: issuedAt,
  };
  const pdf = buildBookingInvoicePdf(documentLines(document));
  const pdfHash = await sha256Hex(pdf);
  const storagePath = `test/${ownerId}/${number.replaceAll('/', '-')}.pdf`;
  const { error: uploadError } = await db.storage.from(BUCKET).upload(storagePath, pdf, {
    contentType: 'application/pdf',
    upsert: false,
    cacheControl: 'no-store',
  });
  if (uploadError) throw new Error('DOCUMENT_PDF_UPLOAD_FAILED');

  const { data: recorded, error: recordError } = await db.rpc('studioflow_record_booking_invoice', {
    p_document: {
      ...document,
      pdf_storage_path: storagePath,
      pdf_sha256: pdfHash,
    },
  });
  if (recordError || !recorded?.id) {
    await db.storage.from(BUCKET).remove([storagePath]);
    const { data: latest } = await db.rpc('studioflow_get_booking_invoice_context', {
      p_owner_id: ownerId,
      p_booking_id: booking.id,
    });
    const raced = (latest?.documents || []).find((item: any) => item.document_type === type);
    if (raced?.id) return { id: raced.id, document_number: raced.document_number, already_issued: true };
    throw new Error('DOCUMENT_LEDGER_WRITE_FAILED');
  }
  return { id: recorded.id, document_number: recorded.document_number, already_issued: !!recorded.already_issued };
}

async function issueCreditNote(
  db: any,
  ownerId: string,
  context: any,
  refundProviderId: string,
  adjustmentReason: string,
) {
  if (!refundProviderId || refundProviderId.length > 120) throw new Error('INVALID_REFUND_REFERENCE');
  const reason = safeText(adjustmentReason, 300);
  if (reason.length < 3) throw new Error('CREDIT_NOTE_REASON_REQUIRED');
  const booking = context.booking;
  if (!booking || booking.owner_id !== ownerId) {
    throw new Error('BOOKING_NOT_INVOICE_ELIGIBLE');
  }
  const { data: original, error: originalError } = await db.rpc('studioflow_get_booking_invoice_original', {
    p_owner_id: ownerId,
    p_booking_id: booking.id,
  });
  if (originalError || !original?.id || original.document_type !== 'tax_invoice') {
    throw new Error('ORIGINAL_TAX_INVOICE_NOT_FOUND');
  }

  const { data: refund, error: refundError } = await db
    .from('studioflow_refund_events')
    .select('provider_refund_id,order_id,payment_id,amount_paise,status')
    .eq('provider_refund_id', refundProviderId)
    .eq('status', 'processed')
    .maybeSingle();
  if (refundError || !refund || refund.status !== 'processed') throw new Error('PROCESSED_REFUND_EVENT_REQUIRED');

  const { data: order, error: orderError } = await db
    .from('studioflow_payment_orders')
    .select('booking_id,order_id,payment_id,refunded_amount_paise')
    .eq('booking_id', booking.id)
    .eq('order_id', refund.order_id)
    .eq('payment_id', refund.payment_id)
    .maybeSingle();
  const refundAmount = Number(refund.amount_paise);
  if (orderError || !order || order.booking_id !== booking.id ||
      !Number.isSafeInteger(refundAmount) || refundAmount <= 0 ||
      Number(order.refunded_amount_paise || 0) < refundAmount) {
    throw new Error('REFUND_DOES_NOT_MATCH_BOOKING_PAYMENT');
  }

  const existing = (context.documents || []).find((document: any) =>
    document.document_type === 'credit_note' && document.refund_provider_id === refundProviderId
  );
  if (existing) {
    return { id: existing.id, document_number: existing.document_number, already_issued: true };
  }

  const supplyKind = original.tax_snapshot?.supply_kind;
  if (supplyKind !== 'intra_state' && supplyKind !== 'inter_state') throw new Error('ORIGINAL_INVOICE_TAX_SNAPSHOT_INVALID');
  const rateBps = Number(original.tax_snapshot?.rate_bps);
  const tax = calculateBookingInvoiceGst(refundAmount, supplyKind, rateBps);
  const totalPaise = bookingTotalPaise(booking, customerPayload(booking));
  const paidPaise = bookingPaidPaise(booking, customerPayload(booking));
  const paymentSnapshot = {
    total_paise: totalPaise,
    paid_paise: paidPaise,
    balance_paise: Math.max(0, totalPaise - paidPaise),
    payment_status: String(booking.payment_status || 'pending'),
    payment_method: safeText(customerPayload(booking).balanceMethod || customerPayload(booking).posMethod || customerPayload(booking).paymentMethod, 40) || null,
    provider_order_status: 'refund_processed',
    provider_verified_at: null,
  };

  const { data: number, error: numberError } = await db.rpc('studioflow_reserve_booking_invoice_number', {
    p_owner_id: ownerId,
    p_document_type: 'credit_note',
  });
  if (numberError || typeof number !== 'string') throw new Error('DOCUMENT_NUMBER_RESERVATION_FAILED');

  const document = {
    owner_id: ownerId,
    booking_id: booking.id,
    document_type: 'credit_note',
    document_number: number,
    revision: 1,
    environment: 'test',
    issuer_snapshot: original.issuer_snapshot,
    recipient_snapshot: original.recipient_snapshot,
    line_items: [{
      description: 'Refund against ' + safeText(original.document_number, 40) + ': ' + reason,
      quantity: 1,
      amount_paise: refundAmount,
    }],
    tax_snapshot: original.tax_snapshot,
    payment_snapshot: paymentSnapshot,
    taxable_paise: tax.taxablePaise,
    cgst_paise: tax.cgstPaise,
    sgst_paise: tax.sgstPaise,
    igst_paise: tax.igstPaise,
    gross_paise: refundAmount,
    pdf_bucket: BUCKET,
    issued_at: new Date().toISOString(),
    original_document_id: original.id,
    original_document_number: original.document_number,
    refund_provider_id: refundProviderId,
    adjustment_reason: reason,
  };
  const pdf = buildBookingInvoicePdf(documentLines(document));
  const pdfHash = await sha256Hex(pdf);
  const storagePath = `test/${ownerId}/${number.replaceAll('/', '-')}.pdf`;
  const { error: uploadError } = await db.storage.from(BUCKET).upload(storagePath, pdf, {
    contentType: 'application/pdf',
    upsert: false,
    cacheControl: 'no-store',
  });
  if (uploadError) throw new Error('DOCUMENT_PDF_UPLOAD_FAILED');

  const { data: recorded, error: recordError } = await db.rpc('studioflow_record_booking_invoice', {
    p_document: {
      ...document,
      pdf_storage_path: storagePath,
      pdf_sha256: pdfHash,
    },
  });
  if (recordError || !recorded?.id) {
    await db.storage.from(BUCKET).remove([storagePath]);
    const { data: latest } = await db.rpc('studioflow_get_booking_invoice_context', {
      p_owner_id: ownerId,
      p_booking_id: booking.id,
    });
    const raced = (latest?.documents || []).find((item: any) =>
      item.document_type === 'credit_note' && item.refund_provider_id === refundProviderId
    );
    if (raced?.id) return { id: raced.id, document_number: raced.document_number, already_issued: true };
    throw new Error('CREDIT_NOTE_LEDGER_WRITE_FAILED');
  }
  return { id: recorded.id, document_number: recorded.document_number, already_issued: !!recorded.already_issued };
}

async function signedDocumentUrl(db: any, ownerId: string, context: any, documentId: string, asDownload = false) {
  if (!UUID_RE.test(documentId)) throw new Error('INVALID_DOCUMENT_ID');
  const document = (context.documents || []).find((item: any) => item.id === documentId);
  if (!document || document.environment !== 'test' || document.pdf_bucket !== BUCKET ||
      typeof document.pdf_storage_path !== 'string' ||
      !document.pdf_storage_path.startsWith(`test/${ownerId}/`)) {
    throw new Error('DOCUMENT_NOT_FOUND');
  }
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(document.pdf_storage_path, 900, asDownload ? { download: true } : {});
  if (error || !data?.signedUrl) throw new Error('DOCUMENT_DOWNLOAD_UNAVAILABLE');
  return { document, signed_url: data.signedUrl, expires_in: 900 };
}

function toWhatsappNumber(value: unknown): string {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 10) return '91' + digits;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  throw new Error('CUSTOMER_WHATSAPP_NUMBER_UNAVAILABLE');
}

async function sendInvoiceEmail(db: any, context: any, ownerId: string, documentId: string) {
  const result = await signedDocumentUrl(db, ownerId, context, documentId);
  const payload = customerPayload(context.booking);
  const recipient = safeText(context.preference?.recipient_email || payload.clientEmail || payload.customerEmail || payload.email, 254).toLowerCase();
  if (!EMAIL_RE.test(recipient)) throw new Error('CUSTOMER_EMAIL_UNAVAILABLE');
  const apiKey = env('RESEND_API_KEY');
  const from = env('RESEND_FROM_EMAIL');
  if (!apiKey || !from) throw new Error('INVOICE_EMAIL_PROVIDER_NOT_CONFIGURED');

  const { data: file, error: fileError } = await db.storage
    .from(BUCKET).download(result.document.pdf_storage_path);
  if (fileError || !file) throw new Error('DOCUMENT_PDF_DOWNLOAD_FAILED');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength < 10 || bytes.byteLength > 5 * 1024 * 1024 ||
      new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error('DOCUMENT_PDF_INVALID');
  }

  const title = result.document.document_type === 'tax_invoice' ? 'Tax invoice' : result.document.document_type === 'credit_note' ? 'Credit note' : 'Proforma / estimate';
  const html = `<p>Namaste ${escapeHtml(safeText(payload.clientName || payload.customerName || 'there', 80))},</p>
    <p>Please find your ${escapeHtml(title.toLowerCase())} from ${escapeHtml(safeText(context.workspace_draft?.profile?.businessName || 'the salon', 100))} attached as a PDF.</p>
    <p>Document number: <strong>${escapeHtml(safeText(result.document.document_number, 60))}</strong></p>
    <p>This message contains a booking document. A proforma / estimate is not a tax invoice.</p>`;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'booking-invoice-' + result.document.id,
    },
    body: JSON.stringify({
      from,
      to: [recipient],
      subject: title + ' ' + result.document.document_number,
      html,
      attachments: [{
        filename: safeText(result.document.document_number.replaceAll('/', '-') + '.pdf', 120),
        content: toBase64(bytes),
        content_type: 'application/pdf',
      }],
    }),
    signal: AbortSignal.timeout(15000),
  });
  const responseBody = await response.json().catch(() => ({}));
  if (!response.ok) {
    safeLogger.error('Booking invoice email provider rejected request', { status: response.status });
    throw new Error('INVOICE_EMAIL_SEND_FAILED');
  }
  return { sent: true, provider_id: safeText(responseBody.id, 100) || null };
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin');
  if (origin && !isAllowedBrowserOrigin(origin)) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
  const cors = browserCorsHeaders(origin, 'authorization,apikey,content-type,x-client-info,x-worker-token', 'GET,POST,OPTIONS');
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return respond({ error: 'POST_REQUIRED' }, 405);

  const url = env('SUPABASE_URL') || env('SUPABASE_PROJECT_URL');
  const serviceKey = resolveSupabaseServiceKey(name => env(name));
  if (!url || !serviceKey) return respond({ error: 'INVOICE_SERVICE_NOT_CONFIGURED' }, 503);

  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  try {
    const raw = new Uint8Array(await request.arrayBuffer());
    if (raw.byteLength > 16000) return respond({ error: 'REQUEST_TOO_LARGE' }, 413);
    const body = raw.byteLength ? JSON.parse(new TextDecoder().decode(raw)) : {};
    if (!body || typeof body !== 'object' || Array.isArray(body)) return respond({ error: 'INVALID_REQUEST' }, 400);

    const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const action = String(body.action || '');
    const getSettings = async (ownerId: string) => {
      const { data, error } = await db.rpc('studioflow_get_booking_invoice_settings', { p_owner_id: ownerId });
      if (error || !data) throw new Error('INVOICE_SETTINGS_UNAVAILABLE');
      return data;
    };
    const getContext = async (ownerId: string, bookingId: string) => {
      if (!UUID_RE.test(bookingId)) throw new Error('INVALID_BOOKING_ID');
      const { data, error } = await db.rpc('studioflow_get_booking_invoice_context', {
        p_owner_id: ownerId,
        p_booking_id: bookingId,
      });
      if (error || !data?.booking || data.booking.owner_id !== ownerId) throw new Error('BOOKING_NOT_FOUND');
      return data;
    };

    if (action === 'worker_process_queue') {
      const workerToken = request.headers.get('x-worker-token') || '';
      const { data: workerValid, error: workerError } = await db.rpc('studioflow_payments_verify_worker', {
        p_token: workerToken,
      });
      if (!workerToken || workerError || workerValid !== true) return respond({ error: 'WORKER_UNAUTHORIZED' }, 401);
      const enabled = env('BOOKING_INVOICE_ISSUANCE_ENABLED') === 'true' && env('BOOKING_INVOICE_MODE') === 'test';
      if (!enabled) return respond({ success: true, processed: 0, issuance_enabled: false });
      const { data: jobs, error: claimError } = await db.rpc('studioflow_claim_booking_invoice_jobs', { p_limit: 10 });
      if (claimError) throw new Error('INVOICE_JOB_CLAIM_FAILED');
      const results: Array<Record<string, unknown>> = [];
      for (const job of Array.isArray(jobs) ? jobs : []) {
        try {
          const context = await getContext(String(job.owner_id), String(job.booking_id));
          if (context.preference?.auto_enabled !== true) {
            await db.rpc('studioflow_finish_booking_invoice_job', {
              p_job_id: job.id, p_status: 'skipped', p_document_id: null, p_error_code: 'AUTO_INVOICE_DISABLED',
            });
            results.push({ job_id: job.id, status: 'skipped' });
            continue;
          }
          const type = job.document_type === 'tax_invoice' ? 'tax_invoice' : 'proforma';
          const issued = await issueDocument(db, String(job.owner_id), context, type);
          const { error: finishError } = await db.rpc('studioflow_finish_booking_invoice_job', {
            p_job_id: job.id, p_status: 'issued', p_document_id: issued.id, p_error_code: null,
          });
          if (finishError) throw new Error('INVOICE_JOB_FINISH_FAILED');
          results.push({ job_id: job.id, status: 'issued', document_number: issued.document_number });
        } catch (error) {
          const code = error instanceof Error ? error.message : 'INVOICE_JOB_FAILED';
          const permanent = new Set([
            'BOOKING_NOT_FOUND','BOOKING_NOT_INVOICE_ELIGIBLE','POSITIVE_BOOKING_TOTAL_REQUIRED','PROFORMA_ONLY_WHILE_UNPAID',
            'FULL_PAYMENT_REQUIRED_FOR_FINAL_TAX_INVOICE','PAYMENT_REFUND_STATE_BLOCKS_TAX_INVOICE',
            'VERIFIED_GST_BILLING_PROFILE_REQUIRED','TAX_CONFIGURATION_INCOMPLETE_OR_UNSUPPORTED',
            'TAX_DETAILS_NOT_CONFIRMED','PLACE_OF_SUPPLY_REQUIRED','RECIPIENT_DETAILS_REQUIRED','CUSTOMER_GSTIN_INVALID',
          ]).has(code);
          await db.rpc('studioflow_finish_booking_invoice_job', {
            p_job_id: job.id,
            p_status: permanent ? 'skipped' : 'failed',
            p_document_id: null,
            p_error_code: code,
          });
          safeLogger.error('Booking invoice worker job failed', { code: code.slice(0, 80) });
          results.push({ job_id: job.id, status: permanent ? 'skipped' : 'retry_scheduled' });
        }
      }
      return respond({ success: true, processed: results.length, results });
    }

    if (!token) return respond({ error: 'AUTH_REQUIRED' }, 401);
    const { data: authData, error: authError } = await db.auth.getUser(token);
    if (authError || !authData?.user?.id) return respond({ error: 'AUTH_INVALID' }, 401);
    const ownerId = authData.user.id;

    if (action === 'get_settings') {
      return respond({
        success: true,
        settings: await getSettings(ownerId),
        issuance_enabled: env('BOOKING_INVOICE_ISSUANCE_ENABLED') === 'true' && env('BOOKING_INVOICE_MODE') === 'test',
      });
    }

    if (action === 'save_settings') {
      const rateText = safeText(body.tax_rate_percent, 20);
      const rate = rateText ? Number(rateText) : NaN;
      const rateBps = Number.isFinite(rate) ? Math.round(rate * 100) : null;
      const { data, error } = await db.rpc('studioflow_save_booking_invoice_settings', {
        p_owner_id: ownerId,
        p_legal_name: safeText(body.legal_name, 200),
        p_gstin: safeText(body.gstin, 15).toUpperCase() || null,
        p_billing_address: safeText(body.billing_address, 1000),
        p_state_code: safeText(body.state_code, 2),
        p_postal_code: safeText(body.postal_code, 6),
        p_sac_code: safeText(body.sac_code, 6) || null,
        p_tax_rate_bps: rateBps,
        p_prices_include_tax: body.prices_include_tax === true,
        p_auto_issue_enabled: body.auto_issue_enabled === true,
        p_tax_details_confirmed: body.tax_details_confirmed === true,
      });
      if (error || !data?.saved) return respond({ error: 'INVOICE_SETTINGS_SAVE_FAILED' }, 400);
      return respond({ success: true, settings: await getSettings(ownerId) });
    }

    if (action === 'save_recipient') {
      const bookingId = String(body.booking_id || '');
      if (!UUID_RE.test(bookingId)) return respond({ error: 'INVALID_BOOKING_ID' }, 400);
      await getContext(ownerId, bookingId);
      const { data, error } = await db.rpc('studioflow_save_booking_invoice_recipient', {
        p_owner_id: ownerId,
        p_booking_id: bookingId,
        p_legal_name: safeText(body.legal_name, 180),
        p_gstin: safeText(body.gstin, 15).toUpperCase() || null,
        p_address: safeText(body.address, 500),
        p_state_code: safeText(body.state_code, 2),
        p_postal_code: safeText(body.postal_code, 6),
        p_email: safeText(body.email, 254) || null,
        p_phone: safeText(body.phone, 20) || null,
      });
      if (error || !data?.saved) {
        const message = String(error?.message || '');
        if (message.includes('FINAL_TAX_INVOICE_ALREADY_ISSUED')) return respond({ error: 'FINAL_TAX_INVOICE_ALREADY_ISSUED' }, 409);
        return respond({ error: message.includes('INVALID_BOOKING_INVOICE_RECIPIENT') ? 'INVALID_BOOKING_INVOICE_RECIPIENT' : 'RECIPIENT_DETAILS_SAVE_FAILED' }, 400);
      }
      return respond({ success: true, final_invoice_queued: data.final_invoice_queued === true });
    }

    if (action === 'set_auto') {
      const bookingId = String(body.booking_id || '');
      if (!UUID_RE.test(bookingId) || typeof body.enabled !== 'boolean') return respond({ error: 'INVALID_AUTO_SETTING' }, 400);
      const { data, error } = await db.rpc('studioflow_set_booking_invoice_auto', {
        p_owner_id: ownerId, p_booking_id: bookingId, p_enabled: body.enabled,
      });
      if (error || data !== true) return respond({ error: 'AUTO_SETTING_SAVE_FAILED' }, 400);
      return respond({ success: true });
    }

    const bookingId = String(body.booking_id || '');
    const context = await getContext(ownerId, bookingId);

    if (action === 'list') {
      return respond({ success: true, documents: context.documents || [], preference: context.preference || null, processed_refunds: context.processed_refunds || [] });
    }

    const enabled = env('BOOKING_INVOICE_ISSUANCE_ENABLED') === 'true' && env('BOOKING_INVOICE_MODE') === 'test';
    if (action === 'auto_process') {
      const autoEnabled = context.preference?.auto_enabled === true;
      if (!autoEnabled) return respond({ success: true, skipped: true, reason: 'AUTO_INVOICE_DISABLED' });
      if (!enabled) return respond({ success: true, skipped: true, reason: 'TEST_ISSUANCE_NOT_ENABLED' });
      const paid = context.booking.payment_status === 'paid_full';
      if (paid && !(context.documents || []).some((doc: any) => doc.document_type === 'tax_invoice')) {
        const result = await issueDocument(db, ownerId, context, 'tax_invoice');
        return respond({ success: true, generated: 'tax_invoice', document: result });
      }
      if (!paid && !(context.documents || []).some((doc: any) => doc.document_type === 'proforma')) {
        const result = await issueDocument(db, ownerId, context, 'proforma');
        return respond({ success: true, generated: 'proforma', document: result });
      }
      return respond({ success: true, skipped: true, reason: 'DOCUMENT_ALREADY_EXISTS_OR_FINAL_NOT_DUE' });
    }

    if (action === 'issue_credit_note') {
      if (!enabled) return respond({ error: 'TEST_ISSUANCE_NOT_ENABLED' }, 503);
      const result = await issueCreditNote(
        db,
        ownerId,
        context,
        safeText(body.refund_provider_id, 120),
        safeText(body.adjustment_reason, 300),
      );
      return respond({ success: true, document: result });
    }

    if (action === 'issue_proforma' || action === 'issue_final') {
      if (!enabled) return respond({ error: 'TEST_ISSUANCE_NOT_ENABLED' }, 503);
      const result = await issueDocument(db, ownerId, context, action === 'issue_final' ? 'tax_invoice' : 'proforma');
      return respond({ success: true, document: result });
    }

    if (action === 'download' || action === 'preview' || action === 'share_whatsapp') {
      const result = await signedDocumentUrl(db, ownerId, context, String(body.document_id || ''), action === 'download');
      if (action === 'share_whatsapp') {
        const phone = toWhatsappNumber(context.preference?.recipient_phone || customerPayload(context.booking).clientPhone || customerPayload(context.booking).customerPhone);
        const title = result.document.document_type === 'tax_invoice' ? 'Tax invoice' : result.document.document_type === 'credit_note' ? 'Credit note' : 'Proforma / estimate';
        const message = `${title} ${result.document.document_number} for your salon booking. Open the PDF within the next 15 minutes: ${result.signed_url}`;
        return respond({
          success: true,
          whatsapp_url: 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message),
          expires_in: result.expires_in,
        });
      }
      return respond({ success: true, signed_url: result.signed_url, expires_in: result.expires_in });
    }

    if (action === 'send_email') {
      const result = await sendInvoiceEmail(db, context, ownerId, String(body.document_id || ''));
      return respond({ success: true, ...result });
    }

    return respond({ error: 'UNKNOWN_ACTION' }, 400);
  } catch (error) {
    const code = error instanceof Error ? error.message : 'INVOICE_REQUEST_FAILED';
    safeLogger.error('Booking invoice request failed', { code: code.slice(0, 80) });
    const clientError = new Set([
      'BOOKING_NOT_FOUND','INVALID_BOOKING_ID','INVALID_DOCUMENT_ID','DOCUMENT_NOT_FOUND','INVALID_REFUND_REFERENCE',
      'BOOKING_NOT_INVOICE_ELIGIBLE','POSITIVE_BOOKING_TOTAL_REQUIRED','PROFORMA_ONLY_WHILE_UNPAID','FULL_PAYMENT_REQUIRED_FOR_FINAL_TAX_INVOICE',
      'PAYMENT_REFUND_STATE_BLOCKS_TAX_INVOICE','VERIFIED_GST_BILLING_PROFILE_REQUIRED',
      'TAX_CONFIGURATION_INCOMPLETE_OR_UNSUPPORTED','TAX_DETAILS_NOT_CONFIRMED','PLACE_OF_SUPPLY_REQUIRED','RECIPIENT_DETAILS_REQUIRED','CUSTOMER_GSTIN_INVALID',
      'CUSTOMER_WHATSAPP_NUMBER_UNAVAILABLE','CUSTOMER_EMAIL_UNAVAILABLE','INVOICE_EMAIL_PROVIDER_NOT_CONFIGURED',
      'INVALID_BOOKING_INVOICE_RECIPIENT','RECIPIENT_DETAILS_SAVE_FAILED','FINAL_TAX_INVOICE_ALREADY_ISSUED',
      'DOCUMENT_PDF_DOWNLOAD_FAILED','DOCUMENT_PDF_INVALID','INVOICE_EMAIL_SEND_FAILED',
      'ORIGINAL_TAX_INVOICE_NOT_FOUND','PROCESSED_REFUND_EVENT_REQUIRED','REFUND_DOES_NOT_MATCH_BOOKING_PAYMENT',
      'ORIGINAL_INVOICE_TAX_SNAPSHOT_INVALID','CREDIT_NOTE_REASON_REQUIRED','CREDIT_NOTE_DATA_DOES_NOT_MATCH_REFUND_ORIGINAL',
    ]);
    return respond({ error: clientError.has(code) ? code : 'INVOICE_REQUEST_FAILED' }, 400);
  }
});
