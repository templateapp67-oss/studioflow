import { resolveSupabaseServiceKey } from "../_shared/supabaseServiceKey.ts";
import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import { readBoundedResponseText, ResponseBodyTooLargeError } from "../_shared/boundedResponse.ts";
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
import { SUBSCRIPTION_FEATURE_CATALOG } from "../_shared/subscriptionFeatureCatalog.ts";
import {
  DEFAULT_RECURRING_RETRY_POLICY,
  RECURRING_PLAN_CATALOG,
  getRecurringPlan,
} from "../_shared/recurringPlanCatalog.ts";
import {
  buildRazorpaySubscriptionRequest,
  buildRecurringConsentSnapshot,
  configuredIndefiniteTotalCount,
  cancellationAtPeriodEnd,
  canAbandonUnstartedSubscription,
  recurringAuthorizationUrl,
  parseRecurringPlanIds,
  recurringPlanMappingKey,
  recurringStatusFromProvider,
  validateRazorpayPlan,
  validateRazorpaySubscription,
} from "../_shared/razorpayRecurringSubscriptions.mjs";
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
  const authServiceKey = resolveSupabaseServiceKey(name => env(name));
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
  const recurringPlanIds = parseRecurringPlanIds(
    env("SUBSCRIPTION_RAZORPAY_RECURRING_PLAN_IDS"),
    RECURRING_PLAN_CATALOG,
  );
  const recurringTotalCount = configuredIndefiniteTotalCount(
    env("SUBSCRIPTION_RAZORPAY_INDEFINITE_TOTAL_COUNT"),
  );
  const recurringTestCheckoutReady = isTestMode && configured && databaseSafe &&
    env("SUBSCRIPTION_RECURRING_TEST_CHECKOUT_ENABLED") === "true" &&
    recurringTotalCount === 0 && Boolean(recurringPlanIds);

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

  async function queueSubscriptionOperationalAlert(
    alertType: "invalid_webhook_signature" | "paid_but_not_active",
  ): Promise<void> {
    const recipient = env("SUBSCRIPTION_WEBHOOK_ALERT_EMAIL");
    if (isTestMode || !db || !recipient) return;
    try {
      const { error } = await db.rpc("queue_subscription_operational_alert", {
        p_alert_type: alertType,
        p_test: false,
        p_recipient: recipient,
      });
      if (error) throw new Error("OPERATIONAL_ALERT_QUEUE_FAILED");
    } catch {
      // Alert delivery must never change the financial/webhook response.
      safeLogger.warn("Subscription operational alert could not be queued", {
        request_id: requestId,
        alert_type: alertType,
      });
    }
  }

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
    let raw = "";
    try {
      raw = await readBoundedResponseText(response, 1024 * 1024);
    } catch (error) {
      const diagnostics: RazorpayProviderFailure = {
        providerStatus: response.status,
        providerCode: error instanceof ResponseBodyTooLargeError
          ? "RAZORPAY_RESPONSE_TOO_LARGE"
          : "RAZORPAY_RESPONSE_READ_FAILED",
        providerRequestId: response.headers.get("x-razorpay-request-id"),
      };
      safeLogger.error("Razorpay API response could not be read safely", {
        request_id: requestId,
        stage,
        provider_status: diagnostics.providerStatus,
        provider_code: diagnostics.providerCode,
        provider_request_id: diagnostics.providerRequestId,
      });
      throw new RazorpayProviderError(diagnostics);
    }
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

  function validIndianStateCode(value: string): boolean {
    return new Set([
      "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23", "24", "26", "27", "29", "30", "31", "32", "33", "34", "35", "36", "37", "38",
    ]).has(value);
  }

  async function issueSubscriptionInvoiceIfEligibleInternal(paymentId: string) {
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
      const contextResult = await db.rpc(
        "get_subscription_invoice_generation_context",
        { p_provider_payment_id: paymentId },
      );
      let context = contextResult.data;
      if (contextResult.error || !context?.payment_event_id ||
          context.provider_payment_id !== paymentId || context.payment_currency !== "INR" ||
          !context.billing_profile_snapshot) {
        safeLogger.error("Subscription invoice issuance deferred", "IMMUTABLE_INVOICE_SNAPSHOT_NOT_AVAILABLE");
        return { issued: false, reason: "IMMUTABLE_INVOICE_SNAPSHOT_NOT_AVAILABLE" };
      }

      const profile = context.billing_profile_snapshot as Record<string, unknown>;
      let taxSnapshot = context.tax_snapshot as Record<string, unknown> | null;
      if (!taxSnapshot && context.invoice_source === "recurring_charge" && supplierTaxReady) {
        const recipientState = String(profile.state_code || "");
        const supplierState = env("SUBSCRIPTION_SUPPLIER_STATE_CODE");
        const recipientGstin = String(profile.gstin || "").toUpperCase();
        if (!validIndianStateCode(recipientState) ||
            String(profile.legal_name || "").trim().length < 2 ||
            String(profile.billing_address || "").trim().length < 5 ||
            !/^[1-9][0-9]{5}$/.test(String(profile.postal_code || "")) ||
            (recipientGstin && (!validGstin(recipientGstin) || recipientGstin.slice(0, 2) !== recipientState))) {
          safeLogger.error("Subscription invoice issuance deferred", "RECIPIENT_BILLING_PROFILE_INVALID");
          return { issued: false, reason: "RECIPIENT_BILLING_PROFILE_INVALID" };
        }
        const supplyKind = recipientState === supplierState ? "intra_state" : "inter_state";
        const breakdown = calculateSubscriptionGst(
          Number(context.payment_amount_paise), supplyKind, Number(env("SUBSCRIPTION_GST_RATE_BPS")),
        );
        const recurringTaxSnapshot = {
          status: "verified",
          prices_include_tax: true,
          gross_paise: breakdown.grossPaise,
          rate_bps: breakdown.rateBps,
          supply_kind: breakdown.supplyKind,
          supplier_gstin: env("SUBSCRIPTION_SUPPLIER_GSTIN").toUpperCase(),
          supplier_legal_name: env("SUBSCRIPTION_SUPPLIER_LEGAL_NAME"),
          supplier_address: env("SUBSCRIPTION_SUPPLIER_ADDRESS"),
          supplier_state_code: supplierState,
          sac_code: env("SUBSCRIPTION_SAC_CODE"),
          recipient_state_code: recipientState,
          taxable_paise: breakdown.taxablePaise,
          cgst_paise: breakdown.cgstPaise,
          sgst_paise: breakdown.sgstPaise,
          igst_paise: breakdown.igstPaise,
        };
        if (breakdown.grossPaise !== Number(context.payment_amount_paise) ||
            Number(context.plan_price_paise) !== Number(context.payment_amount_paise)) {
          safeLogger.error("Subscription invoice issuance deferred", "INVOICE_TAX_RECONCILIATION_FAILED");
          return { issued: false, reason: "INVOICE_TAX_RECONCILIATION_FAILED" };
        }
        const { data: recordedContext, error: recordError } = await db.rpc(
          "record_subscription_recurring_invoice_context",
          { p_provider_payment_id: paymentId, p_tax_snapshot: recurringTaxSnapshot },
        );
        if (recordError || !recordedContext?.billing_profile_snapshot || !recordedContext?.tax_snapshot) {
          safeLogger.error("Subscription invoice issuance deferred", "RECURRING_INVOICE_SNAPSHOT_RECORD_FAILED");
          return { issued: false, reason: "RECURRING_INVOICE_SNAPSHOT_RECORD_FAILED" };
        }
        const refreshedContext = await db.rpc(
          "get_subscription_invoice_generation_context",
          { p_provider_payment_id: paymentId },
        );
        if (refreshedContext.error || !refreshedContext.data?.payment_event_id ||
            refreshedContext.data.provider_payment_id !== paymentId ||
            !refreshedContext.data.billing_profile_snapshot || !refreshedContext.data.tax_snapshot) {
          safeLogger.error("Subscription invoice issuance deferred", "IMMUTABLE_INVOICE_SNAPSHOT_NOT_AVAILABLE");
          return { issued: false, reason: "IMMUTABLE_INVOICE_SNAPSHOT_NOT_AVAILABLE" };
        }
        context = refreshedContext.data;
        taxSnapshot = context.tax_snapshot as Record<string, unknown>;
      }
      if (!taxSnapshot) {
        safeLogger.error("Subscription invoice issuance deferred", "IMMUTABLE_INVOICE_SNAPSHOT_NOT_AVAILABLE");
        return { issued: false, reason: "IMMUTABLE_INVOICE_SNAPSHOT_NOT_AVAILABLE" };
      }
      const supplierGstin = String(taxSnapshot.supplier_gstin || "").toUpperCase();
      const supplierLegalName = String(taxSnapshot.supplier_legal_name || "");
      const supplierAddress = String(taxSnapshot.supplier_address || "");
      const supplierState = String(taxSnapshot.supplier_state_code || "");
      const sacCode = String(taxSnapshot.sac_code || "");
      const rateBps = Number(taxSnapshot.rate_bps);
      if (taxSnapshot.status !== "verified" || taxSnapshot.prices_include_tax !== true ||
          !validGstin(supplierGstin) || supplierLegalName.trim().length < 2 ||
          supplierAddress.trim().length < 5 || !/^\d{2}$/.test(supplierState) ||
          supplierGstin.slice(0, 2) !== supplierState || !/^\d{6}$/.test(sacCode) ||
          !Number.isSafeInteger(rateBps) || rateBps <= 0 || rateBps > 10000) {
        safeLogger.error("Subscription invoice issuance deferred", "IMMUTABLE_TAX_SNAPSHOT_INVALID");
        return { issued: false, reason: "IMMUTABLE_TAX_SNAPSHOT_INVALID" };
      }
      const recipientState = String(taxSnapshot.recipient_state_code || "");
      const recipientGstin = String(profile.gstin || "").toUpperCase();
      if (!validIndianStateCode(recipientState) || recipientState !== String(profile.state_code || "") ||
          String(profile.legal_name || "").trim().length < 2 ||
          String(profile.billing_address || "").trim().length < 5 ||
          !/^\d{6}$/.test(String(profile.postal_code || ""))) {
        safeLogger.error("Subscription invoice issuance deferred", "RECIPIENT_STATE_SNAPSHOT_MISMATCH");
        return { issued: false, reason: "RECIPIENT_STATE_SNAPSHOT_MISMATCH" };
      }
      if (recipientGstin && (!validGstin(recipientGstin) || recipientGstin.slice(0, 2) !== recipientState)) {
        safeLogger.error("Subscription invoice issuance deferred", "RECIPIENT_GSTIN_INVALID");
        return { issued: false, reason: "RECIPIENT_GSTIN_INVALID" };
      }
      const supplyKind = taxSnapshot.supply_kind;
      if (supplyKind !== "intra_state" && supplyKind !== "inter_state") {
        return { issued: false, reason: "IMMUTABLE_TAX_SNAPSHOT_INVALID" };
      }
      if ((supplierState === recipientState) !== (supplyKind === "intra_state")) {
        safeLogger.error("Subscription invoice issuance deferred", "PLACE_OF_SUPPLY_RECONCILIATION_FAILED");
        return { issued: false, reason: "PLACE_OF_SUPPLY_RECONCILIATION_FAILED" };
      }
      const breakdown = calculateSubscriptionGst(Number(context.payment_amount_paise), supplyKind, rateBps);
      const snapshotMatches = breakdown.grossPaise === Number(context.payment_amount_paise) &&
        breakdown.grossPaise === Number(taxSnapshot.gross_paise) &&
        breakdown.taxablePaise === Number(taxSnapshot.taxable_paise) &&
        breakdown.cgstPaise === Number(taxSnapshot.cgst_paise) &&
        breakdown.sgstPaise === Number(taxSnapshot.sgst_paise) &&
        breakdown.igstPaise === Number(taxSnapshot.igst_paise) &&
        Number(context.plan_price_paise) === Number(context.payment_amount_paise) &&
        breakdown.supplyKind === supplyKind;
      if (!snapshotMatches) {
        safeLogger.error("Subscription invoice issuance deferred", "INVOICE_TAX_RECONCILIATION_FAILED");
        return { issued: false, reason: "INVOICE_TAX_RECONCILIATION_FAILED" };
      }
      const invoiceType = recipientGstin ? "b2b" : "b2c";
      const environment = mode === "test" ? "test" : "live";
      const issuedAt = new Date().toISOString();
      const istDateTime = (value: string) => {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "Not available" :
          new Intl.DateTimeFormat("en-IN", {
            dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
          }).format(date) + " IST";
      };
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
      const planKey = String(context.plan_key);
      const billingPeriod = String(context.billing_period);
      const paidAt = String(context.paid_at);
      const serviceSnapshot = {
        product: "NEXORA SalonOS",
        plan_key: planKey,
        plan_version: Number(context.plan_version),
        billing_period: billingPeriod,
        term_starts_at: String(context.term_starts_at),
        term_ends_at: String(context.term_ends_at),
        description: `${planKey.toUpperCase()} ${billingPeriod} subscription`,
        payment_reference: paymentId,
        order_reference: String(context.provider_order_id),
        payment_status: "paid_capture_verified",
        discount_paise: 0,
        gross_paise: breakdown.grossPaise,
        currency: "INR",
      };

      const invoiceLines = (number: string) => [
        "NEXORA SUBSCRIPTION TAX INVOICE",
        `Invoice number: ${number}`,
        `Invoice date: ${istDateTime(issuedAt)}`,
        `Environment: ${environment.toUpperCase()}`,
        `Payment status: PAID - Razorpay capture verified`,
        `Payment reference: ${paymentId}`,
        `Razorpay order reference: ${context.provider_order_id}`,
        `Payment date: ${istDateTime(paidAt)}`,
        `Supplier: ${supplierLegalName}`,
        `Supplier GSTIN: ${supplierGstin}`,
        `Supplier state: ${supplierState}`,
        `Supplier address: ${supplierAddress}`,
        `Customer: ${recipientSnapshot.legal_name}`,
        `Customer GSTIN: ${recipientGstin || "B2C (not supplied)"}`,
        `Customer state: ${recipientState}`,
        `Customer address: ${recipientSnapshot.address}`,
        `Customer pincode: ${recipientSnapshot.postal_code}`,
        `Service: ${serviceSnapshot.description}`,
        `Purchased plan version: ${serviceSnapshot.plan_version}`,
        `Billing term: ${billingPeriod}`,
        `Term validity: ${istDateTime(serviceSnapshot.term_starts_at)} to ${istDateTime(serviceSnapshot.term_ends_at)}`,
        `SAC: ${sacCode}`,
        `Place of supply: ${recipientState} (${supplyKind.replaceAll("_", " ")})`,
        `Tax rate: ${rateBps / 100}%`,
        `Taxable amount: INR ${formatPaise(breakdown.taxablePaise)}`,
        `CGST: INR ${formatPaise(breakdown.cgstPaise)}`,
        `SGST: INR ${formatPaise(breakdown.sgstPaise)}`,
        `IGST: INR ${formatPaise(breakdown.igstPaise)}`,
        `Discount: INR ${formatPaise(serviceSnapshot.discount_paise)} (none applied)`,
        `Total (GST inclusive): INR ${formatPaise(breakdown.grossPaise)}`,
      ];
      // Render once before reserving a legal number so unsupported text or
      // pathological page counts cannot consume a sequence number silently.
      buildSubscriptionPdf(invoiceLines("NEXORA/0000-00/000000"));
      const { data: invoiceNumber, error: numberError } = await db.rpc(
        "reserve_subscription_invoice_number",
        { p_prefix: "NEXORA", p_financial_year: currentFinancialYear() },
      );
      if (numberError || typeof invoiceNumber !== "string") {
        throw new Error("INVOICE_NUMBER_RESERVATION_FAILED");
      }
      const pdf = buildSubscriptionPdf(invoiceLines(invoiceNumber));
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

  async function issueSubscriptionInvoiceIfEligible(paymentId: string) {
    const startedAt = performance.now();
    const result = await issueSubscriptionInvoiceIfEligibleInternal(paymentId);
    safeLogger.info("Subscription invoice generation outcome", {
      request_id: requestId,
      stage: "invoice_generation",
      outcome: result.issued === true ? "issued" : "pending",
      duplicate: result.already_issued === true || result.duplicate === true,
      duration_ms: Math.round(performance.now() - startedAt),
      ...(typeof result.reason === "string" && /^[A-Z0-9_]{1,80}$/.test(result.reason)
        ? { error_code: result.reason }
        : {}),
    });
    return result;
  }

  async function finishSubscriptionPaymentSuccessEmailJob(
    paymentId: string,
    success: boolean,
    retryable: boolean,
    errorCode: string | null,
    resendEmailId: string | null = null,
  ): Promise<boolean> {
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

  async function processSubscriptionPaymentSuccessEmailInternal(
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
    if (!PAYMENT_PATTERN.test(paymentId)) {
      return { sent: false, pending: false, reason: "INVALID_PAYMENT_REFERENCE" };
    }

    try {
      const { data: job, error: jobError } = await db
        .from("studioflow_subscription_payment_success_email_jobs")
        .select("payment_id,status")
        .eq("payment_id", paymentId)
        .maybeSingle();
      if (jobError || !job) {
        throw new Error("PAYMENT_EMAIL_JOB_NOT_FOUND");
      }
      if (job.status !== "sending") {
        return {
          sent: job.status === "sent",
          duplicate: true,
          pending: job.status !== "sent",
        };
      }

      // Invoice preparation is independent from the payment receipt. An
      // unavailable/unissued invoice must never suppress the verified receipt.
      const invoiceResult = invoiceAttempt ??
        await issueSubscriptionInvoiceIfEligible(paymentId);
      if (invoiceResult.issued !== true) {
        safeLogger.error(
          "Subscription payment receipt continues without a tax invoice",
          String(invoiceResult.reason || "TAX_INVOICE_NOT_ISSUED").slice(0, 80),
        );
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

      const recipientEmail = String(context.recipient_email || "")
        .trim()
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
      const termId = String(context.workspace_term_id || "");
      const startsAtMs = Date.parse(String(context.starts_at || ""));
      const endsAtMs = Date.parse(String(context.ends_at || ""));
      const paidAtMs = Date.parse(String(context.payment_at || ""));
      if (
        !UUID_PATTERN.test(ownerId) ||
        !UUID_PATTERN.test(termId) ||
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
      const featureKeys = Object.entries(features)
        .filter(([, enabled]) => enabled === true)
        .map(([key]) => key);
      const unknownFeatureKeys = featureKeys.filter((key) =>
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
      const emailFeatures = Object.fromEntries(
        featureKeys.map((key) => {
          const descriptor = SUBSCRIPTION_FEATURE_CATALOG[key];
          const label = descriptor?.label ||
            key.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (letter) =>
              letter.toUpperCase()
            );
          return [label, {
            label,
            description: descriptor?.description || "",
          }];
        }),
      );
      if (featureKeys.length === 0) {
        throw new Error("PLAN_FEATURE_SNAPSHOT_MISSING");
      }
      const limits =
        entitlements.limits && typeof entitlements.limits === "object"
          ? entitlements.limits
          : {};
      const billingPeriod = context.billing_period === "annual"
        ? "annual"
        : context.billing_period === "days_30"
        ? "days_30"
        : null;
      if (!billingPeriod) {
        throw new Error("SUBSCRIPTION_BILLING_PERIOD_INVALID");
      }

      let taxInvoiceStatus: "issued" | "not_issued" | "not_confirmed" =
        invoiceError ? "not_confirmed" : "not_issued";
      let invoiceDetails: {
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
      } | undefined;
      const invoiceAttachments: Array<{
        bucket: "subscription-invoices";
        path: string;
        filename: string;
        contentType: "application/pdf";
      }> = [];

      if (invoiceError) {
        safeLogger.error(
          "Tax invoice lookup could not be confirmed for payment receipt",
          "SUBSCRIPTION_INVOICE_LOOKUP_UNAVAILABLE",
        );
      } else if (invoice?.id) {
        const amounts = [
          Number(invoice.taxable_paise),
          Number(invoice.cgst_paise),
          Number(invoice.sgst_paise),
          Number(invoice.igst_paise),
        ];
        const gross = Number(invoice.gross_paise);
        const invoiceNumber = String(invoice.invoice_number || "");
        const issuedAt = String(invoice.issued_at || "");
        const invoiceType =
          invoice.invoice_type === "b2b" || invoice.invoice_type === "b2c"
            ? invoice.invoice_type
            : null;
        const recordValid =
          invoice.environment === "live" &&
          invoiceNumber.length > 0 &&
          Number.isFinite(Date.parse(issuedAt)) &&
          invoice.owner_id === ownerId &&
          invoice.workspace_term_id === termId &&
          invoice.currency === context.currency &&
          invoice.currency === "INR" &&
          Number.isSafeInteger(gross) &&
          gross === Number(context.amount_paise) &&
          amounts.every((amount) =>
            Number.isSafeInteger(amount) && amount >= 0
          ) &&
          amounts[0] > 0 &&
          amounts.reduce((sum, value) => sum + value, 0) === gross &&
          invoiceType !== null &&
          Number.isSafeInteger(Number(invoice.tax_rate_bps)) &&
          Number(invoice.tax_rate_bps) >= 0 &&
          Number(invoice.tax_rate_bps) <= 10000;

        if (!recordValid || !invoiceType) {
          taxInvoiceStatus = "not_confirmed";
          safeLogger.error(
            "Tax invoice record did not match the verified subscription payment",
            "SUBSCRIPTION_INVOICE_RECORD_MISMATCH",
          );
        } else {
          taxInvoiceStatus = "issued";
          invoiceDetails = {
            invoiceNumber,
            invoiceType,
            issuedAt,
            taxRateBps: Number(invoice.tax_rate_bps),
            taxablePaise: amounts[0],
            cgstPaise: amounts[1],
            sgstPaise: amounts[2],
            igstPaise: amounts[3],
            grossPaise: gross,
            currency: "INR",
          };

          const expectedPath = "live/" + ownerId + "/" +
            invoiceNumber.replaceAll("/", "-") + ".pdf";
          const referenceValid =
            invoice.pdf_bucket === "subscription-invoices" &&
            typeof invoice.pdf_storage_path === "string" &&
            invoice.pdf_storage_path === expectedPath &&
            /^[a-f0-9]{64}$/i.test(String(invoice.pdf_sha256 || ""));
          if (referenceValid) {
            try {
              const { data: pdfFile, error: downloadError } = await db.storage
                .from("subscription-invoices")
                .download(String(invoice.pdf_storage_path));
              if (downloadError || !pdfFile) {
                throw new Error("SUBSCRIPTION_INVOICE_DOWNLOAD_FAILED");
              }
              const pdfBytes = new Uint8Array(await pdfFile.arrayBuffer());
              if (
                pdfBytes.length < 10 ||
                pdfBytes.length > 5 * 1024 * 1024 ||
                new TextDecoder().decode(pdfBytes.subarray(0, 5)) !== "%PDF-" ||
                await sha256Hex(pdfBytes) !==
                  String(invoice.pdf_sha256).toLowerCase()
              ) {
                throw new Error("SUBSCRIPTION_INVOICE_PDF_INVALID");
              }
              invoiceAttachments.push({
                bucket: "subscription-invoices",
                path: String(invoice.pdf_storage_path),
                filename: "NEXORA-" +
                  invoiceNumber.replace(/[^A-Za-z0-9._-]/g, "-") + ".pdf",
                contentType: "application/pdf",
              });
            } catch (error) {
              safeLogger.error(
                "Tax invoice record exists but PDF attachment is unavailable",
                error instanceof Error
                  ? error.name
                  : "SUBSCRIPTION_INVOICE_PDF_UNAVAILABLE",
              );
            }
          } else {
            safeLogger.error(
              "Tax invoice record exists but PDF metadata is incomplete",
              "SUBSCRIPTION_INVOICE_PDF_REFERENCE_INVALID",
            );
          }
        }
      }

      const workspaceUrl = (() => {
        const raw = env("APP_BASE_URL");
        if (!raw) return undefined;
        try {
          const parsed = new URL(raw);
          return parsed.protocol === "https:" &&
              !parsed.username && !parsed.password
            ? parsed.toString()
            : undefined;
        } catch {
          return undefined;
        }
      })();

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
        invoiceStatus: taxInvoiceStatus,
        invoicePdfAttached: invoiceAttachments.length === 1,
        invoice: invoiceDetails,
        workspaceUrl,
      });

      const sent = await sendTransactionalEmail(db, {
        eventKey: "subscription-payment-success/" + paymentId,
        kind: "subscription_payment_success",
        recipientEmail,
        paymentId,
        content,
        ...(invoiceAttachments.length
          ? { attachments: invoiceAttachments }
          : {}),
      });
      if (sent.accepted === true || sent.success === true) {
        const marked = await finishSubscriptionPaymentSuccessEmailJob(
          paymentId,
          true,
          false,
          null,
          sent.emailId || null,
        );
        return {
          sent: true,
          accepted: true,
          duplicate: Boolean(sent.duplicate),
          trackingPending: !marked,
          emailId: sent.emailId,
          tax_invoice_status: taxInvoiceStatus,
        };
      }

      const retryable = !sent.suppressed &&
        (sent.retryable ?? Boolean(sent.error));
      await finishSubscriptionPaymentSuccessEmailJob(
        paymentId,
        false,
        retryable,
        sent.suppressed ? "recipient_suppressed" : "resend_send_failed",
      );
      safeLogger.error(
        "Subscription payment receipt email deferred",
        sent.suppressed ? "RECIPIENT_SUPPRESSED" : "RESEND_SEND_FAILED",
      );
      return {
        sent: false,
        pending: retryable,
        suppressed: Boolean(sent.suppressed),
        tax_invoice_status: taxInvoiceStatus,
      };
    } catch (error) {
      const code =
        error instanceof Error &&
          /^[A-Z][A-Z0-9_]{1,79}$/.test(error.message)
          ? error.message
          : "SUBSCRIPTION_PAYMENT_EMAIL_FAILED";
      await finishSubscriptionPaymentSuccessEmailJob(
        paymentId,
        false,
        true,
        code,
      );
      safeLogger.error(
        "Subscription payment receipt email processing failed",
        code,
      );
      return { sent: false, pending: true, reason: code };
    }
  }
  async function processSubscriptionPaymentSuccessEmail(
    paymentId: string,
    invoiceAttempt?: Record<string, unknown>,
  ) {
    const startedAt = performance.now();
    const result = await processSubscriptionPaymentSuccessEmailInternal(paymentId, invoiceAttempt);
    safeLogger.info("Subscription receipt delivery outcome", {
      request_id: requestId,
      stage: "payment_receipt_delivery",
      outcome: result.sent === true ? "provider_accepted" : result.pending === true ? "retry_pending" : "not_sent",
      duplicate: result.duplicate === true,
      duration_ms: Math.round(performance.now() - startedAt),
      ...(typeof result.reason === "string" && /^[A-Z0-9_]{1,80}$/.test(result.reason)
        ? { error_code: result.reason }
        : {}),
    });
    return result;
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
        await db.storage.from("subscription-invoices").remove([storagePath]);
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

  async function activateVerifiedPaymentInternal(
    paymentId: string,
    orderId: string,
  ) {
    if (!databaseSafe || !db) throw new Error("SUBSCRIPTION_DATABASE_REQUIRED");
    if (!PAYMENT_PATTERN.test(paymentId) || !ORDER_PATTERN.test(orderId)) {
      throw new Error("INVALID_PAYMENT_REFERENCE");
    }

    const payment = await provider(`payments/${encodeURIComponent(paymentId)}`);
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
    if (error || data?.success !== true) {
      await queueSubscriptionOperationalAlert("paid_but_not_active");
      throw new Error("SUBSCRIPTION_ACTIVATION_FAILED");
    }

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
    return { activation: data, invoice, email, payment_id: paymentId, order_id: orderId };
  }

  async function activateVerifiedPayment(paymentId: string, orderId: string) {
    const startedAt = performance.now();
    try {
      const result = await activateVerifiedPaymentInternal(paymentId, orderId);
      const activation = result.activation && typeof result.activation === "object"
        ? result.activation as Record<string, unknown>
        : {};
      safeLogger.info("Subscription activation outcome", {
        request_id: requestId,
        stage: "subscription_activation",
        outcome: activation.success === true ? "active" : "not_active",
        duplicate: activation.duplicate === true,
        duration_ms: Math.round(performance.now() - startedAt),
      });
      return result;
    } catch (error) {
      safeLogger.error("Subscription activation deferred", {
        request_id: requestId,
        stage: "subscription_activation",
        outcome: "pending_reconciliation",
        duration_ms: Math.round(performance.now() - startedAt),
        error_code: error instanceof Error && /^[A-Z0-9_]{1,80}$/.test(error.message)
          ? error.message
          : "SUBSCRIPTION_ACTIVATION_FAILED",
      });
      throw error;
    }
  }

  async function recordVerifiedTestPayment(
    paymentId: string,
    orderId: string,
    ownerId: string,
    attemptStatus: "authorized" | "failed" | "captured" = "captured",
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

    const payment = await provider(`payments/${encodeURIComponent(paymentId)}`);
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
      ...(attemptStatus === "captured" && data.test_payment_recorded === true ? {
        receipt: {
          payment_id: paymentId,
          order_id: orderId,
          amount_paise: payment.amount,
          currency: payment.currency,
          paid_at: Number.isSafeInteger(payment.created_at) && payment.created_at > 0 && payment.created_at <= 253402300799
            ? new Date(payment.created_at * 1000).toISOString() : null,
          payment_method: typeof payment.method === "string" ? payment.method : null,
        },
      } : {}),
      live_subscription_activated: false,
      live_invoice_issued: false,
    };
  }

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
        : ["pending", "created", "processed", "failed"];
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
        payment.id !== refund.payment_id ||
        payment.status !== "captured" || !isCapturedPayment(payment.captured) ||
        payment.currency !== "INR" ||
        !Number.isSafeInteger(payment.amount) ||
        refund.amount > payment.amount ||
        (refund.status === "processed" &&
          (!Number.isSafeInteger(payment.amount_refunded) ||
            payment.amount_refunded < refund.amount ||
            payment.amount_refunded > payment.amount)) ||
        (!ORDER_PATTERN.test(String(orderId || "")) &&
          (typeof recurringSubscriptionId !== "string" ||
            !/^sub_[A-Za-z0-9]+$/.test(recurringSubscriptionId)))
      ) {
        throw new Error("REFUND_CAPTURE_NOT_VERIFIED");
      }
      const refundStatus = refund.status === "processed"
        ? "processed"
        : refund.status === "failed"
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
          const { data: verified, error: lookupError } = await db.rpc("has_subscription_test_refund_capture", {
            p_order_id: providerOrder.receipt,
            p_provider_order_id: providerOrder.id,
            p_provider_payment_id: refund.payment_id,
            p_owner_id: providerOrder.notes.workspace_owner,
            p_captured_amount: payment.amount,
          });
          if (lookupError) throw new Error("TEST_REFUND_CAPTURE_LOOKUP_FAILED");
          if (verified !== true) throw new Error("TEST_REFUND_CAPTURE_NOT_FOUND");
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

      diagnosticStage = "webhook_durable_enqueue";
      const enqueueRpc = isTestMode
        ? "enqueue_subscription_test_webhook"
        : "enqueue_subscription_webhook";
      const ingress = await acceptSubscriptionWebhookIngress({
        raw,
        signature: webhookSignature,
        secret: webhookSecret,
        previousSecret: env("SUBSCRIPTION_RAZORPAY_WEBHOOK_PREVIOUS_SECRET"),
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
      if (ingress.status === 401 && ingress.body.error === "INVALID_WEBHOOK_SIGNATURE") {
        await queueSubscriptionOperationalAlert("invalid_webhook_signature");
      }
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
      if (!databaseSafe || !db) {
        return respond({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
      }
      if (!configured) return respond({ error: "GATEWAY_NOT_CONFIGURED" }, 503);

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
      const queueAlertRecipient = env("SUBSCRIPTION_WEBHOOK_ALERT_EMAIL").trim();
      const recordQueueHealth = async () => {
        if (!db) return;
        try {
          const { data: health, error } = await db.rpc(
            "subscription_webhook_queue_health",
            { p_test: isTestMode },
          );
          if (error || !health || typeof health !== "object") {
            throw new Error("WEBHOOK_QUEUE_HEALTH_UNAVAILABLE");
          }
          safeLogger.info("Subscription webhook queue health", {
            request_id: requestId,
            stage: "webhook_queue_health",
            gateway_mode: mode,
            backlog_count: Number.isSafeInteger(health.backlog) ? health.backlog : null,
            oldest_pending_seconds: Number.isSafeInteger(health.oldest_pending_seconds)
              ? health.oldest_pending_seconds
              : null,
            expired_lease_count: Number.isSafeInteger(health.expired_leases)
              ? health.expired_leases
              : null,
            dead_letter_count: Number.isSafeInteger(health.dead_letter)
              ? health.dead_letter
              : null,
          });
        } catch {
          safeLogger.warn("Subscription webhook queue health unavailable", {
            request_id: requestId,
            stage: "webhook_queue_health",
          });
        }
      };
      const queueOperationsAlert = async () => {
        if (!queueAlertRecipient) return;
        try {
          const response = await awaitSubscriptionWebhookRpc(
            db.rpc("queue_subscription_webhook_alert", {
              p_test: isTestMode,
              p_recipient: queueAlertRecipient,
            }),
            1500,
          );
          if (response.error) throw new Error("WEBHOOK_QUEUE_ALERT_FAILED");
        } catch {
          safeLogger.warn("Subscription queue alert unavailable", { request_id: requestId });
        }
      };
      if (queued === null) {
        await queueOperationsAlert();
        await recordQueueHealth();
        return respond({ processed: 0, failed: 0 });
      }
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

      const eventProcessingStartedAt = performance.now();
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
        const providerCode = error instanceof RazorpayProviderError
          ? error.diagnostics.providerStatus === 429
            ? "RAZORPAY_RATE_LIMIT"
            : error.diagnostics.providerCode
          : message;
        dispatchError = /^[A-Z0-9_:-]{1,120}$/.test(providerCode)
          ? providerCode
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
          "SUBSCRIPTION_MAPPING_NOT_FOUND_OR_MISMATCHED",
          "REFUND_SUBSCRIPTION_MAPPING_NOT_FOUND",
          "TEST_REFUND_CAPTURE_NOT_FOUND",
        ]);
        dispatchResult = requiresReview.has(dispatchError) ? "review" : "retry";
        safeLogger.error("Subscription webhook processing deferred", {
          request_id: requestId,
          stage: "webhook_event_processing",
          error_code: dispatchError,
        });
      }

      const processingDurationMs = Math.round(performance.now() - eventProcessingStartedAt);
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
      await queueOperationsAlert();
      await recordQueueHealth();
      safeLogger.info("Subscription webhook dispatch finalized", {
        request_id: requestId,
        stage: "webhook_event_processing",
        dispatch_status: dispatchResult,
        retry_count: Number.isSafeInteger(Number(queued.retry_count))
          ? Number(queued.retry_count)
          : null,
        processing_duration_ms: Number.isSafeInteger(Number(processingDurationMs))
          ? processingDurationMs
          : null,
      });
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

    if (privilegedWebhookAdminAction) {
      const { data: adminRecord, error: adminError } = await ownerDb
        .from("app_admins")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (adminError) {
        return respond({ error: "ADMIN_AUTHORIZATION_UNAVAILABLE" }, 503);
      }
      if (!adminRecord) return respond({ error: "ADMIN_ACCESS_REQUIRED" }, 403);

      const { data: adminQuota, error: adminQuotaError } = await authDb.rpc(
        "studioflow_edge_rate_limit_claim",
        {
          p_bucket_key: `subscription-admin:${user.id}`,
          p_window_seconds: 600,
          p_max_attempts: 10,
        },
      );
      if (adminQuotaError || typeof adminQuota?.allowed !== "boolean") {
        return respond({ error: "RATE_LIMIT_UNAVAILABLE" }, 503);
      }
      if (!adminQuota.allowed) {
        return respond({ error: "TOO_MANY_REQUESTS" }, 429);
      }
    }

    if (body.action === "provision_razorpay_subscription_mapping") {
      if (!databaseSafe || !db) {
        return respond({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
      }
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

    // Browser return/recovery reads only this authenticated owner's canonical
    // order state. Query-string plan, amount, payment IDs, and success markers
    // are never used to grant an entitlement or mark a payment as verified.
    if (body.action === "order_status") {
      if (!databaseSafe || !db) {
        return respond({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
      }
      const orderId = typeof body.razorpay_order_id === "string"
        ? body.razorpay_order_id.trim()
        : "";
      if (!/^order_[A-Za-z0-9]+$/.test(orderId)) {
        return respond({ error: "INVALID_ORDER_REFERENCE" }, 400);
      }
      const { data: order, error: orderError } = await db.rpc(
        "studioflow_subscription_order_status",
        {
          p_provider_order_id: orderId,
          p_owner_id: user.id,
          p_is_test: isTestMode,
        },
      );
      if (orderError) {
        safeLogger.error("Subscription order status lookup failed", {
          request_id: requestId,
          stage: "subscription_order_status",
          database_error_code: safeDatabaseErrorCode(orderError),
        });
        return respond({ error: "ORDER_STATUS_UNAVAILABLE" }, 503);
      }
      if (!order) return respond({ error: "SUBSCRIPTION_ORDER_NOT_FOUND" }, 404);
      return respond({
        success: true,
        order: {
          order_id: order.provider_order_id,
          payment_id: order.provider_payment_id,
          plan: order.plan_key,
          billing_period: order.billing_period,
          amount_paise: order.amount_paise,
          currency: order.currency,
          status: order.status,
          payment_attempt_status: order.payment_attempt_status,
          verified_at: order.verified_at,
          workspace_term_id: order.workspace_term_id,
        },
      });
    }

    if (body.action === "recurring_catalog") {
      return respond({
        success: true,
        plans: RECURRING_PLAN_CATALOG.map((plan) => ({
          ...plan,
          providerPlanMapped: Boolean(recurringPlanIds?.[recurringPlanMappingKey(plan.planKey, plan.interval)]),
        })),
        retry_policy: DEFAULT_RECURRING_RETRY_POLICY,
        recurring_checkout_enabled: recurringTestCheckoutReady,
        disabled_reason: recurringTestCheckoutReady ? null : "TEST_MODE_PLAN_MAPPING_INDEFINITE_CYCLE_SEMANTICS_OR_CHECKOUT_NOT_CONFIGURED",
        mandate_authorization: "razorpay_hosted_only",
        mode: isTestMode ? "test" : mode,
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
        "create_recurring_subscription",
        "recurring_status",
        "recurring_cancel_at_period_end",
        "recurring_abandon_unstarted",
        "provision_razorpay_subscription_mapping",
      ].includes(String(body.action))
    ) {
      return respond({ error: "TEST_MODE_OPERATION_NOT_SUPPORTED" }, 403);
    }

    if (body.action === "create_recurring_subscription") {
      if (!isTestMode) return respond({ error: "RECURRING_TEST_MODE_ONLY" }, 403);
      if (!recurringTestCheckoutReady || !recurringPlanIds) {
        return respond({ error: "RECURRING_TEST_CHECKOUT_NOT_CONFIGURED" }, 503);
      }
      const interval = body.interval === "monthly" || body.interval === "annual" ? body.interval : null;
      const plan = getRecurringPlan(body.plan, interval);
      if (!plan || body.consent !== true || typeof body.request_key !== "string" ||
          !UUID_PATTERN.test(body.request_key)) {
        return respond({ error: "INVALID_RECURRING_CONSENT_REQUEST" }, 400);
      }
      const providerPlanId = recurringPlanIds[recurringPlanMappingKey(plan.planKey, plan.interval)];
      const expectedProviderPlan = { ...plan, providerPlanId };
      const canonicalPlan = await provider(`plans/${encodeURIComponent(providerPlanId)}`);
      if (!validateRazorpayPlan(canonicalPlan, expectedProviderPlan)) {
        return respond({ error: "RAZORPAY_RECURRING_PLAN_MISMATCH" }, 409);
      }
      const snapshot = buildRecurringConsentSnapshot(plan);
      const { data: consentRecord, error: consentError } = await db.rpc(
        "record_razorpay_subscription_consent",
        {
          p_owner_id: user.id,
          p_environment: "test",
          p_plan_key: plan.planKey,
          p_billing_period: plan.interval === "annual" ? "annual" : "days_30",
          p_provider_plan_id: providerPlanId,
          p_amount_paise: plan.amountPaise,
          p_request_key: body.request_key,
          p_disclosure_version: snapshot.disclosure_version,
          p_consented: true,
          p_consent_snapshot: snapshot,
        },
      );
      if (consentError || !consentRecord?.consent_id) {
        safeLogger.error("Recurring mandate consent could not be persisted", {
          request_id: requestId,
          database_error_code: safeDatabaseErrorCode(consentError),
        });
        return respond({ error: "RECURRING_CONSENT_PERSIST_FAILED" }, 503);
      }
      if (consentRecord.provider_subscription_id) {
        const existing = await provider(`subscriptions/${encodeURIComponent(consentRecord.provider_subscription_id)}`);
        if (!validateRazorpaySubscription(existing, {
          ...expectedProviderPlan, providerSubscriptionId: consentRecord.provider_subscription_id,
        })) {
          return respond({ error: "RECURRING_SUBSCRIPTION_RECONCILIATION_REQUIRED" }, 409);
        }
        return respond({
          success: true,
          duplicate: true,
          mode: "test",
          status: existing.status,
          subscription_id: existing.id,
          authorization_url: existing.status === "created" ? recurringAuthorizationUrl(existing) : null,
          plan_key: plan.planKey,
          interval: plan.interval,
          amount_paise: plan.amountPaise,
          currency: "INR",
        });
      }
      const { data: claim, error: claimError } = await db.rpc(
        "claim_razorpay_subscription_creation",
        { p_consent_id: consentRecord.consent_id, p_owner_id: user.id },
      );
      if (claimError || claim?.claimed !== true) {
        return respond({
          error: claim?.status === "creating" || claim?.status === "reconciliation_required"
            ? "RECURRING_SUBSCRIPTION_RECONCILIATION_REQUIRED"
            : "RECURRING_SUBSCRIPTION_CREATION_ALREADY_CLAIMED",
        }, 409);
      }
      const subscriptionRequest = buildRazorpaySubscriptionRequest({
        plan: expectedProviderPlan,
        ownerId: user.id,
        consentId: consentRecord.consent_id,
        requestKey: body.request_key,
        totalCount: recurringTotalCount,
      });
      let subscription: Record<string, any>;
      try {
        subscription = await provider("subscriptions", {
          method: "POST",
          body: JSON.stringify(subscriptionRequest),
        }, "razorpay_test_subscription_create");
      } catch (error) {
        const providerStatus = error instanceof RazorpayProviderError ? error.diagnostics.providerStatus : null;
        const safeStatus = providerStatus !== null && providerStatus >= 400 && providerStatus < 500
          ? "failed"
          : "reconciliation_required";
        await db.rpc("update_razorpay_subscription_consent_state", {
          p_consent_id: consentRecord.consent_id,
          p_status: safeStatus,
          p_provider_status: "create_failed",
          p_period_start: null,
          p_period_end: null,
        });
        throw error;
      }
      const authorizationUrl = recurringAuthorizationUrl(subscription);
      if (!validateRazorpaySubscription(subscription, expectedProviderPlan) || !authorizationUrl) {
        await db.rpc("update_razorpay_subscription_consent_state", {
          p_consent_id: consentRecord.consent_id,
          p_status: "reconciliation_required",
          p_provider_status: "invalid_provider_response",
          p_period_start: null,
          p_period_end: null,
        });
        return respond({ error: "RECURRING_SUBSCRIPTION_RECONCILIATION_REQUIRED" }, 503);
      }
      const providerUpdated = Number(subscription.updated_at) || Number(subscription.created_at) || Math.floor(Date.now() / 1000);
      const { data: created, error: completeError } = await db.rpc(
        "complete_razorpay_subscription_creation",
        {
          p_consent_id: consentRecord.consent_id,
          p_provider_subscription_id: subscription.id,
          p_provider_plan_id: subscription.plan_id,
          p_provider_plan_amount_paise: canonicalPlan.amount,
          p_provider_status: subscription.status,
          p_provider_updated_at: new Date(providerUpdated * 1000).toISOString(),
        },
      );
      if (completeError || !created?.provider_subscription_id) {
        await db.rpc("update_razorpay_subscription_consent_state", {
          p_consent_id: consentRecord.consent_id,
          p_status: "reconciliation_required",
          p_provider_status: subscription.status,
          p_period_start: null,
          p_period_end: null,
        });
        safeLogger.error("Recurring subscription mapping requires reconciliation", {
          request_id: requestId,
          database_error_code: safeDatabaseErrorCode(completeError),
        });
        return respond({ error: "RECURRING_SUBSCRIPTION_RECONCILIATION_REQUIRED" }, 503);
      }
      return respond({
        success: true,
        duplicate: false,
        mode: "test",
        status: subscription.status,
        subscription_id: subscription.id,
        authorization_url: authorizationUrl,
        plan_key: plan.planKey,
        interval: plan.interval,
        amount_paise: plan.amountPaise,
        currency: "INR",
        consented_at: consentRecord.consented_at,
      });
    }

    if (body.action === "recurring_status") {
      if (!isTestMode) return respond({ error: "RECURRING_TEST_MODE_ONLY" }, 403);
      const { data: consents, error: consentListError } = await db.rpc(
        "get_owner_razorpay_subscription_consents", { p_owner_id: user.id },
      );
      if (consentListError) return respond({ error: "RECURRING_STATUS_UNAVAILABLE" }, 503);
      const latest = Array.isArray(consents) ? consents[0] : consents;
      if (!latest?.consent_id) return respond({ success: true, subscription: null });
      const { request_key: consentRequestKey, ...consent } = latest;
      const creationFailedForRequest = consent.status === "failed" &&
        typeof body.request_key === "string" && body.request_key === consentRequestKey;
      if (!consent.provider_subscription_id) {
        return respond({ success: true, creation_failed_for_request: creationFailedForRequest, subscription: {
          ...consent, authorization_pending: ["consented", "creating", "reconciliation_required"].includes(consent.status),
        } });
      }
      const providerSubscription = await provider(`subscriptions/${encodeURIComponent(consent.provider_subscription_id)}`);
      const plan = getRecurringPlan(consent.plan_key, consent.billing_period === "annual" ? "annual" : "monthly");
      const providerPlanId = recurringPlanIds?.[recurringPlanMappingKey(consent.plan_key, plan?.interval)];
      if (!plan || !validateRazorpaySubscription(providerSubscription, {
        providerPlanId, providerSubscriptionId: consent.provider_subscription_id,
      })) {
        return respond({ error: "RECURRING_SUBSCRIPTION_PROVIDER_MISMATCH" }, 409);
      }
      const state = recurringStatusFromProvider(providerSubscription, consent);
      const periodStart = state.billing_period_start;
      const periodEnd = state.billing_period_end;
      const cancellationScheduled = consent.status === "cancel_scheduled" || state.cancel_at_cycle_end;
      const nextStatus = cancellationScheduled && !["cancelled", "completed", "expired"].includes(state.status)
        ? "cancel_scheduled"
        : state.status;
      const { data: persisted, error: stateError } = await db.rpc("update_razorpay_subscription_consent_state", {
        p_consent_id: consent.consent_id,
        p_status: nextStatus,
        p_provider_status: state.provider_status,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_cancellation_requested_at: null,
        p_cancellation_effective_at: cancellationScheduled && periodEnd ? periodEnd : null,
      });
      if (stateError || !persisted?.status) return respond({ error: "RECURRING_STATUS_PERSIST_FAILED" }, 503);
      return respond({ success: true, subscription: {
        ...consent,
        ...persisted,
        authorization_url: persisted.status === "created" ? recurringAuthorizationUrl(providerSubscription) : null,
        can_abandon: persisted.status === "created" && canAbandonUnstartedSubscription(providerSubscription),
        retry_grace_policy: DEFAULT_RECURRING_RETRY_POLICY,
      } });
    }

    if (body.action === "recurring_cancel_at_period_end" || body.action === "recurring_abandon_unstarted") {
      const abandonUnstarted = body.action === "recurring_abandon_unstarted";
      if (!isTestMode) return respond({ error: "RECURRING_TEST_MODE_ONLY" }, 403);
      if (typeof body.consent_id !== "string" || !UUID_PATTERN.test(body.consent_id)) {
        return respond({ error: "INVALID_RECURRING_CONSENT_REFERENCE" }, 400);
      }
      const { data: consents, error: consentListError } = await db.rpc(
        "get_owner_razorpay_subscription_consents", { p_owner_id: user.id },
      );
      const list = Array.isArray(consents) ? consents : [];
      const consent = list.find((row: Record<string, unknown>) => row.consent_id === body.consent_id);
      if (consentListError || !consent?.provider_subscription_id) {
        return respond({ error: "RECURRING_SUBSCRIPTION_NOT_FOUND" }, 404);
      }
      if (["cancel_scheduled", "cancelled", "completed", "expired"].includes(String(consent.status))) {
        return respond({ error: "RECURRING_CANCELLATION_ALREADY_REQUESTED" }, 409);
      }
      const providerSubscription = await provider(`subscriptions/${encodeURIComponent(String(consent.provider_subscription_id))}`);
      const expectedSubscription = {
        providerPlanId: consent.provider_plan_id, providerSubscriptionId: consent.provider_subscription_id,
      };
      if (!validateRazorpaySubscription(providerSubscription, expectedSubscription)) {
        return respond({ error: "RECURRING_SUBSCRIPTION_PROVIDER_MISMATCH" }, 409);
      }
      if (abandonUnstarted && !canAbandonUnstartedSubscription(providerSubscription)) {
        return respond({ error: "RECURRING_AUTHORIZATION_ALREADY_STARTED" }, 409);
      }
      if (!abandonUnstarted && (providerSubscription.status === "created" || !(Number(providerSubscription.current_end) > 0))) {
        return respond({ error: "RECURRING_BILLING_PERIOD_UNAVAILABLE" }, 409);
      }
      const effectiveAt = abandonUnstarted ? null : cancellationAtPeriodEnd(providerSubscription);
      const cancelled = await provider(`subscriptions/${encodeURIComponent(providerSubscription.id)}/cancel`, {
        method: "POST",
        body: JSON.stringify(abandonUnstarted ? { cancel_at_cycle_end: 0 } : { cancel_at_cycle_end: 1 }),
      }, abandonUnstarted ? "razorpay_test_subscription_abandon" : "razorpay_test_subscription_cancel_at_period_end");
      if (!validateRazorpaySubscription(cancelled, expectedSubscription) ||
          (abandonUnstarted ? cancelled.status !== "cancelled" : cancelled.has_scheduled_changes !== true)) {
        return respond({ error: "RECURRING_CANCELLATION_NOT_CONFIRMED" }, 409);
      }
      const { data: result, error: updateError } = await db.rpc("update_razorpay_subscription_consent_state", {
        p_consent_id: consent.consent_id,
        p_status: abandonUnstarted ? "cancelled" : "cancel_scheduled",
        p_provider_status: cancelled.status,
        p_period_start: !abandonUnstarted && providerSubscription.current_start ? new Date(Number(providerSubscription.current_start) * 1000).toISOString() : null,
        p_period_end: effectiveAt,
        p_cancellation_requested_at: new Date().toISOString(),
        p_cancellation_effective_at: effectiveAt,
      });
      if (updateError) return respond({ error: "RECURRING_CANCELLATION_AUDIT_FAILED" }, 503);
      return respond({ success: true, cancellation: result });
    }

    if (body.action === "retry_invoice") {
      if (typeof body.payment_id !== "string" || !PAYMENT_PATTERN.test(body.payment_id)) {
        return respond({ error: "INVALID_PAYMENT_REFERENCE" }, 400);
      }
      if (!db) return respond({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
      const { data: context, error: contextError } = await db.rpc(
        "get_subscription_payment_context",
        { p_provider_payment_id: body.payment_id },
      );
      // The RPC is service-role-only. Bind its result to the authenticated
      // workspace before the document worker is allowed to read or issue.
      if (contextError || !context || context.owner_id !== user.id ||
          context.provider_reference !== body.payment_id) {
        return respond({ error: "DOCUMENT_NOT_FOUND" }, 404);
      }
      const result = await issueSubscriptionInvoiceIfEligible(body.payment_id);
      if (result.issued === true) {
        return respond({
          success: true,
          status: "issued",
          invoice_id: result.invoice_id,
          invoice_number: result.invoice_number,
          already_issued: result.already_issued === true,
        });
      }
      return respond({
        success: false,
        status: "pending",
        error: typeof result.reason === "string" && /^[A-Z0-9_]{1,80}$/.test(result.reason)
          ? result.reason
          : "INVOICE_ISSUANCE_PENDING",
      });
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
      const environment = document.environment;
      const expectedPrefix = `${environment}/${user.id}/`;
      const filename = typeof document.path === "string" && document.path.startsWith(expectedPrefix)
        ? document.path.slice(expectedPrefix.length)
        : "";
      if (document.bucket !== "subscription-invoices" ||
          !["test", "live"].includes(environment) ||
          !/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.pdf$/.test(filename)) {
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

      // Reject incomplete or malformed recipient details before creating a live
      // provider order. The database role used here is server-only, and the owner
      // ID comes only from the already verified Auth session above.
      if (!isTestMode) {
        if (!db) return respond({ error: "SUBSCRIPTION_DATABASE_REQUIRED" }, 503);
        const { data: billingProfile, error: billingProfileError } = await db.rpc(
          "get_subscription_billing_profile_for_checkout",
          { p_owner_id: user.id },
        );
        if (billingProfileError) {
          safeLogger.error("Subscription billing profile preflight failed", {
            request_id: requestId,
            database_error_code: safeDatabaseErrorCode(billingProfileError),
          });
          return respond({ error: "RECIPIENT_BILLING_PROFILE_UNAVAILABLE" }, 503);
        }
        const profileGstin = String(billingProfile?.gstin || "").toUpperCase();
        if (!billingProfile || String(billingProfile.legal_name || "").trim().length < 2 ||
            String(billingProfile.billing_address || "").trim().length < 5 ||
            !validIndianStateCode(String(billingProfile.state_code || "")) ||
            !/^[1-9][0-9]{5}$/.test(String(billingProfile.postal_code || "")) ||
            (profileGstin && (!validGstin(profileGstin) ||
              profileGstin.slice(0, 2) !== String(billingProfile.state_code || "")))) {
          return respond({ error: "RECIPIENT_BILLING_PROFILE_INVALID" }, 422);
        }
      }

      // Use the validated user's JWT and auth.uid()-scoped owner billing RPC.
      // This is authoritative for both the regular and isolated TEST order ledgers.
      const readActiveSubscriptionLock = async () => {
        const { data: billing, error: billingError } = await ownerDb.rpc("studioflow_owner_billing");
        if (billingError || !billing || typeof billing !== "object") {
          return { available: false as const };
        }

        const term = billing.current_term as Record<string, unknown> | null;
        const status = String(billing.status ?? "");
        const period = String(term?.billing_period ?? "");
        if (
          !term ||
          !["active", "trial"].includes(status) ||
          !["trial", "days_30", "annual"].includes(period)
        ) {
          return { available: true as const, locked: false as const };
        }

        if (term.ends_at !== null && typeof term.ends_at !== "string") {
          return { available: false as const };
        }
        const expiryMs = typeof term.ends_at === "string" ? Date.parse(term.ends_at) : null;
        if (expiryMs !== null && !Number.isFinite(expiryMs)) {
          return { available: false as const };
        }
        if (expiryMs !== null && expiryMs <= Date.now()) {
          return { available: true as const, locked: false as const };
        }

        const planNames: Record<string, string> = {
          lite: "Lite",
          grow: "Grow",
          standard: "Standard",
          premium: "Premium",
        };
        const planKey = String(term.plan_key ?? "");
        const planName = planNames[planKey] ?? "Subscription";
        const periodName = period === "annual" ? "yearly" : period === "days_30" ? "monthly" : "trial";
        const requestedPlanKey = String(body.plan ?? "");
        const requestedPlanName = planNames[requestedPlanKey] ?? "the selected";
        const requestedPeriodName = body.period === "annual" ? "yearly" : "monthly";
        const formatDate = (value: unknown) => {
          if (typeof value !== "string") return null;
          const date = new Date(value);
          if (!Number.isFinite(date.getTime())) return null;
          return new Intl.DateTimeFormat("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            timeZone: "Asia/Kolkata",
          }).format(date);
        };
        const startsOn = formatDate(term.starts_at);
        const expiresOn = formatDate(term.ends_at);
        const remainingDays = expiryMs === null
          ? null
          : Math.max(0, Math.ceil((expiryMs - Date.now()) / 86_400_000));
        const remainingLabel = remainingDays === null
          ? "no scheduled expiry"
          : remainingDays === 1
            ? "1 day remaining"
            : `${remainingDays} days remaining`;
        const message = expiryMs === null
          ? `Your ${planName} ${periodName} plan is active and has no scheduled expiry. We cannot estimate when a plan change will be available. No new payment has been taken. Please contact Nexora support before trying another subscription payment.`
          : `Your ${planName} ${periodName} plan started on ${startsOn ?? "the recorded start date"} and stays active until ${expiresOn ?? "its recorded expiry"} (${remainingLabel}). You selected ${requestedPlanName} (${requestedPeriodName}). No new order has been created and no payment has been taken for this selection. Your current plan continues until expiry. The new plan is not queued and will not activate automatically. Nexora does not apply an immediate mid-cycle upgrade. Unused days are not credited towards a different plan. After expiry, choose your next plan and complete payment; it starts after payment is verified.`;
        return {
          available: true as const,
          locked: true as const,
          message,
          requested_plan: requestedPlanKey,
          requested_period: String(body.period),
          change_policy: "manual_after_expiry",
          queued: false,
          proration_applied: false,
          unused_days_credited: false,
          payment_taken: false,
          active_subscription: {
            id: typeof term.id === "string" ? term.id : null,
            plan_key: planKey,
            plan_name: planName,
            billing_period: period,
            starts_at: typeof term.starts_at === "string" ? term.starts_at : null,
            ends_at: typeof term.ends_at === "string" ? term.ends_at : null,
            remaining_days: remainingDays,
          },
        };
      };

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
        const databaseCode = safeDatabaseErrorCode(orderError);
        const databaseMessage = String((orderError as { message?: unknown } | null)?.message ?? "");
        if (databaseCode === "P0001" && databaseMessage.includes("ACTIVE_SUBSCRIPTION_LOCKED")) {
          // The order RPC wrapper resolves the request key first and checks the
          // active term before a new insert. The database trigger is the final
          // race guard; this owner-scoped read only enriches the typed rejection.
          const latestSubscriptionLock = await readActiveSubscriptionLock();
          if (!latestSubscriptionLock.available) {
            return respond({ error: "ACTIVE_SUBSCRIPTION_STATUS_UNAVAILABLE" }, 503);
          }
          if (latestSubscriptionLock.locked) {
            return respond({
              error: "ACTIVE_SUBSCRIPTION_LOCKED",
              message: latestSubscriptionLock.message,
              request_id: requestId,
              requested_plan: latestSubscriptionLock.requested_plan,
              requested_period: latestSubscriptionLock.requested_period,
              change_policy: latestSubscriptionLock.change_policy,
              queued: latestSubscriptionLock.queued,
              proration_applied: latestSubscriptionLock.proration_applied,
              unused_days_credited: latestSubscriptionLock.unused_days_credited,
              payment_taken: latestSubscriptionLock.payment_taken,
              active_subscription: latestSubscriptionLock.active_subscription,
            }, 409);
          }
        }
        safeLogger.error("Subscription order RPC failed", {
          request_id: requestId,
          stage: diagnosticStage,
          database_error_code: databaseCode,
        });
        return respond({
          error: "ORDER_CREATION_FAILED",
          code: databaseCode,
        }, 409);
      }

      const orderAmount = Number(order.amount_paise);
      if (!Number.isSafeInteger(orderAmount) || orderAmount <= 0) {
        return respond({ error: "ORDER_SNAPSHOT_INVALID" }, 409);
      }
      const orderBilling = order.billing_snapshot && typeof order.billing_snapshot === "object"
        ? order.billing_snapshot as Record<string, unknown>
        : {};
      const customerState = typeof orderBilling.state_code === "string"
        ? orderBilling.state_code.trim()
        : "";
      let taxSnapshot: Record<string, unknown>;
      if (isTestMode) {
        taxSnapshot = {
          status: "test_only",
          prices_include_tax: true,
          gross_paise: orderAmount,
          rate_bps: null,
          taxable_paise: null,
          cgst_paise: null,
          sgst_paise: null,
          igst_paise: null,
        };
      } else if (supplierTaxReady && /^\d{2}$/.test(customerState)) {
        const rateBps = Number(env("SUBSCRIPTION_GST_RATE_BPS"));
        const supplyKind = customerState === env("SUBSCRIPTION_SUPPLIER_STATE_CODE")
          ? "intra_state"
          : "inter_state";
        const breakdown = calculateSubscriptionGst(orderAmount, supplyKind, rateBps);
        taxSnapshot = {
          status: "verified",
          prices_include_tax: true,
          gross_paise: breakdown.grossPaise,
          rate_bps: breakdown.rateBps,
          supply_kind: breakdown.supplyKind,
          supplier_gstin: env("SUBSCRIPTION_SUPPLIER_GSTIN").toUpperCase(),
          supplier_legal_name: env("SUBSCRIPTION_SUPPLIER_LEGAL_NAME"),
          supplier_address: env("SUBSCRIPTION_SUPPLIER_ADDRESS"),
          supplier_state_code: env("SUBSCRIPTION_SUPPLIER_STATE_CODE"),
          sac_code: env("SUBSCRIPTION_SAC_CODE"),
          recipient_state_code: customerState,
          taxable_paise: breakdown.taxablePaise,
          cgst_paise: breakdown.cgstPaise,
          sgst_paise: breakdown.sgstPaise,
          igst_paise: breakdown.igstPaise,
        };
      } else {
        taxSnapshot = {
          status: "pending_review",
          prices_include_tax: true,
          gross_paise: orderAmount,
          rate_bps: null,
          taxable_paise: null,
          cgst_paise: null,
          sgst_paise: null,
          igst_paise: null,
        };
      }
      const { data: commercialSnapshot, error: snapshotError } = await db.rpc(
        "studioflow_snapshot_subscription_order",
        {
          p_order_id: order.id,
          p_owner_id: user.id,
          p_is_test: isTestMode,
          p_tax_snapshot: taxSnapshot,
        },
      );
      if (snapshotError || !commercialSnapshot ||
          commercialSnapshot.workspace_owner_id !== user.id ||
          commercialSnapshot.plan_key !== body.plan ||
          commercialSnapshot.billing_period !== body.period ||
          Number(commercialSnapshot.amount_paise) !== orderAmount ||
          commercialSnapshot.currency !== "INR") {
        safeLogger.error("Subscription commercial snapshot could not be bound", {
          request_id: requestId,
          stage: "subscription_order_snapshot",
          database_error_code: safeDatabaseErrorCode(snapshotError),
        });
        return respond({ error: "ORDER_SNAPSHOT_UNAVAILABLE", request_id: requestId }, 503);
      }

      if (order.status !== "created" && !(order.status === "pending" && order.provider_order_id)) {
        const providerOrderId = typeof order.provider_order_id === "string" &&
            ORDER_PATTERN.test(order.provider_order_id)
          ? order.provider_order_id
          : null;
        const subscriptionOrderId = typeof order.id === "string" &&
            UUID_PATTERN.test(order.id)
          ? order.id
          : null;
        return respond({
          error: "ORDER_ALREADY_PROCESSED",
          message: "This subscription order is already processed or is no longer open. Please do not pay again using this same order. Check your active plan and billing history first. This is different from choosing a new plan while your current subscription is active.",
          request_id: requestId,
          order_id: providerOrderId,
          subscription_order_id: subscriptionOrderId,
          order_status: typeof order.status === "string" && /^[a-z_]{2,32}$/i.test(order.status)
            ? order.status
            : "unknown",
          requested_plan: String(body.plan),
          requested_period: String(body.period),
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
  }
});
