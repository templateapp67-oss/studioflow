import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import { safeLogger } from "../_shared/safeLogger.ts";
import {
  sanitizeRazorpayFailure,
  sanitizeRazorpayPaymentFailure,
} from "../_shared/razorpayProviderDiagnostics.mjs";
import { findOrderByReceipt } from "../_shared/razorpayOrderRecovery.ts";
import { buildSubscriptionPdf } from "../_shared/subscriptionPdf.ts";
import {
  calculateSubscriptionGst,
  formatPaise,
} from "../_shared/subscriptionTax.ts";
import {
  isAllowedSubscriptionOrigin,
  resolveSubscriptionDatabaseTarget,
  resolveSubscriptionGatewayState,
  subscriptionModeRequestError,
} from "../_shared/subscriptionEnvironment.mjs";
import { sendTransactionalEmail } from "../_shared/resendEmail.ts";
import { subscriptionPaymentSuccessTemplate } from "../_shared/subscriptionPaymentEmail.ts";
import {
  parseSubscriptionRequest,
  readSubscriptionRequest,
  sha256Hex,
  signatureMatches,
  SubscriptionWebhookError,
  verifyRazorpaySubscriptionEvent,
  workerTokenMatches,
} from "./webhook.ts";
import { SUBSCRIPTION_FEATURE_CATALOG } from "../_shared/subscriptionFeatureCatalog.ts";
import {
  DEFAULT_RECURRING_RETRY_POLICY,
  RECURRING_PLAN_CATALOG,
} from "../_shared/recurringPlanCatalog.ts";
import { provisionRazorpaySubscriptionMapping } from "../_shared/razorpaySubscriptionMapping.mjs";
import { processSubscriptionLifecycleWebhook } from "../_shared/subscriptionLifecycleWebhook.mjs";
import { awaitSubscriptionWebhookRpc } from "../_shared/subscriptionWebhookRpc.mjs";
import {
  acceptSubscriptionWebhookIngress,
  parseJsonObject,
  readBoundedRequestBody,
  sha256Hex,
  SubscriptionWebhookInputError,
  validateRazorpayWebhookMetadata,
  verifyHmacSha256Hex,
} from "../_shared/subscriptionWebhook.ts";

const PLANS = [
  "lite",
  "grow",
  "standard",
  "premium",
];

const PERIODS = ["days_30", "annual"];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ORDER_PATTERN = /^order_[A-Za-z0-9]+$/;
const PAYMENT_PATTERN = /^pay_[A-Za-z0-9]+$/;

type RazorpayProviderFailure = {
  providerStatus: number | null;
  providerCode: string;
  providerRequestId: string | null;
};

class RazorpayProviderError extends Error {
  constructor(readonly diagnostics: RazorpayProviderFailure) {
    super("RAZORPAY_PROVIDER_REQUEST_FAILED");
    this.name = "RazorpayProviderError";
  }
}

function safeDatabaseErrorCode(error: unknown): string {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return "DATABASE_RPC_FAILED";
  }
  const value = (error as { code?: unknown }).code;
  return typeof value === "string" && /^[A-Z0-9_]{1,24}$/.test(value)
    ? value
    : "DATABASE_RPC_FAILED";
}

function env(name: string): string {
  return Deno.env.get(name)?.trim() || "";
}

function isCapturedPayment(value: unknown): boolean {
  return value === true || value === 1 || value === "1";
}

function hasNoRefundedAmount(payment: Record<string, any>): boolean {
  return Number.isSafeInteger(payment.amount_refunded) &&
    payment.amount_refunded === 0;
}

function secretMatches(expected: string, supplied: string): boolean {
  let difference = expected.length ^ supplied.length;
  const length = Math.max(expected.length, supplied.length);
  for (let index = 0; index < length; index++) {
    difference |= (expected.charCodeAt(index) || 0) ^
      (supplied.charCodeAt(index) || 0);
  }
  return Boolean(expected) && difference === 0;
}

function getPublishableKey(): string {
  const legacy = env("SUPABASE_ANON_KEY");
  if (legacy) return legacy;

  // Supabase now injects named publishable keys as a JSON object.
  try {
    const keys = JSON.parse(
      Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}",
    );
    return typeof keys.default === "string" ? keys.default.trim() : "";
  } catch {
    return "";
  }
}

async function signatureMatches(
  secret: string,
  message: string | Uint8Array<ArrayBuffer>,
  signature: string,
): Promise<boolean> {
  const raw = typeof message === "string"
    ? new TextEncoder().encode(message)
    : message;
  return verifyHmacSha256Hex(secret, raw, signature);
}

Deno.serve(async (request: Request) => {
  const requestId = crypto.randomUUID();
  const requestStartedAt = performance.now();
  let diagnosticStage = "request_validation";
  const origin = request.headers.get("origin");

  const cors: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info, x-razorpay-signature, x-razorpay-event-id, x-subscription-webhook-worker-token, x-email-worker-token",

    "Access-Control-Allow-Methods": "POST, OPTIONS",

    // Reuse the safe preflight result for subsequent checkout/verification POSTs.
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
    "Access-Control-Expose-Headers": "X-Request-ID",
  };

  if (origin && isAllowedSubscriptionOrigin(origin)) {
    cors["Access-Control-Allow-Origin"] = origin;
  }

  const respond = (
    data: unknown,
    status = 200,
  ) =>
    new Response(
      JSON.stringify(data),
      {
        status,
        headers: {
          ...cors,
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Request-ID": requestId,
        },
      },
    );

  if (origin && !isAllowedSubscriptionOrigin(origin)) {
    return respond({ error: "ORIGIN_NOT_ALLOWED" }, 403);
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: cors,
    });
  }

  if (request.method !== "POST") {
    return respond({
      error: "METHOD_NOT_ALLOWED",
    }, 405);
  }

  const keyId = env(
    "SUBSCRIPTION_RAZORPAY_KEY_ID",
  );

  const keySecret = env(
    "SUBSCRIPTION_RAZORPAY_KEY_SECRET",
  );

  const webhookSecret = env(
    "SUBSCRIPTION_RAZORPAY_WEBHOOK_SECRET",
  );

  const mode = env(
    "SUBSCRIPTION_RAZORPAY_MODE",
  ).trim().toLowerCase();

  const requestOrigin = request.headers.get("origin") || "";

  const checkoutEnabled = env("SUBSCRIPTION_CHECKOUT_ENABLED") ===
    "true";

  // Auth and commercial operations always use the same verified project.
  const authProjectUrl = env("SUPABASE_URL");
  const authServiceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  const databaseTarget = resolveSubscriptionDatabaseTarget({
    authProjectUrl,
    authServiceKey,
    gatewayMode: mode,
    gatewayKeyId: keyId,
    requestOrigin,
  });
  const databaseSafe = databaseTarget.allowed;
  const supplierTaxReady =
    env("SUBSCRIPTION_INVOICE_ISSUANCE_ENABLED") === "true" &&
    env("SUBSCRIPTION_SUPPLIER_DETAILS_VERIFIED") === "true" &&
    env("SUBSCRIPTION_TAX_CLASSIFICATION_VERIFIED") === "true" &&
    validGstin(env("SUBSCRIPTION_SUPPLIER_GSTIN").toUpperCase()) &&
    Boolean(env("SUBSCRIPTION_SUPPLIER_LEGAL_NAME")) &&
    env("SUBSCRIPTION_SUPPLIER_ADDRESS").length >= 5 &&
    /^\d{2}$/.test(env("SUBSCRIPTION_SUPPLIER_STATE_CODE")) &&
    env("SUBSCRIPTION_SUPPLIER_GSTIN").slice(0, 2) ===
      env("SUBSCRIPTION_SUPPLIER_STATE_CODE") &&
    /^\d{6}$/.test(env("SUBSCRIPTION_SAC_CODE")) &&
    Number.isSafeInteger(Number(env("SUBSCRIPTION_GST_RATE_BPS"))) &&
    Number(env("SUBSCRIPTION_GST_RATE_BPS")) > 0 &&
    Number(env("SUBSCRIPTION_GST_RATE_BPS")) <= 10000;
  const isTestMode = databaseTarget.mode === "production-test";
  const { configured, webhookConfigured, checkoutReady } =
    resolveSubscriptionGatewayState({
      databaseTarget,
      keySecret,
      webhookSecret,
      checkoutEnabled,
      liveReleaseApproved: env("SUBSCRIPTION_LIVE_RELEASE_APPROVED") === "true",
      supplierTaxReady,
    });

  if (!authProjectUrl || !authServiceKey) {
    return respond({
      error: "AUTH_BACKEND_NOT_CONFIGURED",
    }, 503);
  }

  const authDb = createClient(
    authProjectUrl,
    authServiceKey,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );

  // No cross-project credentials or fallback. Existing signed events remain
  // processable when checkout is disabled; disabling new orders is not a refund kill switch.
  const db = databaseSafe ? authDb : null;

  async function provider(
    path: string,
    options: RequestInit = {},
    stage = "razorpay_api",
  ) {
    let response: Response;
    try {
      response = await fetch(
        `https://api.razorpay.com/v1/${path}`,
        {
          ...options,
          headers: {
            Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(15000),
        },
      );
    } catch (error) {
      const timedOut = error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      const diagnostics: RazorpayProviderFailure = {
        providerStatus: null,
        providerCode: timedOut ? "RAZORPAY_TIMEOUT" : "RAZORPAY_NETWORK_ERROR",
        providerRequestId: null,
      };
      safeLogger.error("Razorpay API transport failed", {
        request_id: requestId,
        stage,
        provider_code: diagnostics.providerCode,
      });
      throw new RazorpayProviderError(diagnostics);
    }

    let payload: unknown = null;
    const raw = await response.text();
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }
    const diagnostics = sanitizeRazorpayFailure(
      response.status,
      response.headers,
      payload,
    );

    if (!response.ok) {
      safeLogger.error("Razorpay API rejected request", {
        request_id: requestId,
        stage,
        provider_status: diagnostics.providerStatus,
        provider_code: diagnostics.providerCode,
        provider_request_id: diagnostics.providerRequestId,
      });
      throw new RazorpayProviderError(diagnostics);
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      const invalidResponse: RazorpayProviderFailure = {
        providerStatus: response.status,
        providerCode: "RAZORPAY_INVALID_RESPONSE",
        providerRequestId: diagnostics.providerRequestId,
      };
      safeLogger.error("Razorpay API returned an invalid response", {
        request_id: requestId,
        stage,
        provider_status: invalidResponse.providerStatus,
        provider_code: invalidResponse.providerCode,
        provider_request_id: invalidResponse.providerRequestId,
      });
      throw new RazorpayProviderError(invalidResponse);
    }

    return payload as Record<string, any>;
  }
  async function sha256Hex(bytes: Uint8Array): Promise<string> {
    const bytesCopy = new Uint8Array(bytes.byteLength);
    bytesCopy.set(bytes);
    const digest = await crypto.subtle.digest("SHA-256", bytesCopy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((value) => value.toString(16).padStart(2, "0"))
      .join("");
  }

  async function reconcileProviderOrder(order: {
    id: string;
    amount_paise: number;
    created_at: string;
  }, ownerId: string) {
    const createdAt = Date.parse(order.created_at);
    if (!Number.isFinite(createdAt)) {
      throw new Error("ORDER_RECONCILIATION_REQUIRED");
    }
    const from = Math.max(0, Math.floor(createdAt / 1000) - 60);
    const to = Math.floor(Date.now() / 1000) + 60;

    return await findOrderByReceipt(
      async (skip, count) => {
        const query = new URLSearchParams({
          from: String(from),
          to: String(to),
          count: String(count),
          skip: String(skip),
        });
        return await provider(
          "orders?" + query.toString(),
          {},
          "razorpay_order_reconcile",
        );
      },
      {
        receipt: order.id,
        amountPaise: Number(order.amount_paise),
        ownerId,
        purpose: isTestMode
          ? "nexora_subscription_test"
          : "nexora_subscription",
      },
    );
  }

  function currentFinancialYear(now = new Date()): string {
    const startYear = now.getUTCMonth() >= 3
      ? now.getUTCFullYear()
      : now.getUTCFullYear() - 1;
    return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
  }

  function validGstin(value: string): boolean {
    return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value);
  }

  async function issueSubscriptionInvoiceIfEligible(paymentId: string) {
    if (!db) return { issued: false, reason: "SUBSCRIPTION_DATABASE_REQUIRED" };
    try {
      const { data: existingInvoice, error: existingInvoiceError } = await db
        .rpc(
          "get_subscription_invoice_email_document",
          { p_provider_payment_id: paymentId },
        );
      if (existingInvoiceError) throw new Error("INVOICE_LOOKUP_FAILED");
      if (existingInvoice?.id) {
        if (!existingInvoice.pdf_storage_path) {
          return {
            issued: false,
            reason: "EXISTING_INVOICE_DOCUMENT_INCOMPLETE",
          };
        }
        return {
          issued: true,
          already_issued: true,
          invoice_id: existingInvoice.id,
          invoice_number: existingInvoice.invoice_number,
        };
      }
    } catch (error) {
      safeLogger.error(
        "Existing subscription invoice lookup pending",
        error instanceof Error ? error.name : "UnknownError",
      );
      return { issued: false, reason: "INVOICE_LOOKUP_FAILED" };
    }

    if (
      env("SUBSCRIPTION_INVOICE_ISSUANCE_ENABLED") !== "true" ||
      env("SUBSCRIPTION_SUPPLIER_DETAILS_VERIFIED") !== "true" ||
      env("SUBSCRIPTION_TAX_CLASSIFICATION_VERIFIED") !== "true"
    ) {
      safeLogger.error(
        "Subscription invoice issuance deferred",
        "SUPPLIER_TAX_CONFIGURATION_UNVERIFIED",
      );
      return { issued: false, reason: "SUPPLIER_TAX_CONFIGURATION_UNVERIFIED" };
    }
    try {
      const supplierGstin = env("SUBSCRIPTION_SUPPLIER_GSTIN").toUpperCase();
      const supplierLegalName = env("SUBSCRIPTION_SUPPLIER_LEGAL_NAME");
      const supplierAddress = env("SUBSCRIPTION_SUPPLIER_ADDRESS");
      const supplierState = env("SUBSCRIPTION_SUPPLIER_STATE_CODE");
      const sacCode = env("SUBSCRIPTION_SAC_CODE");
      const rateBps = Number(env("SUBSCRIPTION_GST_RATE_BPS") || "1800");

      if (
        !validGstin(supplierGstin) ||
        !supplierLegalName ||
        supplierAddress.length < 5 ||
        !/^\d{2}$/.test(supplierState) ||
        supplierGstin.slice(0, 2) !== supplierState ||
        !/^\d{6}$/.test(sacCode) ||
        !Number.isSafeInteger(rateBps) ||
        rateBps <= 0 ||
        rateBps > 10000
      ) {
        safeLogger.error(
          "Subscription invoice issuance deferred",
          "SUPPLIER_TAX_DETAILS_INVALID",
        );
        return { issued: false, reason: "SUPPLIER_TAX_DETAILS_INVALID" };
      }

      const { data: context, error: contextError } = await db.rpc(
        "get_subscription_payment_context",
        { p_provider_payment_id: paymentId },
      );
      if (
        contextError || !context?.payment_event_id || !context?.billing_profile
      ) {
        safeLogger.error(
          "Subscription invoice issuance deferred",
          "INVOICE_CONTEXT_NOT_AVAILABLE",
        );
        return { issued: false, reason: "INVOICE_CONTEXT_NOT_AVAILABLE" };
      }

      const profile = context.billing_profile;
      const recipientState = String(profile.state_code || "");
      const recipientGstin = String(profile.gstin || "").toUpperCase();
      if (!/^\d{2}$/.test(recipientState)) {
        safeLogger.error(
          "Subscription invoice issuance deferred",
          "RECIPIENT_STATE_REQUIRED",
        );
        return { issued: false, reason: "RECIPIENT_STATE_REQUIRED" };
      }
      if (
        recipientGstin &&
        (!validGstin(recipientGstin) ||
          recipientGstin.slice(0, 2) !== recipientState)
      ) {
        safeLogger.error(
          "Subscription invoice issuance deferred",
          "RECIPIENT_GSTIN_INVALID",
        );
        return { issued: false, reason: "RECIPIENT_GSTIN_INVALID" };
      }

      const supplyKind = recipientState === supplierState
        ? "intra_state"
        : "inter_state";
      const breakdown = calculateSubscriptionGst(
        Number(context.amount_paise),
        supplyKind,
        rateBps,
      );
      const invoiceType = recipientGstin ? "b2b" : "b2c";
      const environment = mode === "test" ? "test" : "live";
      const { data: invoiceNumber, error: numberError } = await db.rpc(
        "reserve_subscription_invoice_number",
        { p_prefix: "NEXORA", p_financial_year: currentFinancialYear() },
      );
      if (numberError || typeof invoiceNumber !== "string") {
        throw new Error("INVOICE_NUMBER_RESERVATION_FAILED");
      }

      const issuedAt = new Date().toISOString();
      const issuerSnapshot = {
        legal_name: supplierLegalName,
        gstin: supplierGstin,
        address: supplierAddress,
        state_code: supplierState,
      };
      const recipientSnapshot = {
        legal_name: String(profile.legal_name || ""),
        gstin: recipientGstin || null,
        address: String(profile.billing_address || ""),
        state_code: recipientState,
        postal_code: String(profile.postal_code || ""),
      };
      const serviceSnapshot = {
        product: "NEXORA SalonOS",
        plan_key: String(context.plan_key),
        billing_period: String(context.billing_period),
        description: `${String(context.plan_key).toUpperCase()} ${
          String(context.billing_period)
        } subscription`,
        gross_paise: breakdown.grossPaise,
        currency: "INR",
      };

      const pdf = buildSubscriptionPdf([
        "NEXORA SUBSCRIPTION TAX INVOICE",
        `Invoice number: ${invoiceNumber}`,
        `Issued at: ${issuedAt}`,
        `Environment: ${environment.toUpperCase()}`,
        `Supplier: ${supplierLegalName}`,
        `Supplier GSTIN: ${supplierGstin}`,
        `Supplier state: ${supplierState}`,
        `Supplier address: ${supplierAddress}`,
        `Customer: ${recipientSnapshot.legal_name}`,
        `Customer GSTIN: ${recipientGstin || "B2C"}`,
        `Customer state: ${recipientState}`,
        `Customer address: ${recipientSnapshot.address}`,
        `Customer pincode: ${recipientSnapshot.postal_code}`,
        `Service: ${serviceSnapshot.description}`,
        `SAC: ${sacCode}`,
        `Tax rate: ${rateBps / 100}%`,
        `Taxable amount: INR ${formatPaise(breakdown.taxablePaise)}`,
        `CGST: INR ${formatPaise(breakdown.cgstPaise)}`,
        `SGST: INR ${formatPaise(breakdown.sgstPaise)}`,
        `IGST: INR ${formatPaise(breakdown.igstPaise)}`,
        `Total (GST inclusive): INR ${formatPaise(breakdown.grossPaise)}`,
      ]);
      const pdfHash = await sha256Hex(pdf);
      const storagePath = `${environment}/${context.owner_id}/${
        invoiceNumber.replaceAll("/", "-")
      }.pdf`;
      const { error: uploadError } = await db.storage
        .from("subscription-invoices")
        .upload(storagePath, pdf, {
          contentType: "application/pdf",
          upsert: false,
          cacheControl: "no-store",
        });
      if (uploadError) throw new Error("INVOICE_PDF_UPLOAD_FAILED");

      const { data: invoice, error: invoiceError } = await db.rpc(
        "record_subscription_invoice",
        {
          p_invoice_number: invoiceNumber,
          p_owner_id: context.owner_id,
          p_workspace_term_id: context.workspace_term_id,
          p_payment_event_id: context.payment_event_id,
          p_invoice_type: invoiceType,
          p_environment: environment,
          p_issuer_snapshot: issuerSnapshot,
          p_recipient_snapshot: recipientSnapshot,
          p_service_snapshot: serviceSnapshot,
          p_sac_code: sacCode,
          p_place_of_supply_state_code: recipientState,
          p_supply_kind: supplyKind,
          p_tax_rate_bps: rateBps,
          p_taxable_paise: breakdown.taxablePaise,
          p_cgst_paise: breakdown.cgstPaise,
          p_sgst_paise: breakdown.sgstPaise,
          p_igst_paise: breakdown.igstPaise,
          p_gross_paise: breakdown.grossPaise,
          p_pdf_storage_path: storagePath,
          p_pdf_sha256: pdfHash,
        },
      );
      if (invoiceError || !invoice?.id) {
        await db.storage.from("subscription-invoices").remove([storagePath]);
        // A concurrent webhook or browser verification may have recorded the
        // same immutable invoice after our initial lookup. Reconcile it.
        const { data: racedInvoice, error: racedLookupError } = await db.rpc(
          "get_subscription_invoice_for_payment",
          { p_provider_payment_id: paymentId },
        );
        if (!racedLookupError && racedInvoice?.id) {
          return {
            issued: true,
            duplicate: true,
            invoice_id: racedInvoice.id,
            invoice_number: racedInvoice.invoice_number,
          };
        }
        throw new Error("INVOICE_LEDGER_WRITE_FAILED");
      }
      return {
        issued: true,
        invoice_number: invoice.invoice_number,
        invoice_id: invoice.id,
      };
    } catch (error) {
      safeLogger.error(
        "Subscription invoice issuance pending",
        error instanceof Error ? error.message : "UnknownError",
      );
      return { issued: false, reason: "INVOICE_ISSUANCE_FAILED" };
    }
  }

  async function finishSubscriptionPaymentSuccessEmailJob(
    paymentId: string,
    success: boolean,
    retryable: boolean,
    errorCode: string | null,
    resendEmailId: string | null = null,
  ): Promise<boolean> {
    if (!db) return false;
    const { data, error } = await db.rpc("finish_subscription_payment_success_email_job", {
      p_payment_id: paymentId,
      p_success: success,
      p_retryable: retryable,
      p_error_code: errorCode,
      p_resend_email_id: resendEmailId,
    });
    if (!db) throw new Error("SUBSCRIPTION_DATABASE_REQUIRED");
    const { data, error } = await db.rpc(
      "finish_subscription_payment_success_email_job",
      {
        p_payment_id: paymentId,
        p_success: success,
        p_retryable: retryable,
        p_error_code: errorCode,
        p_resend_email_id: resendEmailId,
      },
    );
    if (error || data !== true) {
      safeLogger.error(
        "Subscription payment email job state update pending",
        "PAYMENT_EMAIL_JOB_UPDATE_FAILED",
      );
      return false;
    }
    return true;
  }

  async function processSubscriptionPaymentSuccessEmail(
    paymentId: string,
    invoiceAttempt?: Record<string, unknown>,
  ) {
    if (isTestMode || !databaseSafe || !db) {
      return {
        sent: false,
        pending: false,
        reason: "LIVE_SUBSCRIPTION_PAYMENT_REQUIRED",
      };
    }

    try {
      const { data: job, error: jobError } = await db
        .from("studioflow_subscription_payment_success_email_jobs")
        .select("payment_id,status")
        .eq("payment_id", paymentId)
        .maybeSingle();
      if (jobError || !job) throw new Error("PAYMENT_EMAIL_JOB_NOT_FOUND");
      if (job.status !== "sending") {
        return {
          sent: job.status === "sent",
          duplicate: true,
          pending: job.status !== "sent",
        };
      }

      const invoiceResult = invoiceAttempt ??
        await issueSubscriptionInvoiceIfEligible(paymentId);
      if (invoiceResult.issued !== true) {
        const reason = String(invoiceResult.reason || "INVOICE_PENDING").slice(
          0,
          80,
        );
        await finishSubscriptionPaymentSuccessEmailJob(
          paymentId,
          false,
          true,
          reason,
        );
        safeLogger.error(
          "Subscription success email deferred until invoice is ready",
          reason,
        );
        return { sent: false, pending: true, reason };
      }

      const [
        { data: context, error: contextError },
        { data: invoice, error: invoiceError },
      ] = await Promise.all([
        db.rpc("get_subscription_payment_success_email_context", {
          p_provider_payment_id: paymentId,
        }),
        db.rpc("get_subscription_invoice_email_document", {
          p_provider_payment_id: paymentId,
        }),
      ]);
      if (contextError || !context) {
        throw new Error("PAYMENT_EMAIL_CONTEXT_UNAVAILABLE");
      }
      if (
        invoiceError ||
        invoice?.environment !== "live" ||
        invoice?.pdf_bucket !== "subscription-invoices" ||
        typeof invoice?.pdf_storage_path !== "string" ||
        typeof invoice?.invoice_number !== "string" ||
        !invoice.invoice_number
      ) {
        throw new Error("LIVE_SUBSCRIPTION_INVOICE_DOCUMENT_UNAVAILABLE");
      }

      const recipientEmail = String(context.recipient_email || "").trim()
        .toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
        throw new Error("PAYMENT_EMAIL_RECIPIENT_UNAVAILABLE");
      }
      if (
        context.provider_payment_id !== paymentId ||
        typeof context.provider_order_id !== "string" ||
        !ORDER_PATTERN.test(context.provider_order_id) ||
        context.currency !== "INR" ||
        !Number.isSafeInteger(Number(context.amount_paise)) ||
        Number(context.amount_paise) <= 0
      ) {
        throw new Error("PAYMENT_EMAIL_CONTEXT_INVALID");
      }

      const ownerId = String(context.owner_id || "");
      const workspaceTermId = String(context.workspace_term_id || "");
      const invoiceNumber = String(invoice.invoice_number);
      const invoiceAmounts = [
        Number(invoice.taxable_paise),
        Number(invoice.cgst_paise),
        Number(invoice.sgst_paise),
        Number(invoice.igst_paise),
      ];
      const invoiceGrossPaise = Number(invoice.gross_paise);
      const expectedInvoicePath = `live/${ownerId}/${
        invoiceNumber.replaceAll("/", "-")
      }.pdf`;
      if (
        !UUID_PATTERN.test(ownerId) ||
        !UUID_PATTERN.test(workspaceTermId) ||
        invoice.owner_id !== ownerId ||
        invoice.workspace_term_id !== workspaceTermId ||
        invoice.currency !== context.currency ||
        invoice.currency !== "INR" ||
        !Number.isSafeInteger(invoiceGrossPaise) ||
        invoiceGrossPaise !== Number(context.amount_paise) ||
        !invoiceAmounts.every((amount) =>
          Number.isSafeInteger(amount) && amount >= 0
        ) ||
        invoiceAmounts[0] <= 0 ||
        invoiceAmounts.reduce((sum, amount) => sum + amount, 0) !==
          invoiceGrossPaise ||
        invoice.pdf_storage_path !== expectedInvoicePath ||
        !/^[a-f0-9]{64}$/i.test(String(invoice.pdf_sha256 || ""))
      ) {
        throw new Error("SUBSCRIPTION_INVOICE_DOCUMENT_MISMATCH");
      }

      const startsAtMs = Date.parse(String(context.starts_at || ""));
      const endsAtMs = Date.parse(String(context.ends_at || ""));
      const paidAtMs = Date.parse(String(context.payment_at || ""));
      if (
        !Number.isFinite(startsAtMs) ||
        !Number.isFinite(endsAtMs) ||
        endsAtMs <= startsAtMs ||
        !Number.isFinite(paidAtMs)
      ) {
        throw new Error("SUBSCRIPTION_TERM_DATES_INVALID");
      }

      const entitlements =
        context.entitlements && typeof context.entitlements === "object"
          ? context.entitlements
          : {};
      const features =
        entitlements.features && typeof entitlements.features === "object"
          ? entitlements.features
          : {};
      const includedFeatureKeys = Object.entries(features)
        .filter(([, enabled]) => enabled === true)
        .map(([key]) => key);
      const unknownFeatureKeys = includedFeatureKeys.filter((key) =>
        !SUBSCRIPTION_FEATURE_CATALOG[key]
      );
      if (unknownFeatureKeys.length) {
        safeLogger.error(
          "Subscription plan contains feature IDs without catalogue metadata",
          {
            count: unknownFeatureKeys.length,
            keys: unknownFeatureKeys.slice(0, 20),
          },
        );
      }
      const includedFeatures = includedFeatureKeys.map((key) => {
        const descriptor = SUBSCRIPTION_FEATURE_CATALOG[key];
        return descriptor
          ? descriptor.label + " — " + descriptor.description
          : key.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (letter) =>
            letter.toUpperCase());
      });
      if (includedFeatures.length === 0) {
        throw new Error("PLAN_FEATURE_SNAPSHOT_MISSING");
      }

      const limits =
        entitlements.limits && typeof entitlements.limits === "object"
          ? entitlements.limits
          : {};
      const quotaDetails: string[] = [];
      for (const [key, value] of Object.entries(limits)) {
        if (!value || typeof value !== "object") continue;
        const limit = value as Record<string, unknown>;
        const label = key.replace(/[-_]+/g, " ").replace(
          /\b[a-z]/g,
          (letter) => letter.toUpperCase(),
        );
        if (limit.configured === false) {
          quotaDetails.push(label + ": not configured for this plan");
        } else if (
          typeof limit.maximum === "number" && Number.isFinite(limit.maximum)
        ) quotaDetails.push(label + ": maximum " + String(limit.maximum));
        else if (limit.maximum === null) {
          quotaDetails.push(label + ": no maximum recorded");
        }
      }

      const { data: invoiceFile, error: downloadError } = await db.storage
        .from(String(invoice.pdf_bucket))
        .download(String(invoice.pdf_storage_path));
      if (downloadError || !invoiceFile) {
        throw new Error("SUBSCRIPTION_INVOICE_DOWNLOAD_FAILED");
      }
      const pdfBytes = new Uint8Array(await invoiceFile.arrayBuffer());
      if (
        pdfBytes.length < 10 ||
        pdfBytes.length > 5 * 1024 * 1024 ||
        new TextDecoder().decode(pdfBytes.subarray(0, 5)) !== "%PDF-"
      ) {
        throw new Error("SUBSCRIPTION_INVOICE_PDF_INVALID");
      }
      if (await sha256Hex(pdfBytes) !== invoice.pdf_sha256) {
        throw new Error("SUBSCRIPTION_INVOICE_HASH_MISMATCH");
      }

      const billingCycle = context.billing_period === "annual"
        ? "Annual (12 months)"
        : context.billing_period === "days_30"
        ? "30-day"
        : String(context.billing_period);
      const actualDays = Math.round((endsAtMs - startsAtMs) / 86400000);
      const duration =
        (context.billing_period === "annual" ? "12 months; " : "") +
        actualDays + " calendar days";
      const planName = String(context.plan_key || "Subscription")
        .replace(/[-_]+/g, " ")
        .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
      const emailFeatures = Object.fromEntries(
        includedFeatureKeys.map((key) => {
          const descriptor = SUBSCRIPTION_FEATURE_CATALOG[key];
          const label = descriptor?.label ||
            key.replace(/[-_]+/g, " ").replace(
              /\\b[a-z]/g,
              (letter) => letter.toUpperCase(),
            );
          return [label, { label, description: descriptor?.description || "" }];
        }),
      );
      const billingPeriod = context.billing_period === "annual"
        ? "annual"
        : context.billing_period === "days_30"
        ? "days_30"
        : null;
      if (!billingPeriod) {
        throw new Error("SUBSCRIPTION_BILLING_PERIOD_INVALID");
      }
      if (invoice.invoice_type !== "b2b" && invoice.invoice_type !== "b2c") {
        throw new Error("SUBSCRIPTION_INVOICE_TYPE_INVALID");
      }
      if (
        !Number.isSafeInteger(Number(invoice.tax_rate_bps)) ||
        Number(invoice.tax_rate_bps) < 0 || Number(invoice.tax_rate_bps) > 10000
      ) {
        throw new Error("SUBSCRIPTION_INVOICE_TAX_RATE_INVALID");
      }
      const content = subscriptionPaymentSuccessTemplate({
        customerName: String(context.recipient_name || "there"),
        planKey: String(context.plan_key || ""),
        billingPeriod,
        activationStatus: startsAtMs > Date.now() ? "scheduled" : "active",
        startsAt: String(context.starts_at),
        endsAt: String(context.ends_at),
        paymentId,
        orderId: String(context.provider_order_id),
        paymentAmountPaise: Number(context.amount_paise),
        paidAt: String(context.payment_at || ""),
        features: emailFeatures,
        limits: limits as Record<string, unknown>,
        commissionBps: Number(entitlements.commission_bps ?? 0),
        invoice: {
          invoiceNumber,
          invoiceType: invoice.invoice_type,
          taxRateBps: Number(invoice.tax_rate_bps),
          taxablePaise: Number(invoice.taxable_paise),
          cgstPaise: Number(invoice.cgst_paise),
          sgstPaise: Number(invoice.sgst_paise),
          igstPaise: Number(invoice.igst_paise),
          grossPaise: invoiceGrossPaise,
          currency: String(invoice.currency),
        },
      });
      const fileName = "NEXORA-" +
        String(invoice.invoice_number).replace(/[^A-Za-z0-9._-]/g, "-") +
        ".pdf";
      const result = await sendTransactionalEmail(db, {
        eventKey: "subscription-payment-success/" + paymentId,
        kind: "subscription_payment_success",
        recipientEmail,
        paymentId,
        content,
        attachments: [{
          bucket: "subscription-invoices",
          path: String(invoice.pdf_storage_path),
          filename: fileName,
          contentType: "application/pdf",
        }],
      });

      if (result.accepted === true || result.success === true) {
        const marked = await finishSubscriptionPaymentSuccessEmailJob(
          paymentId,
          true,
          false,
          null,
          result.emailId || null,
        );
        return {
          sent: true,
          accepted: true,
          duplicate: Boolean(result.duplicate),
          trackingPending: !marked,
          emailId: result.emailId,
        };
      }

      const retryable = !result.suppressed &&
        (result.retryable ?? Boolean(result.error));
      await finishSubscriptionPaymentSuccessEmailJob(
        paymentId,
        false,
        retryable,
        result.suppressed ? "recipient_suppressed" : "resend_send_failed",
      );
      safeLogger.error(
        "Subscription payment success email deferred",
        result.suppressed ? "RECIPIENT_SUPPRESSED" : "RESEND_SEND_FAILED",
      );
      return {
        sent: false,
        pending: retryable,
        suppressed: Boolean(result.suppressed),
      };
    } catch (error) {
      const code =
        error instanceof Error && /^[A-Z][A-Z0-9_]{1,79}$/.test(error.message)
          ? error.message
          : "SUBSCRIPTION_PAYMENT_EMAIL_FAILED";
      await finishSubscriptionPaymentSuccessEmailJob(
        paymentId,
        false,
        true,
        code,
      );
      safeLogger.error(
        "Subscription payment success email processing failed",
        code,
      );
      return { sent: false, pending: true, reason: code };
    }
  }

  async function issueSubscriptionCreditNoteIfEligible(refund: {
    id: string;
    provider_refund_id: string;
    amount_paise: number;
    status: string;
    reason?: string | null;
  }, paymentId: string) {
    if (refund.status !== "processed" || !db) {
      return { issued: false, reason: "REFUND_NOT_PROCESSED" };
    }
    try {
      const { data: existing, error: lookupError } = await db.rpc(
        "find_subscription_credit_note", { p_refund_id: refund.id },
      );
      if (lookupError) throw new Error("CREDIT_NOTE_LOOKUP_FAILED");
      if (existing) return { issued: true, duplicate: true, credit_note_number: existing };

      const { data: existingNote, error: existingNoteError } = await db.rpc(
        "get_subscription_credit_note_for_refund",
        { p_refund_id: refund.id },
      );
      if (existingNoteError) throw new Error("CREDIT_NOTE_LOOKUP_FAILED");
      if (existingNote?.id && existingNote?.credit_note_number) {
        return {
          issued: true,
          already_issued: true,
          credit_note_number: existingNote.credit_note_number,
        };
      }
      const { data: invoice, error: invoiceError } = await db.rpc(
        "get_subscription_invoice_for_payment",
        { p_provider_payment_id: paymentId },
      );
      if (invoiceError || !invoice?.id) {
        return { issued: false, reason: "ORIGINAL_TAX_INVOICE_NOT_AVAILABLE" };
      }
      const breakdown = calculateSubscriptionGst(
        Number(refund.amount_paise),
        invoice.supply_kind,
        Number(invoice.tax_rate_bps),
      );
      const { data: creditNumber, error: numberError } = await db.rpc(
        "reserve_subscription_invoice_number",
        { p_prefix: "NEXORA-CN", p_financial_year: currentFinancialYear() },
      );
      if (numberError || typeof creditNumber !== "string") {
        throw new Error("CREDIT_NOTE_NUMBER_RESERVATION_FAILED");
      }
      const issuedAt = new Date().toISOString();
      const pdf = buildSubscriptionPdf([
        "NEXORA SUBSCRIPTION REFUND CREDIT NOTE",
        `Credit note number: ${creditNumber}`,
        `Original invoice: ${invoice.invoice_number}`,
        `Issued at: ${issuedAt}`,
        `Reason: ${String(refund.reason || "Subscription refund")}`,
        `Environment: ${String(invoice.environment).toUpperCase()}`,
        `Taxable credit: INR ${formatPaise(breakdown.taxablePaise)}`,
        `CGST credit: INR ${formatPaise(breakdown.cgstPaise)}`,
        `SGST credit: INR ${formatPaise(breakdown.sgstPaise)}`,
        `IGST credit: INR ${formatPaise(breakdown.igstPaise)}`,
        `Gross credit: INR ${formatPaise(breakdown.grossPaise)}`,
      ]);
      const pdfHash = await sha256Hex(pdf);
      const storagePath = `${invoice.environment}/${invoice.owner_id}/${
        creditNumber.replaceAll("/", "-")
      }.pdf`;
      const { error: uploadError } = await db.storage
        .from("subscription-invoices")
        .upload(storagePath, pdf, {
          contentType: "application/pdf",
          upsert: false,
          cacheControl: "no-store",
        });
      if (uploadError) throw new Error("CREDIT_NOTE_PDF_UPLOAD_FAILED");
      const { data: note, error: noteError } = await db.rpc(
        "record_subscription_credit_note",
        {
          p_credit_note_number: creditNumber,
          p_invoice_id: invoice.id,
          p_refund_id: refund.id,
          p_reason: String(refund.reason || "Subscription refund"),
          p_taxable_paise: breakdown.taxablePaise,
          p_cgst_paise: breakdown.cgstPaise,
          p_sgst_paise: breakdown.sgstPaise,
          p_igst_paise: breakdown.igstPaise,
          p_gross_paise: breakdown.grossPaise,
          p_pdf_storage_path: storagePath,
          p_pdf_sha256: pdfHash,
        },
      );
      if (noteError || !note?.id) {
        const { data: racedNote, error: racedLookupError } = await db.rpc(
          "find_subscription_credit_note", { p_refund_id: refund.id },
        );
        if (!racedLookupError && racedNote !== creditNumber) {
          await db.storage.from("subscription-invoices").remove([storagePath]);
        }
        if (racedNote) return { issued: true, duplicate: true, credit_note_number: racedNote };
        throw new Error("CREDIT_NOTE_LEDGER_WRITE_FAILED");
      }
      return { issued: true, credit_note_number: note.credit_note_number };
    } catch (error) {
      safeLogger.error(
        "Subscription credit note issuance pending",
        error instanceof Error ? error.name : "UnknownError",
      );
      return { issued: false, reason: "CREDIT_NOTE_ISSUANCE_FAILED" };
    }
  }

  async function activateVerifiedPayment(
    paymentId: string,
    orderId: string,
    preverifiedPayment?: Record<string, any>,
    preverifiedOrder?: Record<string, any>,
    fromWorker = false,
  ) {
    if (!databaseSafe || !db) throw new Error("SUBSCRIPTION_DATABASE_REQUIRED");
    if (!PAYMENT_PATTERN.test(paymentId) || !ORDER_PATTERN.test(orderId)) {
      throw new Error("INVALID_PAYMENT_REFERENCE");
    }

    const payment = preverifiedPayment ?? await provider(`payments/${encodeURIComponent(paymentId)}`);
    if (
      payment.id !== paymentId ||
      payment.order_id !== orderId ||
      payment.status !== "captured" ||
      !isCapturedPayment(payment.captured) ||
      payment.currency !== "INR" ||
      !Number.isSafeInteger(payment.amount) ||
      payment.amount <= 0 ||
      !hasNoRefundedAmount(payment)
    ) {
      throw new Error("PAYMENT_NOT_VERIFIED");
    }

    const providerOrder = preverifiedOrder ?? await provider(`orders/${encodeURIComponent(orderId)}`);
    const providerOrder = await provider(
      `orders/${encodeURIComponent(orderId)}`,
    );
    if (
      providerOrder.id !== orderId ||
      providerOrder.notes?.purpose !== "nexora_subscription" ||
      providerOrder.receipt !== providerOrder.notes?.subscription_order ||
      typeof providerOrder.receipt !== "string" ||
      !UUID_PATTERN.test(providerOrder.receipt) ||
      providerOrder.currency !== "INR" ||
      providerOrder.amount !== payment.amount
    ) {
      throw new Error("SUBSCRIPTION_ORDER_RECEIPT_INVALID");
    }

    const { data, error } = await db.rpc(
      "studioflow_activate_paid_subscription",
      {
        p_provider_order: orderId,
        p_provider_payment: paymentId,
        p_amount_paise: payment.amount,
        p_currency: "INR",
      },
    );
    if (error) throw new Error("SUBSCRIPTION_ACTIVATION_FAILED");

    const { error: attemptError } = await db.rpc(
      "record_subscription_payment_attempt",
      {
        p_order_id: providerOrder.receipt,
        p_provider_payment_id: paymentId,
        p_status: "captured",
        p_amount_paise: payment.amount,
        p_currency: "INR",
        p_error_code: null,
        p_error_description: null,
      },
    );
    if (attemptError && fromWorker) throw new Error("PAYMENT_ATTEMPT_LEDGER_FAILED");
    if (attemptError) safeLogger.error("Subscription captured-attempt ledger pending", "PAYMENT_ATTEMPT_LEDGER_FAILED");
    if (attemptError) {
      safeLogger.error(
        "Subscription captured-attempt ledger pending",
        "PAYMENT_ATTEMPT_LEDGER_FAILED",
      );
      // The activation RPC has already committed the unique capture event,
      // paid order, entitlement and audit row. Retry this idempotent flow so
      // the attempt ledger can catch up; the commercial RPC returns duplicate
      // success rather than applying the payment or term a second time.
      throw new Error("PAYMENT_ATTEMPT_LEDGER_FAILED");
    }

    let invoice: Record<string, unknown> = {
      issued: false,
      reason: "SUBSCRIPTION_NOT_ACTIVATED",
    };
    let email: Record<string, unknown> = { queued: false };
    if (data?.success === true) {
      invoice = await issueSubscriptionInvoiceIfEligible(paymentId);
      const { data: jobClaim, error: jobClaimError } = await db.rpc(
        "claim_subscription_payment_success_email_job",
        { p_payment_id: paymentId },
      );
      if (jobClaimError) {
        if (fromWorker) throw new Error("PAYMENT_EMAIL_JOB_CLAIM_FAILED");
        safeLogger.error("Subscription payment email queue claim pending", "PAYMENT_EMAIL_JOB_CLAIM_FAILED");
        safeLogger.error(
          "Subscription payment email queue claim pending",
          "PAYMENT_EMAIL_JOB_CLAIM_FAILED",
        );
        email = { queued: true, pending: true };
      } else if (jobClaim?.claimed === true) {
        email = await processSubscriptionPaymentSuccessEmail(
          paymentId,
          invoice,
        );
      } else {
        email = {
          queued: true,
          pending: jobClaim?.status !== "sent",
          duplicate: true,
        };
      }
    }
    return { activation: data, invoice, email };
  }

  async function recordVerifiedTestPayment(
    paymentId: string,
    orderId: string,
    ownerId: string,
    attemptStatus: "authorized" | "failed" | "captured" = "captured",
    preverifiedPayment?: Record<string, any>,
    preverifiedOrder?: Record<string, any>,
  ) {
    if (!isTestMode || !databaseSafe || !db) {
      throw new Error("SUBSCRIPTION_TEST_DATABASE_REQUIRED");
    }
    if (
      !PAYMENT_PATTERN.test(paymentId) || !ORDER_PATTERN.test(orderId) ||
      !UUID_PATTERN.test(ownerId)
    ) {
      throw new Error("INVALID_TEST_PAYMENT_REFERENCE");
    }

    const payment = preverifiedPayment ?? await provider(`payments/${encodeURIComponent(paymentId)}`);
    const expectedStatus = attemptStatus;
    if (
      payment.id !== paymentId ||
      payment.order_id !== orderId ||
      payment.status !== expectedStatus ||
      (attemptStatus === "captured" && !isCapturedPayment(payment.captured)) ||
      payment.currency !== "INR" ||
      !Number.isSafeInteger(payment.amount) ||
      payment.amount <= 0 ||
      (attemptStatus === "captured" && !hasNoRefundedAmount(payment))
    ) {
      throw new Error("TEST_PAYMENT_NOT_VERIFIED");
    }

    const providerOrder = preverifiedOrder ?? await provider(`orders/${encodeURIComponent(orderId)}`);
    const providerOrder = await provider(
      `orders/${encodeURIComponent(orderId)}`,
    );
    if (
      providerOrder.notes?.purpose !== "nexora_subscription_test" ||
      providerOrder.receipt !== providerOrder.notes?.subscription_order ||
      typeof providerOrder.receipt !== "string" ||
      !UUID_PATTERN.test(providerOrder.receipt) ||
      providerOrder.notes?.workspace_owner !== ownerId
    ) {
      throw new Error("TEST_SUBSCRIPTION_ORDER_RECEIPT_INVALID");
    }

    const failure = sanitizeRazorpayPaymentFailure(
      payment.error_code,
      payment.error_description,
    );
    const { data, error } = await db.rpc(
      "record_subscription_test_payment_attempt",
      {
        p_owner: ownerId,
        p_order_id: providerOrder.receipt,
        p_provider_order_id: orderId,
        p_provider_payment_id: paymentId,
        p_status: attemptStatus,
        p_amount_paise: payment.amount,
        p_currency: "INR",
        p_error_code: failure.errorCode,
        p_error_description: failure.errorDescription,
      },
    );
    if (error || !data) throw new Error("TEST_PAYMENT_LEDGER_FAILED");

    return {
      payment_attempt: data.payment_attempt,
      test_payment_recorded: data.test_payment_recorded === true,
      test_order_id: providerOrder.receipt,
      live_subscription_activated: false,
      live_invoice_issued: false,
    };
  }

  async function processWebhookEvent(body: Record<string, any>) {
    if (!db) throw new Error("SUBSCRIPTION_DATABASE_REQUIRED");

    const eventType = body.event;
    if (typeof eventType === "string" && eventType.startsWith("subscription.")) {
      // Current checkout creates Orders, with each paid renewal linked to a
      // local order. A Razorpay subscription ID has no trusted owner mapping.
      // Retain these events for authorized reconciliation instead of granting
      // or revoking paid periods from an unmapped recurring contract.
      throw new SubscriptionWebhookError("RECURRING_SUBSCRIPTION_MAPPING_REQUIRED", 422);
    }

    if (["payment.captured", "payment.failed", "payment.authorized", "order.paid"].includes(eventType)) {
      const payload = body.payload;
      const orderId = eventType === "order.paid" ? payload.order?.entity?.id : payload.payment?.entity?.order_id;
      if (typeof orderId !== "string" || !ORDER_PATTERN.test(orderId)) {
        throw new SubscriptionWebhookError("INVALID_WEBHOOK_ORDER", 422);
      }
      const providerOrder = await provider(`orders/${orderId}`);
      const purpose = isTestMode ? "nexora_subscription_test" : "nexora_subscription";
      if (providerOrder.notes?.purpose !== purpose) return;
      if (providerOrder.id !== orderId || typeof providerOrder.receipt !== "string" ||
          !UUID_PATTERN.test(providerOrder.receipt) ||
          providerOrder.receipt !== providerOrder.notes?.subscription_order) {
        throw new SubscriptionWebhookError("SUBSCRIPTION_ORDER_RECEIPT_INVALID", 422);
  async function processVerifiedRecurringCharge(subscriptionId: string, paymentId: string) {
    if (!db) throw new Error("SUBSCRIPTION_DATABASE_REQUIRED");
    const [subscription, payment] = await Promise.all([
      provider(`subscriptions/${encodeURIComponent(subscriptionId)}`),
      provider(`payments/${encodeURIComponent(paymentId)}`),
    ]);
    if (
      subscription.id !== subscriptionId || typeof subscription.plan_id !== "string" ||
      !/^plan_[A-Za-z0-9]+$/.test(subscription.plan_id) || payment.id !== paymentId ||
      payment.subscription_id !== subscriptionId || payment.status !== "captured" ||
      !isCapturedPayment(payment.captured) || payment.currency !== "INR" ||
      !Number.isSafeInteger(payment.amount) || payment.amount <= 0 ||
      !hasNoRefundedAmount(payment)
    ) throw new Error("SUBSCRIPTION_CHARGE_NOT_VERIFIED");
    const { data: mapping, error: mappingError } = await db.rpc(
      "get_razorpay_subscription_mapping",
      { p_environment: isTestMode ? "test" : "live", p_provider_subscription_id: subscription.id },
    );
    if (mappingError) throw new Error("SUBSCRIPTION_MAPPING_LOOKUP_FAILED");
    if (!mapping || mapping.provider_plan_id !== subscription.plan_id ||
        mapping.environment !== (isTestMode ? "test" : "live")) {
      throw new Error("SUBSCRIPTION_MAPPING_NOT_FOUND_OR_MISMATCHED");
    }
    const invoiceId = payment.invoice_id || subscription.latest_invoice_id;
    if (typeof invoiceId !== "string" || !/^inv_[A-Za-z0-9]+$/.test(invoiceId)) {
      throw new Error("SUBSCRIPTION_INVOICE_REFERENCE_MISSING");
    }
    const invoice = await provider(`invoices/${encodeURIComponent(invoiceId)}`);
    if (
      invoice.id !== invoiceId || invoice.status !== "paid" ||
      invoice.subscription_id !== subscription.id || invoice.payment_id !== payment.id ||
      invoice.currency !== "INR" || !Number.isSafeInteger(invoice.amount) ||
      invoice.amount !== payment.amount ||
      (invoice.amount_paid !== undefined && invoice.amount_paid !== payment.amount)
    ) throw new Error("SUBSCRIPTION_INVOICE_NOT_VERIFIED");
    const startSeconds = Number(subscription.current_start);
    const endSeconds = Number(subscription.current_end);
    if (!Number.isSafeInteger(startSeconds) || startSeconds <= 0 ||
        !Number.isSafeInteger(endSeconds) || endSeconds <= startSeconds) {
      throw new Error("SUBSCRIPTION_BILLING_PERIOD_NOT_VERIFIED");
    }
    const periodStart = new Date(startSeconds * 1000).toISOString();
    const periodEnd = new Date(endSeconds * 1000).toISOString();
    if (isTestMode) {
      const { data, error } = await db.rpc("record_test_razorpay_subscription_charge", {
        p_provider_subscription_id: subscription.id,
        p_provider_plan_id: subscription.plan_id,
        p_provider_invoice_id: invoice.id,
        p_provider_payment_id: payment.id,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_amount_paise: payment.amount,
        p_currency: payment.currency,
      });
      if (error) throw new Error("TEST_SUBSCRIPTION_CHARGE_LEDGER_FAILED");
      return { ...data, live_subscription_activated: false };
    }
    const { data: charge, error: chargeError } = await db.rpc(
      "activate_razorpay_subscription_charge",
      {
        p_environment: "live",
        p_provider_subscription_id: subscription.id,
        p_provider_plan_id: subscription.plan_id,
        p_provider_invoice_id: invoice.id,
        p_provider_payment_id: payment.id,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_amount_paise: payment.amount,
        p_currency: payment.currency,
      },
    );
    if (chargeError) throw new Error("SUBSCRIPTION_CHARGE_ACTIVATION_FAILED");
    let invoiceWork: Record<string, unknown> = { issued: false, reason: "DUPLICATE_CHARGE" };
    let emailWork: Record<string, unknown> = { queued: true, duplicate: true };
    if (charge?.duplicate !== true && charge?.success === true) {
      invoiceWork = await issueSubscriptionInvoiceIfEligible(payment.id);
      const { data: jobClaim, error: jobClaimError } = await db.rpc(
        "claim_subscription_payment_success_email_job", { p_payment_id: payment.id },
      );
      if (jobClaimError) emailWork = { queued: true, pending: true };
      else if (jobClaim?.claimed === true) {
        emailWork = await processSubscriptionPaymentSuccessEmail(payment.id, invoiceWork);
      } else emailWork = { queued: true, pending: jobClaim?.status !== "sent", duplicate: true };
    }
    return { activation: charge, invoice: invoiceWork, email: emailWork };
  }

  async function processRazorpaySubscriptionEvent(
    body: Record<string, any>,
  ): Promise<unknown> {
    if (!db) throw new Error("SUBSCRIPTION_DATABASE_REQUIRED");
    const eventType = String(body.event || "");
    let result: unknown = { ignored: true };

    if (
      eventType === "payment.captured" || eventType === "payment.failed" ||
      eventType === "payment.authorized"
    ) {
      const paymentPayload = body.payload?.payment?.entity;
      if (
        !paymentPayload || typeof paymentPayload.id !== "string" ||
        !PAYMENT_PATTERN.test(paymentPayload.id) ||
        (typeof paymentPayload.order_id !== "string" &&
          typeof paymentPayload.subscription_id !== "string") ||
        (paymentPayload.order_id !== undefined &&
          !ORDER_PATTERN.test(String(paymentPayload.order_id))) ||
        (paymentPayload.subscription_id !== undefined &&
          !/^sub_[A-Za-z0-9]+$/.test(String(paymentPayload.subscription_id)))
      ) {
        throw new Error("INVALID_WEBHOOK_PAYLOAD");
      }

      // A signed webhook is a notification, not the financial source of truth.
      // Fetch both provider records and validate amount, currency, status,
      // order ownership/purpose and the immutable StudioFlow receipt first.
      const payment = await provider(
        `payments/${encodeURIComponent(paymentPayload.id)}`,
      );
      const expectedStatus = eventType === "payment.captured"
        ? "captured"
        : eventType === "payment.authorized"
        ? "authorized"
        : "failed";
      const verifiedStatus = payment.status;
      if (
        payment.id !== paymentPayload.id ||
        (paymentPayload.order_id !== undefined &&
          payment.order_id !== paymentPayload.order_id) ||
        (paymentPayload.subscription_id !== undefined &&
          payment.subscription_id !== paymentPayload.subscription_id) ||
        !["authorized", "failed", "captured"].includes(verifiedStatus) ||
        (verifiedStatus === "captured" &&
          !isCapturedPayment(payment.captured)) ||
        (expectedStatus === "captured" && verifiedStatus !== "captured") ||
        payment.currency !== "INR" ||
        !Number.isSafeInteger(payment.amount) || payment.amount <= 0 ||
        (verifiedStatus === "captured" && !hasNoRefundedAmount(payment))
      ) {
        throw new Error("PAYMENT_NOT_VERIFIED");
      }
      if (typeof payment.subscription_id === "string" &&
          /^sub_[A-Za-z0-9]+$/.test(payment.subscription_id)) {
        const subscription = await provider(
          `subscriptions/${encodeURIComponent(payment.subscription_id)}`,
        );
        if (subscription.id !== payment.subscription_id ||
            typeof subscription.plan_id !== "string" ||
            !/^plan_[A-Za-z0-9]+$/.test(subscription.plan_id)) {
          throw new Error("RAZORPAY_SUBSCRIPTION_NOT_VERIFIED");
        }
        const { data: mapping, error: mappingError } = await db.rpc(
          "get_razorpay_subscription_mapping",
          {
            p_environment: isTestMode ? "test" : "live",
            p_provider_subscription_id: subscription.id,
          },
        );
        if (mappingError) throw new Error("SUBSCRIPTION_MAPPING_LOOKUP_FAILED");
        if (!mapping || mapping.provider_plan_id !== subscription.plan_id ||
            mapping.environment !== (isTestMode ? "test" : "live")) {
          throw new Error("SUBSCRIPTION_MAPPING_NOT_FOUND_OR_MISMATCHED");
        }
        if (verifiedStatus === "captured") {
          result = await processVerifiedRecurringCharge(subscription.id, payment.id);
        } else {
          const failure = sanitizeRazorpayPaymentFailure(
            payment.error_code,
            payment.error_description,
          );
          const { data: attempt, error: attemptError } = await db.rpc(
            "record_razorpay_subscription_attempt",
            {
              p_environment: isTestMode ? "test" : "live",
              p_provider_subscription_id: subscription.id,
              p_provider_plan_id: subscription.plan_id,
              p_provider_payment_id: payment.id,
              p_status: verifiedStatus,
              p_amount_paise: payment.amount,
              p_currency: payment.currency,
              p_error_code: failure.errorCode,
            },
          );
          if (attemptError) throw new Error("SUBSCRIPTION_PAYMENT_ATTEMPT_LEDGER_FAILED");
          result = { payment_attempt: attempt, subscription_activated: false };
        }
      } else {
      const providerOrder = await provider(
        `orders/${encodeURIComponent(payment.order_id)}`,
      );
      const expectedPurpose = isTestMode
        ? "nexora_subscription_test"
        : "nexora_subscription";
      if (
        providerOrder.id !== payment.order_id ||
        providerOrder.notes?.purpose !== expectedPurpose ||
        typeof providerOrder.receipt !== "string" ||
        !UUID_PATTERN.test(providerOrder.receipt) ||
        providerOrder.notes?.subscription_order !== providerOrder.receipt ||
        providerOrder.currency !== "INR" ||
        providerOrder.amount !== payment.amount ||
        (isTestMode && !UUID_PATTERN.test(
          String(providerOrder.notes?.workspace_owner || ""),
        ))
      ) {
        throw new Error("SUBSCRIPTION_ORDER_OWNERSHIP_OR_AMOUNT_MISMATCH");
      }

      if (isTestMode) {
        result = await recordVerifiedTestPayment(
          payment.id,
          payment.order_id,
          providerOrder.notes.workspace_owner,
          verifiedStatus,
        );
      } else if (verifiedStatus === "captured") {
        // The commercial RPC serializes by owner/order and treats repeat
        // payment IDs as duplicates; invoice and email jobs key on payment ID.
        result = await activateVerifiedPayment(payment.id, payment.order_id);
      } else {
        const failure = sanitizeRazorpayPaymentFailure(
          payment.error_code,
          payment.error_description,
        );
        // Record this failed provider attempt without mutating the parent
        // pending order or existing workspace terms; another payment attempt
        // can still use the order and valid subscription access is preserved.
        const { data: attempt, error: attemptError } = await db.rpc(
          "record_subscription_payment_attempt",
          {
            p_order_id: providerOrder.receipt,
            p_provider_payment_id: payment.id,
            p_status: verifiedStatus,
            p_amount_paise: payment.amount,
            p_currency: payment.currency,
            p_error_code: failure.errorCode,
            p_error_description: failure.errorDescription,
          },
        );
        if (attemptError || !attempt) {
          throw new Error("PAYMENT_ATTEMPT_LEDGER_FAILED");
        }
        // Authorization is a durable attempt, not a paid subscription. The
        // existing RPC deduplicates on provider payment ID and keeps status
        // transitions monotonic until an authoritative capture is verified.
        result = {
          payment_attempt: attempt,
          subscription_activated: false,
        };
      }
      }
    } else if (eventType === "order.paid") {
      const orderPayload = body.payload?.order?.entity;
      if (
        !orderPayload || typeof orderPayload.id !== "string" ||
        !ORDER_PATTERN.test(orderPayload.id)
      ) {
        throw new Error("INVALID_ORDER_PAID_WEBHOOK");
      }
      const order = await provider(
        `orders/${encodeURIComponent(orderPayload.id)}`,
      );
      const expectedPurpose = isTestMode
        ? "nexora_subscription_test"
        : "nexora_subscription";
      const providerOwner = String(order.notes?.workspace_owner || "");
      if (
        order.id !== orderPayload.id || order.status !== "paid" ||
        order.currency !== "INR" || !Number.isSafeInteger(order.amount) ||
        order.amount <= 0 || order.amount_paid !== order.amount ||
        order.notes?.purpose !== expectedPurpose ||
        typeof order.receipt !== "string" ||
        !UUID_PATTERN.test(order.receipt) ||
        order.notes?.subscription_order !== order.receipt ||
        !UUID_PATTERN.test(providerOwner)
      ) {
        throw new Error("PAID_ORDER_NOT_VERIFIED");
      }
      const paymentList = await provider(
        `orders/${encodeURIComponent(order.id)}/payments`,
      );
      const captured = Array.isArray(paymentList.items)
        ? paymentList.items.filter((item: Record<string, any>) =>
          item.status === "captured" && isCapturedPayment(item.captured) &&
          item.order_id === order.id && item.amount === order.amount &&
          item.currency === "INR" && PAYMENT_PATTERN.test(String(item.id || ""))
        )
        : [];
      // Subscription checkout is created with partial_payment=false. Multiple
      // or split/partial captures are ambiguous and must not activate access.
      if (captured.length !== 1) {
        throw new Error("PAID_ORDER_CAPTURE_NOT_UNIQUE");
      }

      const capturedPayment = await provider(
        `payments/${encodeURIComponent(captured[0].id)}`,
      );
      if (
        capturedPayment.id !== captured[0].id ||
        capturedPayment.order_id !== order.id ||
        capturedPayment.status !== "captured" ||
        !isCapturedPayment(capturedPayment.captured) ||
        capturedPayment.currency !== "INR" ||
        capturedPayment.amount !== order.amount ||
        !Number.isSafeInteger(capturedPayment.amount_refunded) ||
        capturedPayment.amount_refunded < 0 ||
        capturedPayment.amount_refunded > capturedPayment.amount
      ) {
        throw new Error("PAID_ORDER_CAPTURE_NOT_VERIFIED");
      }

      // payment.captured may already have committed the commercial transaction.
      // Reconcile against its durable payment/term/order context first; only a
      // genuinely unprocessed capture reaches the activation RPC below.
      const { data: existingCapture, error: captureLookupError } = await db.rpc(
        "get_subscription_payment_success_email_context",
        { p_provider_payment_id: capturedPayment.id },
      );
      if (captureLookupError) {
        throw new Error("ORDER_PAYMENT_HISTORY_LOOKUP_FAILED");
      }
      if (existingCapture) {
        const startsAt = Date.parse(String(existingCapture.starts_at || ""));
        const endsAt = Date.parse(String(existingCapture.ends_at || ""));
        if (
          existingCapture.provider_payment_id !== capturedPayment.id ||
          existingCapture.provider_order_id !== order.id ||
          String(existingCapture.owner_id || "").toLowerCase() !== providerOwner.toLowerCase() ||
          existingCapture.currency !== "INR" ||
          Number(existingCapture.amount_paise) !== order.amount ||
          !UUID_PATTERN.test(String(existingCapture.workspace_term_id || "")) ||
          !PLANS.includes(String(existingCapture.plan_key)) ||
          !PERIODS.includes(String(existingCapture.billing_period)) ||
          !Number.isFinite(startsAt) || !Number.isFinite(endsAt) ||
          endsAt <= startsAt
        ) {
          throw new Error("ORDER_PAYMENT_HISTORY_MISMATCH");
        }
        result = {
          reconciled: true,
          duplicate: true,
          activation: {
            success: true,
            duplicate: true,
            term_id: existingCapture.workspace_term_id,
            plan: existingCapture.plan_key,
            starts_at: existingCapture.starts_at,
            ends_at: existingCapture.ends_at,
          },
          payment_id: capturedPayment.id,
          refunded_amount_paise: capturedPayment.amount_refunded,
        };
      } else if (isTestMode) {
        result = await recordVerifiedTestPayment(
          capturedPayment.id,
          order.id,
          providerOwner,
          "captured",
        );
      } else {
        const activation = await activateVerifiedPayment(
          capturedPayment.id,
          order.id,
        );
        if (
          activation?.activation?.duplicate === true
        ) {
          // A captured order without its expected immutable capture context is
          // inconsistent; preserve it for reconciliation rather than claiming
          // a fresh activation or silently acknowledging incomplete history.
          throw new Error("ORDER_PAYMENT_HISTORY_UNRESOLVED");
        }
        result = activation;
      }
    } else if (eventType.startsWith("subscription.")) {
      result = await processSubscriptionLifecycleWebhook({
        body,
        environment: isTestMode ? "test" : "live",
        provider,
        rpc: async (name: string, args: Record<string, unknown>) => {
          const { data, error } = await db!.rpc(name, args);
          return { data, error };
        },
        processCharge: processVerifiedRecurringCharge,
      });
    } else if (eventType.startsWith("refund.")) {
      const payloadRefund = body.payload?.refund?.entity;
      if (
        !payloadRefund || typeof payloadRefund.id !== "string" ||
        !/^rfnd_[A-Za-z0-9]+$/.test(payloadRefund.id)
      ) {
        throw new Error("INVALID_REFUND_WEBHOOK");
      }
      const refund = await provider(
        `refunds/${encodeURIComponent(payloadRefund.id)}`,
      );
      const expectedRefundProviderStatus = eventType === "refund.processed"
        ? ["processed"]
        : eventType === "refund.failed"
        ? ["failed"]
        : ["pending", "created"];
      if (
        refund.id !== payloadRefund.id ||
        !expectedRefundProviderStatus.includes(String(refund.status)) ||
        typeof refund.payment_id !== "string" ||
        !PAYMENT_PATTERN.test(refund.payment_id) ||
        refund.currency !== "INR" ||
        !Number.isSafeInteger(refund.amount) ||
        refund.amount <= 0
      ) {
        throw new Error("REFUND_PROVIDER_VERIFICATION_FAILED");
      }
      const payment = await provider(
        `payments/${encodeURIComponent(refund.payment_id)}`,
      );
      const orderId = payment.order_id;
      const recurringSubscriptionId = payment.subscription_id;
      if (
        payment.status !== "captured" || !isCapturedPayment(payment.captured) ||
        payment.currency !== "INR" ||
        !Number.isSafeInteger(payment.amount) ||
        refund.amount > payment.amount ||
        (eventType === "refund.processed" &&
          Number(payment.amount_refunded ?? 0) < refund.amount) ||
        (!ORDER_PATTERN.test(String(orderId || "")) &&
          (typeof recurringSubscriptionId !== "string" ||
            !/^sub_[A-Za-z0-9]+$/.test(recurringSubscriptionId)))
      ) {
        throw new Error("REFUND_CAPTURE_NOT_VERIFIED");
      }
      const refundStatus = eventType === "refund.processed"
        ? "processed"
        : eventType === "refund.failed"
        ? "failed"
        : "created";
      let refundRecord: Record<string, unknown> | null = null;
      let mappedSubscriptionRefund = false;
      if (typeof recurringSubscriptionId === "string" &&
          /^sub_[A-Za-z0-9]+$/.test(recurringSubscriptionId)) {
        const subscription = await provider(
          `subscriptions/${encodeURIComponent(recurringSubscriptionId)}`,
        );
        if (
          subscription.id !== recurringSubscriptionId ||
          typeof subscription.plan_id !== "string" ||
          !/^plan_[A-Za-z0-9]+$/.test(subscription.plan_id)
        ) throw new Error("REFUND_SUBSCRIPTION_NOT_VERIFIED");
        const { data: mapping, error: mappingError } = await db.rpc(
          "get_razorpay_subscription_mapping",
          {
            p_environment: isTestMode ? "test" : "live",
            p_provider_subscription_id: recurringSubscriptionId,
          },
        );
        if (mappingError) throw new Error("REFUND_SUBSCRIPTION_MAPPING_LOOKUP_FAILED");
        if (
          !mapping || mapping.provider_plan_id !== subscription.plan_id ||
          mapping.environment !== (isTestMode ? "test" : "live")
        ) throw new Error("REFUND_SUBSCRIPTION_MAPPING_NOT_FOUND");
        const { data, error } = await db.rpc(
          "record_razorpay_subscription_refund",
          {
            p_environment: isTestMode ? "test" : "live",
            p_provider_subscription_id: recurringSubscriptionId,
            p_provider_refund_id: refund.id,
            p_provider_payment_id: refund.payment_id,
            p_amount_paise: Number(refund.amount),
            p_status: refundStatus,
            p_reason: typeof refund.notes?.reason === "string" ? refund.notes.reason : null,
          },
        );
        if (error) throw new Error("RECURRING_SUBSCRIPTION_REFUND_LEDGER_FAILED");
        refundRecord = data;
        mappedSubscriptionRefund = true;
      } else if (ORDER_PATTERN.test(String(orderId || ""))) {
        const providerOrder = await provider(`orders/${encodeURIComponent(orderId)}`);
        const expectedPurpose = isTestMode
          ? "nexora_subscription_test"
          : "nexora_subscription";
        if (
          providerOrder.id !== orderId ||
          providerOrder.notes?.purpose !== expectedPurpose ||
          typeof providerOrder.receipt !== "string" ||
          !UUID_PATTERN.test(providerOrder.receipt) ||
          providerOrder.notes?.subscription_order !== providerOrder.receipt ||
          providerOrder.currency !== "INR" || providerOrder.amount !== payment.amount ||
          (isTestMode && !UUID_PATTERN.test(String(providerOrder.notes?.workspace_owner || "")))
        ) {
          result = { ignored: true, reason: "not_mapped_subscription_order" };
        } else if (isTestMode) {
          result = {
            test_refund_verified: true,
            live_refund_recorded: false,
            reason: "test_refunds_are_isolated_from_live_refund_ledger",
          };
        } else {
          const { data, error } = await db.rpc("record_subscription_refund", {
            p_provider_refund_id: refund.id,
            p_provider_payment_id: refund.payment_id,
            p_amount_paise: Number(refund.amount),
            p_status: refundStatus,
            p_reason: typeof refund.notes?.reason === "string" ? refund.notes.reason : null,
          });
          if (error) throw new Error("SUBSCRIPTION_REFUND_LEDGER_FAILED");
          refundRecord = data;
        }
      } else {
        result = { ignored: true, reason: "not_mapped_subscription_refund" };
      }
      if (refundRecord) {
        let creditNote: unknown = null;
        if (!isTestMode && refundStatus === "processed" &&
            typeof refundRecord.id === "string") {
          creditNote = await issueSubscriptionCreditNoteIfEligible({
            id: refundRecord.id,
            provider_refund_id: refund.id,
            amount_paise: Number(refund.amount),
            status: refundStatus,
            reason: typeof refund.notes?.reason === "string" ? refund.notes.reason : null,
          }, refund.payment_id);
        }
        result = {
          refund: refundRecord,
          status: refundStatus,
          credit_note: creditNote,
          recurring_subscription: mappedSubscriptionRefund,
          live_refund_recorded: !isTestMode,
        };
      }
    }
    return result;
  }

  try {
    const webhookSignature = request.headers.get("x-razorpay-signature");
    const authorizationHeader = request.headers.get("Authorization") || "";
    const emailWorkerHeaderPresent = request.headers.has(
      "x-email-worker-token",
    );
    const subscriptionWebhookWorkerHeaderPresent = request.headers.has(
      "x-subscription-webhook-worker-token",
    );

    // This multipurpose endpoint permits only signed Razorpay webhooks, a
    // bearer-authenticated owner, or separately-tokened workers to parse bodies.
    if (
      webhookSignature === null && !authorizationHeader &&
      !emailWorkerHeaderPresent && !subscriptionWebhookWorkerHeaderPresent
    ) {
      return respond({ error: "MISSING_WEBHOOK_SIGNATURE" }, 401);
    }
    if (webhookSignature !== null && !webhookSecret) {
      return respond({ error: "WEBHOOK_NOT_CONFIGURED" }, 503);
    }

    let raw: Uint8Array;
    try {
      raw = await readBoundedRequestBody(request);
    } catch (error) {
      if (error instanceof SubscriptionWebhookInputError) {
        return respond({ error: error.code }, error.status);
      }
      return respond({ error: "REQUEST_BODY_READ_FAILED" }, 400);
    }

    // Razorpay ingress is handled directly from the raw bytes. The helper
    // verifies HMAC before decoding or parsing and invokes only the durable RPC.
    if (webhookSignature !== null) {
      if (!databaseSafe || !db) {
        return respond({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
      }
      if (!configured) return respond({ error: "GATEWAY_NOT_CONFIGURED" }, 503);

      let paymentId = payload.payment?.entity?.id;
      if (eventType === "order.paid" && !paymentId) {
        if (providerOrder.status !== "paid") throw new Error("PROVIDER_ORDER_NOT_PAID");
        const payments = await provider(`orders/${orderId}/payments`);
        const captures = Array.isArray(payments.items) ? payments.items.filter((payment) =>
          payment.order_id === orderId && payment.status === "captured" &&
          payment.currency === "INR" && payment.amount === providerOrder.amount
        ) : [];
        if (captures.length !== 1) throw new Error("ORDER_CAPTURE_NOT_UNAMBIGUOUS");
        paymentId = captures[0].id;
      diagnosticStage = "webhook_durable_enqueue";
      const enqueueRpc = isTestMode
        ? "enqueue_subscription_test_webhook"
        : "enqueue_subscription_webhook";
      const ingress = await acceptSubscriptionWebhookIngress({
        raw,
        signature: webhookSignature,
        secret: webhookSecret,
        headerEventId: request.headers.get("x-razorpay-event-id"),
        enqueue: async (args, signal) => {
          // PostgREST honors abortSignal, bounding the synchronous persistence
          // wait. Timeout is retryable: never acknowledge an unconfirmed receipt.
          const query = db.rpc(enqueueRpc, args) as unknown as {
            abortSignal: (
              abortSignal: AbortSignal,
            ) => PromiseLike<{ data: unknown; error: unknown }>;
          };
          return await query.abortSignal(signal);
        },
        enqueueTimeoutMs: 1600,
      });
      if (ingress.status === 200) {
        safeLogger.info("Razorpay webhook durably acknowledged", {
          request_id: requestId,
          event_type: ingress.eventType,
          gateway_mode: isTestMode ? "test" : "live",
          stage: diagnosticStage,
          response_status: ingress.status,
          duplicate: ingress.duplicate,
          acknowledgement_latency_ms: Math.round(
            performance.now() - requestStartedAt,
          ),
        });
        // Exact public response contract; duplicate status is observable only
        // in sanitized server logs and never changes Razorpay's acknowledgement.
        return respond(ingress.body, ingress.status);
      }
      safeLogger.warn("Razorpay webhook was not durably acknowledged", {
        request_id: requestId,
        stage: diagnosticStage,
        response_status: ingress.status,
        error_code: ingress.body.error,
        gateway_mode: isTestMode ? "test" : "live",
        acknowledgement_latency_ms: Math.round(
          performance.now() - requestStartedAt,
        ),
      });
      return respond(ingress.body, ingress.status);
    }

    let body;
    try {
      body = parseJsonObject(raw);
    } catch (error) {
      if (error instanceof SubscriptionWebhookInputError) {
        return respond({ error: error.code }, error.status);
      }
      return respond({ error: "INVALID_JSON" }, 400);
    }

    if (body.action === "verify_subscription_webhook_worker_token") {
      const expectedToken = env("SUBSCRIPTION_WEBHOOK_WORKER_TOKEN");
      const suppliedToken =
        request.headers.get("x-subscription-webhook-worker-token") || "";
      if (!expectedToken) {
        return respond({ error: "WEBHOOK_WORKER_NOT_CONFIGURED" }, 503);
      }
      if (!secretMatches(expectedToken, suppliedToken)) {
        return respond({ error: "UNAUTHORIZED" }, 401);
      }
      // Phase 07 may call this no-side-effect probe using the Vault copy to
      // verify Edge/Vault token parity before allowing the active Cron job to
      // process any pending Live or Test receipt.
      return respond({ authorized: true });
    }

    if (body.action === "process_subscription_webhook_events") {
      const expectedToken = env("SUBSCRIPTION_WEBHOOK_WORKER_TOKEN");
      const suppliedToken =
        request.headers.get("x-subscription-webhook-worker-token") || "";
      if (!secretMatches(expectedToken, suppliedToken)) {
        return respond({
          error: expectedToken
            ? "UNAUTHORIZED"
            : "WEBHOOK_WORKER_NOT_CONFIGURED",
        }, expectedToken ? 401 : 503);
      }
      if (typeof paymentId !== "string" || !PAYMENT_PATTERN.test(paymentId)) {
        throw new SubscriptionWebhookError("INVALID_WEBHOOK_PAYMENT", 422);
      }
      const payment = await provider(`payments/${paymentId}`);
      if (payment.id !== paymentId || payment.order_id !== orderId ||
          payment.currency !== "INR" || providerOrder.currency !== "INR" ||
          !Number.isSafeInteger(payment.amount) || payment.amount <= 0 ||
          payment.amount !== providerOrder.amount) {
        throw new SubscriptionWebhookError("PAYMENT_ORDER_MISMATCH", 422);
      }

      // Resolve late authorized/failed deliveries against current provider
      // state. A stale snapshot cannot move a captured payment backwards.
      const status = payment.status;
      if (["order.paid", "payment.captured"].includes(eventType) && status !== "captured") {
        throw new Error("CAPTURE_NOT_YET_VERIFIED");
      }
      if (status !== "authorized" && status !== "failed" && status !== "captured") {
        throw new Error("PAYMENT_STATUS_NOT_VERIFIED");
      }
      if (isTestMode) {
        const ownerId = providerOrder.notes?.workspace_owner;
        if (typeof ownerId !== "string" || !UUID_PATTERN.test(ownerId)) {
          throw new SubscriptionWebhookError("TEST_SUBSCRIPTION_OWNER_INVALID", 422);
        }
        await recordVerifiedTestPayment(paymentId, orderId, ownerId, status, payment, providerOrder);
      } else if (status === "captured") {
        const result = await activateVerifiedPayment(paymentId, orderId, payment, providerOrder, true);
        if (result.activation?.success !== true) throw new Error("SUBSCRIPTION_ACTIVATION_FAILED");
        if (supplierTaxReady && result.invoice.issued !== true) {
          throw new Error(String(result.invoice.reason || "INVOICE_ISSUANCE_FAILED"));
        }
      } else {
        const { error } = await db.rpc("record_subscription_payment_attempt", {
          p_order_id: providerOrder.receipt,
          p_provider_payment_id: paymentId,
          p_status: status,
          p_amount_paise: payment.amount,
          p_currency: "INR",
          p_error_code: typeof payment.error_code === "string" ? payment.error_code : null,
          p_error_description: null,
        });
        if (error) throw new Error("PAYMENT_ATTEMPT_LEDGER_FAILED");
      const mode = isTestMode ? "test" : "live";
      let claimResponse: { data: any; error: unknown };
      try {
        claimResponse = await awaitSubscriptionWebhookRpc(
          db.rpc("claim_subscription_webhook_dispatch", { p_mode: mode }),
          10_000,
        );
      } catch {
        return respond({ error: "WEBHOOK_QUEUE_UNAVAILABLE" }, 503);
      }
      const queued = claimResponse.data;
      if (claimResponse.error) {
        return respond({ error: "WEBHOOK_QUEUE_UNAVAILABLE" }, 503);
      }
      if (queued === null) return respond({ processed: 0, failed: 0 });
      if (!queued || typeof queued !== "object" || Array.isArray(queued)) {
        return respond({ error: "INVALID_WEBHOOK_CLAIM" }, 503);
      }

      const eventId = typeof queued.provider_event_id === "string"
        ? queued.provider_event_id
        : "";
      const dispatchId = typeof queued.id === "string" ? queued.id : "";
      const dispatchToken = typeof queued.dispatch_token === "string"
        ? queued.dispatch_token
        : "";
      // The claim token is opaque authority returned by the database. Validate
      // its shape here and require the same token on the atomic finalize RPC.
      if (
        !eventId || !UUID_PATTERN.test(dispatchId) ||
        !UUID_PATTERN.test(dispatchToken)
      ) {
        safeLogger.error("Webhook dispatcher returned an invalid claim", {
          request_id: requestId,
          stage: "webhook_claim_validation",
        });
        return respond({ error: "INVALID_WEBHOOK_CLAIM" }, 503);
      }
      return;
    }

    if (!["refund.created", "refund.processed", "refund.failed"].includes(eventType)) return;
    const refundId = body.payload.refund?.entity?.id;
    if (typeof refundId !== "string" || !/^rfnd_[A-Za-z0-9]+$/.test(refundId)) {
      throw new SubscriptionWebhookError("INVALID_REFUND_WEBHOOK", 422);
    }
    const refund = await provider(`refunds/${refundId}`);
    if (refund.id !== refundId || typeof refund.payment_id !== "string" ||
        !PAYMENT_PATTERN.test(refund.payment_id) ||
        !Number.isSafeInteger(refund.amount) || refund.amount <= 0) {
      throw new SubscriptionWebhookError("REFUND_PROVIDER_VERIFICATION_FAILED", 422);
    }
    const payment = await provider(`payments/${refund.payment_id}`);
    if (payment.id !== refund.payment_id || payment.captured !== true ||
        typeof payment.order_id !== "string" || !ORDER_PATTERN.test(payment.order_id) ||
        payment.currency !== "INR" || !Number.isSafeInteger(payment.amount) ||
        payment.amount < refund.amount) {
      throw new Error("REFUND_CAPTURE_NOT_VERIFIED");
    }
    const providerOrder = await provider(`orders/${payment.order_id}`);
    const purpose = isTestMode ? "nexora_subscription_test" : "nexora_subscription";
    if (providerOrder.notes?.purpose !== purpose) return;
    if (providerOrder.id !== payment.order_id || providerOrder.currency !== "INR" ||
        providerOrder.amount !== payment.amount ||
        providerOrder.receipt !== providerOrder.notes?.subscription_order ||
        typeof providerOrder.receipt !== "string" || !UUID_PATTERN.test(providerOrder.receipt)) {
      throw new SubscriptionWebhookError("SUBSCRIPTION_ORDER_RECEIPT_INVALID", 422);
    }
    // Razorpay reports a newly created refund as pending. The authoritative
    // current status prevents a late created/failed event undoing a refund.
    const refundStatus = refund.status === "pending" ? "created" : refund.status;
    if (!["created", "processed", "failed"].includes(refundStatus) ||
        (eventType === "refund.processed" && refundStatus !== "processed")) {
      throw new Error("REFUND_STATUS_NOT_VERIFIED");
    }
    if (isTestMode) {
      const ownerId = providerOrder.notes?.workspace_owner;
      if (typeof ownerId !== "string" || !UUID_PATTERN.test(ownerId)) {
        throw new SubscriptionWebhookError("TEST_SUBSCRIPTION_OWNER_INVALID", 422);
      }
      const { data: captured, error } = await db.rpc("has_subscription_test_refund_capture", {
        p_order_id: providerOrder.receipt,
        p_provider_order_id: payment.order_id,
        p_provider_payment_id: refund.payment_id,
        p_owner_id: ownerId,
        p_captured_amount: payment.amount,
      });
      if (error || captured !== true) throw new Error("TEST_REFUND_CAPTURE_NOT_VERIFIED");
      // Its verified evidence and completion stay in the test webhook ledger.
      return;
    }
    const { data: refundRecord, error } = await db.rpc("record_subscription_refund", {
      p_provider_refund_id: refundId,
      p_provider_payment_id: refund.payment_id,
      p_amount_paise: refund.amount,
      p_status: refundStatus,
      p_reason: typeof refund.notes?.reason === "string" ? refund.notes.reason : null,
    });
    if (error || !refundRecord?.id) throw new Error("SUBSCRIPTION_REFUND_LEDGER_FAILED");
    if (refundRecord.status === "processed") {
      const creditNote = await issueSubscriptionCreditNoteIfEligible({
        id: refundRecord.id,
        provider_refund_id: refundId,
        amount_paise: refund.amount,
        status: refundRecord.status,
        reason: refundRecord.reason,
      }, refund.payment_id);
      if (creditNote.reason === "CREDIT_NOTE_ISSUANCE_FAILED" ||
          (supplierTaxReady && creditNote.reason === "ORIGINAL_TAX_INVOICE_NOT_AVAILABLE")) {
        throw new Error("CREDIT_NOTE_ISSUANCE_PENDING");
      }
    }
  }

  async function runWebhookWorker() {
    const expected = env("SUBSCRIPTION_WEBHOOK_WORKER_TOKEN");
    const supplied = request.headers.get("x-subscription-worker-token") || "";
    if (!await workerTokenMatches(expected, supplied)) return respond({ error: "UNAUTHORIZED" }, 401);
    if (!db || !configured) return respond({ error: "WORKER_NOT_CONFIGURED" }, 503);
    const counts = { processed: 0, retry: 0, dead_letter: 0 };
    const startedAt = performance.now();
    for (let i = 0; i < 6 && performance.now() - startedAt < 15_000; i++) {
      const { data: job, error } = await db.rpc("claim_subscription_webhook_queue", { p_test: isTestMode });
      if (error) throw new Error("WEBHOOK_CLAIM_FAILED");
      if (!job) break;

      let outcome: keyof typeof counts = "processed";
      let code: string | null = null;
      try {
        await processWebhookEvent(JSON.parse(job.raw_payload));
      } catch (failure) {
        if (failure instanceof SubscriptionWebhookError) {
          outcome = "dead_letter";
          code = failure.code;
        } else {
          outcome = job.attempts >= 10 ? "dead_letter" : "retry";
          const message = failure instanceof RazorpayProviderError
            ? failure.diagnostics.providerStatus === 429 ? "RAZORPAY_RATE_LIMIT" : failure.diagnostics.providerCode
            : failure instanceof Error ? failure.message : "";
          code = /^[A-Z0-9_]{1,80}$/.test(message) ? message : "PROCESSING_FAILED";
        }
      }
      const { data: finished, error: finishError } = await db.rpc("finish_subscription_webhook_queue", {
        p_test: isTestMode, p_id: job.id, p_token: job.token, p_outcome: outcome, p_error: code,
      });
      if (finishError || finished !== true) throw new Error("WEBHOOK_FINISH_FAILED");
      counts[outcome]++;
      if (code) safeLogger.warn("Subscription webhook processing failed", {
        mode, outcome, code, attempts: job.attempts,
      });
      // Rate limits apply to the account, so wait until the next scheduled run.
      if (code === "RAZORPAY_RATE_LIMIT") break;
    }
    const { data: health, error: healthError } = await db.rpc(
      "subscription_webhook_queue_health", { p_test: isTestMode },
    );
    if (healthError) safeLogger.warn("Subscription webhook health unavailable", { mode });
    const alertEmail = env("SUBSCRIPTION_WEBHOOK_ALERT_EMAIL");
    if (alertEmail && !healthError &&
        (health?.dead_letter > 0 || health?.expired_leases > 0 || health?.oldest_pending_seconds >= 900)) {
      const { error: alertError } = await db.rpc("queue_subscription_webhook_alert", {
        p_test: isTestMode, p_recipient: alertEmail,
      });
      if (alertError) safeLogger.error("Subscription webhook alert enqueue failed", { mode });
    }
    safeLogger.info("Subscription webhook worker finished", { mode, ...counts, health });
    return respond({ status: "ok", ...counts });
  }

  const pathname = new URL(request.url).pathname;
  const webhookRequest = /\/webhook\/?$/.test(pathname) ||
    request.headers.has("x-razorpay-signature") || request.headers.has("x-razorpay-event-id");
  const startedAt = performance.now();
  let webhookStatus = 500;
  const webhookResponse = (data: unknown, status: number) => {
    webhookStatus = status;
    return respond(data, status);
  };

  try {
    if (pathname.endsWith("/webhook-worker")) {
      diagnosticStage = "webhook_worker";
      return await runWebhookWorker();
    }
    if (webhookRequest) {
      diagnosticStage = "webhook_ingress";
      const event = await verifyRazorpaySubscriptionEvent(
        request, webhookSecret, env("SUBSCRIPTION_RAZORPAY_WEBHOOK_PREVIOUS_SECRET"),
      );
      if (!db) return webhookResponse({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
      const { data: acceptance, error } = await db.rpc("enqueue_subscription_webhook", {
        p_test: isTestMode,
        p_event_id: event.eventId,
        p_event_type: event.eventType,
        p_sha256: event.hash,
        p_raw_payload: event.text,
        p_payment_reference: event.paymentId,
      }).abortSignal(AbortSignal.timeout(1700));
      if (acceptance === "conflict") {
        return webhookResponse({ error: "WEBHOOK_EVENT_PAYLOAD_CONFLICT" }, 409);
      }
      if (error || !["accepted", "duplicate"].includes(acceptance)) {
        return webhookResponse({ error: "WEBHOOK_LEDGER_UNAVAILABLE" }, 503);
      }
      return webhookResponse({ status: "ok" }, 200);
    }

    const { body } = parseSubscriptionRequest(await readSubscriptionRequest(request));
    if (typeof body.event === "string" && body.payload && !body.action) {
      return respond({ error: "MISSING_WEBHOOK_SIGNATURE" }, 401);
      let dispatchResult: "completed" | "retry" | "review" = "completed";
      let dispatchError: string | null = null;
      let processingResult: Record<string, unknown> | null = null;
      try {
        if (
          typeof queued.event_type !== "string" ||
          typeof queued.payload_sha256 !== "string" ||
          typeof queued.raw_payload !== "string"
        ) {
          throw new Error("INVALID_QUEUED_WEBHOOK");
        }
        const storedBytes = new TextEncoder().encode(queued.raw_payload);
        const storedHash = await sha256Hex(storedBytes);
        if (storedHash !== queued.payload_sha256) {
          throw new Error("QUEUED_WEBHOOK_HASH_MISMATCH");
        }
        const storedBody = parseJsonObject(storedBytes);
        const storedMetadata = await validateRazorpayWebhookMetadata(
          storedBody,
          eventId,
          storedBytes,
        );
        if (
          storedMetadata.eventType !== queued.event_type ||
          storedMetadata.payloadSha256 !== queued.payload_sha256
        ) {
          throw new Error("QUEUED_WEBHOOK_METADATA_MISMATCH");
        }

        // This is the single business-event processor for all payment, order,
        // subscription lifecycle, and refund deliveries. Receipt is already
        // durable; financial side effects happen only in this worker path.
        const eventResult = await processRazorpaySubscriptionEvent(storedBody);
        const asRecord = (value: unknown): Record<string, unknown> =>
          value && typeof value === "object" && !Array.isArray(value)
            ? value as Record<string, unknown>
            : {};
        const outcome = asRecord(eventResult);
        const activation = asRecord(outcome.activation);
        const invoice = asRecord(outcome.invoice);
        const email = asRecord(outcome.email);
        const attempt = asRecord(outcome.payment_attempt);
        processingResult = {
          event_type: storedMetadata.eventType,
          duplicate: outcome.duplicate === true || activation.duplicate === true,
          entitlement_created: activation.success === true && activation.duplicate !== true,
          invoice_issued: invoice.issued === true,
          email_sent: email.sent === true,
          credit_note_recorded: Boolean(outcome.credit_note),
          ...(typeof outcome.status === "string" ? { status: outcome.status } : {}),
          ...(typeof outcome.subscription_status === "string"
            ? { subscription_status: outcome.subscription_status }
            : {}),
          ...(typeof attempt.status === "string" ? { payment_attempt_status: attempt.status } : {}),
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        dispatchError = /^[A-Z0-9_:-]{1,120}$/.test(message)
          ? message
          : "WEBHOOK_PROCESSING_FAILED";
        const requiresReview = new Set([
          "INVALID_QUEUED_WEBHOOK",
          "QUEUED_WEBHOOK_HASH_MISMATCH",
          "QUEUED_WEBHOOK_METADATA_MISMATCH",
          "INVALID_WEBHOOK_PAYLOAD",
          "INVALID_JSON",
          "SUBSCRIPTION_ORDER_OWNERSHIP_OR_AMOUNT_MISMATCH",
          "SUBSCRIPTION_ORDER_RECEIPT_INVALID",
          "SUBSCRIPTION_ORDER_MISMATCH",
          "PAYMENT_REFERENCE_CONFLICT",
          "PAYMENT_ALREADY_USED",
          "PAID_ORDER_NOT_VERIFIED",
          "PAID_ORDER_CAPTURE_NOT_UNIQUE",
          "PAID_ORDER_CAPTURE_NOT_VERIFIED",
          "ORDER_PAYMENT_HISTORY_MISMATCH",
          "ORDER_PAYMENT_HISTORY_UNRESOLVED",
        ]);
        dispatchResult = requiresReview.has(dispatchError) ? "review" : "retry";
        safeLogger.error("Subscription webhook processing deferred", {
          request_id: requestId,
          stage: "webhook_event_processing",
          error_code: dispatchError,
        });
      }

      let finishResponse: { data: any; error: unknown };
      try {
        finishResponse = await awaitSubscriptionWebhookRpc(
          db.rpc("finish_subscription_webhook_dispatch", {
            p_mode: mode,
            p_id: dispatchId,
            p_dispatch_token: dispatchToken,
            p_result: dispatchResult,
            p_error: dispatchError,
            p_processing_result: processingResult,
          }),
          10_000,
        );
      } catch {
        return respond({ error: "WEBHOOK_FINALIZATION_UNAVAILABLE" }, 503);
      }
      if (finishResponse.error || finishResponse.data !== true) {
        return respond({ error: "WEBHOOK_CLAIM_NOT_FINALIZED" }, 503);
      }
      return respond({
        processed: dispatchResult === "completed" ? 1 : 0,
        failed: dispatchResult === "completed" ? 0 : 1,
        dispatch_status: dispatchResult,
      });
    }

    if (body.action === "retry_subscription_payment_success_email") {
      const expectedToken = env("EMAIL_RETRY_WORKER_TOKEN");
      const suppliedToken = request.headers.get("x-email-worker-token") || "";
      let difference = expectedToken.length ^ suppliedToken.length;
      for (
        let i = 0;
        i < Math.min(expectedToken.length, suppliedToken.length);
        i++
      ) {
        difference |= expectedToken.charCodeAt(i) ^ suppliedToken.charCodeAt(i);
      }
      if (!expectedToken || difference !== 0) {
        return respond({ error: "UNAUTHORIZED" }, 401);
      }
      if (isTestMode) {
        return respond({ error: "TEST_MODE_OPERATION_NOT_SUPPORTED" }, 403);
      }
      if (!databaseSafe || !db) {
        return respond({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
      }
      if (
        typeof body.payment_id !== "string" ||
        !PAYMENT_PATTERN.test(body.payment_id)
      ) {
        return respond({ error: "INVALID_PAYMENT_REFERENCE" }, 400);
      }
      const result = await processSubscriptionPaymentSuccessEmail(
        body.payment_id,
      );
      return respond(
        { success: result.sent === true, ...result },
        result.pending ? 202 : 200,
      );
    }

    // ======================================
    // AUTHENTICATED OWNER REQUEST
    // ======================================

    const authorization = request.headers.get(
      "Authorization",
    ) || "";

    if (!authorization.startsWith("Bearer ")) {
      return respond({
        error: "SIGN_IN_REQUIRED",
      }, 401);
    }

    const token = authorization.slice(7).trim();

    const {
      data: authData,
      error: authError,
    } = await authDb.auth.getUser(token);

    const user = authData?.user;

    if (authError || !user) {
      return respond({
        error: "INVALID_SESSION",
      }, 401);
    }

    // Existing owner authorization relies on auth.uid(); it must execute
    // with the verified user's JWT, not the service-role Auth client.
    const ownerPublishableKey = getPublishableKey();
    if (!ownerPublishableKey) {
      return respond({
        error: "OWNER_AUTHORIZATION_NOT_CONFIGURED",
      }, 503);
    }

    const ownerDb = createClient(
      authProjectUrl,
      ownerPublishableKey,
      {
        global: {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );

    // Enforce MFA for users with verified authentication factors before
    // starting any checkout authorization or rate-limit work.
    if (
      user.factors?.some(
        (factor) => factor.status === "verified",
      )
    ) {
      try {
        const encoded = token
          .split(".")[1]
          .replace(/-/g, "+")
          .replace(/_/g, "/");
        const payload = JSON.parse(atob(encoded));

        if (payload.aal !== "aal2") {
          return respond({ error: "MFA_REQUIRED" }, 403);
        }
      } catch {
        return respond({ error: "MFA_REQUIRED" }, 403);
      }
    }

    const privilegedWebhookAdminAction = [
      "provision_razorpay_subscription_mapping",
      "requeue_subscription_webhook",
    ].includes(String(body.action));
    if (
      privilegedWebhookAdminAction &&
      !user.factors?.some((factor) => factor.status === "verified")
    ) {
      return respond({ error: "ADMIN_MFA_ENROLLMENT_REQUIRED" }, 403);
    }

    if (body.action === "provision_razorpay_subscription_mapping") {
      if (!databaseSafe || !db) {
        return respond({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
      }
      const { data: adminRecord, error: adminError } = await ownerDb
        .from("app_admins")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (adminError) {
        return respond({ error: "ADMIN_AUTHORIZATION_UNAVAILABLE" }, 503);
      }
      if (!adminRecord) return respond({ error: "ADMIN_ACCESS_REQUIRED" }, 403);

      diagnosticStage = "subscription_mapping_provision";
      try {
        const provisioned = await provisionRazorpaySubscriptionMapping({
          mode: isTestMode ? "test" : "live",
          providerSubscriptionId: body.provider_subscription_id,
          ownerId: body.owner_id,
          planVersionId: body.plan_version_id,
          policyVersionId: body.policy_version_id,
          provider: (path: string) => provider(path, {}, diagnosticStage),
          registerMapping: (args: Record<string, unknown>) => awaitSubscriptionWebhookRpc(
            db.rpc("register_razorpay_subscription_mapping", args),
            10_000,
          ),
        });
        return respond({ success: true, mapping: provisioned });
      } catch (error) {
        const code = error instanceof Error &&
            /^[A-Z][A-Z0-9_]{1,63}$/.test(error.message)
          ? error.message
          : "SUBSCRIPTION_MAPPING_PROVISION_FAILED";
        safeLogger.error("Razorpay subscription mapping provision failed", {
          request_id: requestId,
          stage: diagnosticStage,
          error_code: code,
          error_type: error instanceof Error ? error.name : "UnknownError",
        });
        const unavailable = code === "RAZORPAY_PROVIDER_REQUEST_FAILED" ||
          code === "SUBSCRIPTION_MAPPING_PROVIDER_UNAVAILABLE" ||
          code === "RAZORPAY_SUBSCRIPTION_MAPPING_REGISTRATION_FAILED" ||
          (error instanceof Error && error.name === "TimeoutError");
        return respond({
          error: unavailable
            ? "SUBSCRIPTION_MAPPING_PROVIDER_UNAVAILABLE"
            : "SUBSCRIPTION_MAPPING_REJECTED",
          request_id: requestId,
        }, unavailable ? 503 : 409);
      }
    }

    if (body.action === "requeue_subscription_webhook") {
      if (!databaseSafe || !db) {
        return respond({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
      }
      const mode = isTestMode ? "test" : "live";
      const eventId = typeof body.provider_event_id === "string"
        ? body.provider_event_id.trim()
        : "";
      const reasonCode = body.reason_code;
      if (
        body.mode !== mode || eventId.length < 4 || eventId.length > 255 ||
        !/^[A-Za-z0-9_.:-]+$/.test(eventId) ||
        !["operator_review", "provider_recovered", "data_reconciled", "other"]
          .includes(reasonCode)
      ) {
        return respond({ error: "INVALID_WEBHOOK_REQUEUE_REQUEST" }, 400);
      }
      const { data: adminRecord, error: adminError } = await ownerDb
        .from("app_admins")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (adminError) {
        return respond({ error: "ADMIN_AUTHORIZATION_UNAVAILABLE" }, 503);
      }
      if (!adminRecord) return respond({ error: "ADMIN_ACCESS_REQUIRED" }, 403);

      let requeueResponse: { data: any; error: unknown };
      try {
        requeueResponse = await awaitSubscriptionWebhookRpc(
          db.rpc("requeue_subscription_webhook", {
            p_mode: mode,
            p_event_id: eventId,
            p_actor: user.id,
            p_reason_code: reasonCode,
          }),
          10_000,
        );
      } catch {
        return respond({ error: "WEBHOOK_REQUEUE_UNAVAILABLE" }, 503);
      }
      if (requeueResponse.error) {
        return respond({ error: "WEBHOOK_REQUEUE_UNAVAILABLE" }, 503);
      }
      return respond({
        success: requeueResponse.data === true,
        requeued: requeueResponse.data === true,
      });
    }

    // Owner authorization must still execute with the verified user's JWT.
    // The independent per-user rate-limit claim can run alongside it to avoid
    // serial database round trips on the checkout critical path.
    const [
      { data: ownerAuthorized, error: ownerAuthorizationError },
      { data: quota, error: quotaError },
    ] = await Promise.all([
      ownerDb.rpc("studioflow_is_salon_owner", { p_owner: user.id }),
      authDb.rpc("studioflow_edge_rate_limit_claim", {
        p_bucket_key: `subscription-checkout:${user.id}`,
        p_window_seconds: 600,
        p_max_attempts: 20,
      }),
    ]);

    if (ownerAuthorizationError || ownerAuthorized !== true) {
      return respond({ error: "WORKSPACE_ACCESS_DENIED" }, 403);
    }

    // Existing server-side rate limiter remains mandatory.

    if (
      quotaError ||
      typeof quota?.allowed !== "boolean"
    ) {
      return respond({
        error: "RATE_LIMIT_UNAVAILABLE",
      }, 503);
    }

    if (!quota.allowed) {
      return respond({
        error: "TOO_MANY_REQUESTS",
      }, 429);
    }

    // ======================================
    // SERVICE STATUS
    // ======================================

    if (body.action === "status") {
      return respond({
        success: true,
        mode: mode || "unconfigured",
        configured,
        gateway_configured: configured,
        webhook_configured: webhookConfigured,
        database_safe: databaseSafe,
        checkout_enabled: checkoutReady,
        auth_verified: true,
      });
    }

    if (body.action === "recurring_catalog") {
      return respond({
        success: true,
        plans: RECURRING_PLAN_CATALOG,
        retry_policy: DEFAULT_RECURRING_RETRY_POLICY,
        recurring_checkout_enabled: false,
        disabled_reason: "RECURRING_CHECKOUT_NOT_IMPLEMENTED",
        mandate_authorization: "razorpay_hosted_only",
      });
    }

    const modeRequestError = subscriptionModeRequestError({
      action: String(body.action || ""),
      gatewayMode: mode,
      requestOrigin,
    });
    if (modeRequestError) {
      return respond(
        { error: modeRequestError },
        modeRequestError === "PRODUCTION_REQUIRES_LIVE_RAZORPAY" ? 503 : 403,
      );
    }

    if (!databaseSafe || !db) {
      return respond({
        error: "SUBSCRIPTION_DATABASE_REQUIRED",
      }, 503);
    }

    if (
      isTestMode &&
      ![
        "create_order",
        "verify_payment",
        "provision_razorpay_subscription_mapping",
      ].includes(String(body.action))
    ) {
      return respond({ error: "TEST_MODE_OPERATION_NOT_SUPPORTED" }, 403);
    }

    if (
      body.action === "download_invoice" ||
      body.action === "download_credit_note"
    ) {
      if (
        typeof body.document_id !== "string" ||
        !UUID_PATTERN.test(body.document_id)
      ) {
        return respond({ error: "INVALID_DOCUMENT_REFERENCE" }, 400);
      }
      const isInvoice = body.action === "download_invoice";
      const { data: document, error: documentError } = await db.rpc(
        isInvoice
          ? "get_subscription_invoice_download"
          : "get_subscription_credit_note_download",
        {
          p_owner_id: user.id,
          [isInvoice ? "p_invoice_id" : "p_credit_note_id"]: body.document_id,
        },
      );
      if (documentError || !document?.bucket || !document?.path) {
        return respond({ error: "DOCUMENT_NOT_FOUND" }, 404);
      }
      const { data: signed, error: signedError } = await db.storage
        .from(document.bucket)
        .createSignedUrl(document.path, 60);
      if (signedError || !signed?.signedUrl) {
        return respond({ error: "DOCUMENT_DOWNLOAD_UNAVAILABLE" }, 503);
      }
      return respond({
        success: true,
        signed_url: signed.signedUrl,
        expires_in: 60,
      });
    }

    // ======================================
    // CREATE SUBSCRIPTION ORDER
    // ======================================

    if (body.action === "create_order") {
      diagnosticStage = isTestMode
        ? "test_order_create_rpc"
        : "live_order_create_rpc";
      if (!configured) return respond({ error: "GATEWAY_NOT_CONFIGURED" }, 503);
      if (!checkoutReady) return respond({ error: "CHECKOUT_DISABLED" }, 503);

      if (
        !PLANS.includes(body.plan) ||
        !PERIODS.includes(body.period) ||
        typeof body.request_key !== "string" ||
        !UUID_PATTERN.test(body.request_key)
      ) {
        return respond({ error: "INVALID_SUBSCRIPTION_REQUEST" }, 400);
      }

      const { data: order, error: orderError } = await db.rpc(
        isTestMode
          ? "studioflow_create_subscription_test_order"
          : "studioflow_create_subscription_order",
        {
          p_owner: user.id,
          p_plan: body.plan,
          p_period: body.period,
          p_request_key: body.request_key,
        },
      );
      if (orderError || !order?.id) {
        safeLogger.error("Subscription order RPC failed", {
          request_id: requestId,
          stage: diagnosticStage,
          database_error_code: safeDatabaseErrorCode(orderError),
        });
        return respond({
          error: "ORDER_CREATION_FAILED",
          code: safeDatabaseErrorCode(orderError),
        }, 409);
      }

      if (order.status === "pending" && order.provider_order_id) {
        return respond({
          success: true,
          mode,
          key_id: keyId,
          order_id: order.provider_order_id,
          amount: order.amount_paise,
          currency: "INR",
        });
      }
      if (order.status !== "created") {
        return respond({ error: "ORDER_ALREADY_PROCESSED" }, 409);
      }

      diagnosticStage = isTestMode
        ? "test_order_claim_rpc"
        : "live_order_claim_rpc";
      const { data: claim, error: claimError } = await db.rpc(
        isTestMode
          ? "studioflow_claim_subscription_test_order"
          : "studioflow_claim_subscription_order",
        {
          p_order: order.id,
          p_owner: user.id,
        },
      );
      if (claimError) {
        safeLogger.error("Subscription order claim RPC failed", {
          request_id: requestId,
          stage: diagnosticStage,
          database_error_code: safeDatabaseErrorCode(claimError),
        });
        return respond({
          error: "ORDER_CLAIM_FAILED",
          code: safeDatabaseErrorCode(claimError),
        }, 409);
      }

      if (!claim?.claimed) {
        if (
          claim?.order?.status === "pending" && claim?.order?.provider_order_id
        ) {
          return respond({
            success: true,
            mode,
            key_id: keyId,
            order_id: claim.order.provider_order_id,
            amount: claim.order.amount_paise,
            currency: "INR",
          });
        }
        return respond({ error: "ORDER_RECONCILIATION_REQUIRED" }, 409);
      }

      let providerOrder = null;
      if (claim.reclaimed === true) {
        diagnosticStage = "razorpay_order_reconcile";
        // The previous worker may have timed out after Razorpay accepted the create.
        // Reconcile using the immutable receipt before any second create attempt.
        providerOrder = await reconcileProviderOrder(order, user.id);
      }

      if (!providerOrder) {
        diagnosticStage = isTestMode
          ? "razorpay_test_order_create"
          : "razorpay_live_order_create";
        // Razorpay's unique receipt rejects a duplicate order-create request. We
        // still search first on reclaimed leases so normal retries do not rely on 400.
        providerOrder = await provider(
          "orders",
          {
            method: "POST",
            body: JSON.stringify({
              amount: order.amount_paise,
              currency: "INR",
              receipt: order.id,
              partial_payment: false,
              notes: {
                purpose: isTestMode
                  ? "nexora_subscription_test"
                  : "nexora_subscription",
                subscription_order: order.id,
                workspace_owner: user.id,
              },
            }),
          },
          diagnosticStage,
        );
      }

      diagnosticStage = "provider_order_validation";
      if (
        !ORDER_PATTERN.test(providerOrder.id || "") ||
        providerOrder.amount !== Number(order.amount_paise) ||
        providerOrder.currency !== "INR" ||
        providerOrder.receipt !== order.id ||
        providerOrder.notes?.purpose !==
          (isTestMode ? "nexora_subscription_test" : "nexora_subscription") ||
        providerOrder.notes?.workspace_owner !== user.id
      ) {
        throw new Error("INVALID_PROVIDER_ORDER");
      }

      diagnosticStage = isTestMode
        ? "test_order_bind_rpc"
        : "live_order_bind_rpc";
      const { error: bindError } = await db.rpc(
        isTestMode
          ? "studioflow_bind_subscription_test_order"
          : "studioflow_bind_subscription_order",
        {
          p_order: order.id,
          p_provider_order: providerOrder.id,
        },
      );
      if (bindError) {
        safeLogger.error("Subscription order bind RPC failed", {
          request_id: requestId,
          stage: diagnosticStage,
          database_error_code: safeDatabaseErrorCode(bindError),
        });
        throw new Error("ORDER_RECONCILIATION_REQUIRED");
      }

      if (providerOrder.status === "paid") {
        diagnosticStage = "razorpay_paid_order_reconcile";
        const paymentList = await provider(
          `orders/${encodeURIComponent(providerOrder.id)}/payments`,
        );
        const captured = (paymentList.items || []).find((
          payment: { status?: string },
        ) => payment.status === "captured");
        if (captured?.id) {
          if (isTestMode) {
            await recordVerifiedTestPayment(
              captured.id,
              providerOrder.id,
              user.id,
            );
          } else {
            await activateVerifiedPayment(captured.id, providerOrder.id);
          }
        }
      }

      return respond({
        success: true,
        mode,
        key_id: keyId,
        order_id: providerOrder.id,
        amount: order.amount_paise,
        currency: "INR",
      });
    }

    // ======================================
    // VERIFY PAYMENT CALLBACK
    // ======================================

    if (body.action === "verify_payment") {
      if (!configured) {
        return respond({
          error: "GATEWAY_NOT_CONFIGURED",
        }, 503);
      }

      const orderId = body.razorpay_order_id;

      const paymentId = body.razorpay_payment_id;

      const signature = body.razorpay_signature;

      if (
        typeof orderId !== "string" ||
        typeof paymentId !== "string" ||
        typeof signature !== "string" ||
        !ORDER_PATTERN.test(orderId) ||
        !PAYMENT_PATTERN.test(paymentId)
      ) {
        return respond({
          error: "INVALID_PAYMENT_REQUEST",
        }, 400);
      }

      const providerOrder = await provider(
        `orders/${encodeURIComponent(orderId)}`,
      );

      if (
        providerOrder.notes?.purpose !==
          (isTestMode ? "nexora_subscription_test" : "nexora_subscription") ||
        providerOrder.notes?.workspace_owner !==
          user.id
      ) {
        return respond({
          error: "ORDER_ACCESS_DENIED",
        }, 403);
      }

      const validSignature = await signatureMatches(
        keySecret,
        `${orderId}|${paymentId}`,
        signature,
      );

      if (!validSignature) {
        return respond({
          error: "INVALID_PAYMENT_SIGNATURE",
        }, 401);
      }

      const result = isTestMode
        ? await recordVerifiedTestPayment(paymentId, orderId, user.id)
        : await activateVerifiedPayment(paymentId, orderId);

      return respond({
        result,
      });
    }

    return respond({
      error: "INVALID_ACTION",
    }, 400);
  } catch (error) {
    if (error instanceof SubscriptionWebhookError) {
      if (webhookRequest) {
        safeLogger.warn("Subscription webhook rejected", { code: error.code, status: error.status });
        return webhookResponse({ error: error.code }, error.status);
      }
      return respond({ error: error.code }, error.status);
    }
    if (diagnosticStage === "webhook_ingress" || diagnosticStage === "webhook_worker") {
      safeLogger.error("Subscription webhook service unavailable", { stage: diagnosticStage });
      if (webhookRequest) return webhookResponse({ error: "WEBHOOK_LEDGER_UNAVAILABLE" }, 503);
      return respond({ error: "WORKER_UNAVAILABLE" }, 503);
    }

    if (error instanceof RazorpayProviderError) {
      const diagnostics = error.diagnostics;
      safeLogger.error("Subscription operation failed", {
        request_id: requestId,
        stage: diagnosticStage,
        provider_status: diagnostics.providerStatus,
        provider_code: diagnostics.providerCode,
        provider_request_id: diagnostics.providerRequestId,
      });
      return respond({
        error: "RAZORPAY_PROVIDER_REJECTED",
        provider_status: diagnostics.providerStatus,
        provider_code: diagnostics.providerCode,
        provider_request_id: diagnostics.providerRequestId,
        stage: diagnosticStage,
        request_id: requestId,
      }, diagnostics.providerCode === "RAZORPAY_TIMEOUT" ? 504 : 502);
    }

    const operationCode = error instanceof Error &&
        /^[A-Z][A-Z0-9_]{1,63}$/.test(error.message)
      ? error.message
      : "SUBSCRIPTION_OPERATION_FAILED";
    safeLogger.error("Subscription operation failed", {
      request_id: requestId,
      stage: diagnosticStage,
      error_code: operationCode,
      error_type: error instanceof Error ? error.name : "UnknownError",
    });
    return respond({
      error: operationCode,
      stage: diagnosticStage,
      request_id: requestId,
    }, 500);
  } finally {
    if (webhookRequest) {
      safeLogger.info("Subscription webhook acknowledgement", {
        status: webhookStatus, duration_ms: Math.round(performance.now() - startedAt), mode,
      });
    }
  }
});
