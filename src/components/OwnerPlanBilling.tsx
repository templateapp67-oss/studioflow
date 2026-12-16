import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { OwnerRouteSettlements } from './OwnerRouteSettlements';
import {
  FEATURE_CATEGORIES,
  PLAN_PRICE_PAISE,
  PRICING_PLANS,
  TRIAL_POLICY,
  saveSubscriptionConfirmation,
  type BillingInterval,
  type PricingPlanId,
} from '../lib/nexoraPricing';
import { formatNexoraMoney } from './nexora-pricing/ui';
import { getRecurringPlan } from '../lib/recurringSubscription';
import { downloadSubscriptionReceipt } from '../lib/subscriptionReceiptDownload';
import './subscriptionConfirmation.css';

type BillingTerm = {
  id: string;
  plan_key: PricingPlanId | string;
  version: number;
  billing_period: 'trial' | 'days_30' | 'annual' | string;
  price_paise: number;
  currency: string;
  starts_at: string;
  ends_at: string | null;
  remaining_days: number | null;
};

type PaymentRecord = {
  id: string;
  provider: string;
  provider_reference: string;
  entry_kind: 'capture' | 'refund';
  workspace_term_id?: string;
  amount_paise: number;
  currency: string;
  verified_at: string;
  plan_key?: string;
  billing_period?: string;
};

type SubscriptionNotification = {
  id: string;
  notice_type: string;
  scheduled_for: string;
  status: string;
};

type InvoiceRecord = {
  id: string;
  invoice_number: string;
  invoice_type: 'b2b' | 'b2c';
  environment: 'test' | 'live';
  gross_paise: number;
  currency: string;
  issued_at: string;
  pdf_available: boolean;
};

type TestPaymentReceipt = {
  payment_id: string;
  order_id: string;
  amount_paise: number;
  currency: string;
  paid_at: string | null;
  payment_method?: string | null;
  plan_key?: string;
  billing_period?: string;
};

const PAYMENT_REFERENCE = /^pay_[A-Za-z0-9]+$/;

async function fetchPaymentReceipt(paymentId: string): Promise<PaymentReceiptContext> {
  const { data, error } = await supabase.rpc('get_subscription_payment_receipt_context', {
    p_provider_payment_id: paymentId,
  });
  if (error || !data || data.payment_id !== paymentId) {
    throw new Error('The verified payment receipt could not be loaded. Please retry from Billing History.');
  }
  return data;
}

async function fetchTestReceipts(paymentId?: string): Promise<TestPaymentReceipt[]> {
  const { data, error } = await supabase.rpc('studioflow_owner_subscription_test_receipts', {
    p_provider_payment_id: paymentId ?? null,
  });
  if (error || !Array.isArray(data)) throw new Error('Test payment receipts could not be loaded. Please retry.');
  return data;
}

type PaymentReceiptContext = {
  payment_id: string;
  order_id: string;
  amount_paise: number;
  currency: string;
  paid_at: string;
  plan_key: string;
  billing_period: string;
  starts_at: string;
  ends_at: string;
  tax_invoice: {
    status: "issued" | "not_issued" | "not_confirmed";
    invoice_number?: string | null;
    issued_at?: string | null;
    pdf_available?: boolean;
  };
};

type CreditNoteRecord = {
  id: string;
  credit_note_number: string;
  invoice_id: string;
  gross_paise: number;
  issued_at: string;
};

type RefundRecord = {
  id: string;
  provider_refund_id: string;
  status: string;
  amount_paise: number;
  created_at: string;
};

type OwnerBillingSnapshot = {
  status: 'trial' | 'active' | 'expired' | 'legacy' | string;
  current_term: BillingTerm | null;
  entitlements: {
    features?: Record<string, boolean | string>;
    limits?: Record<string, { configured?: boolean; maximum?: number | null; unlimited?: boolean; unit?: string; period?: string; used?: number | null }>;
    commission_bps?: number;
  } | null;
  trial_eligible: boolean;
  history: BillingTerm[];
  payments: PaymentRecord[];
  billing_profile: {
    legal_name?: string;
    gstin?: string | null;
    billing_address?: string;
    state_code?: string;
    postal_code?: string;
  } | null;
  usage: { active_staff: number; staff_limit: number | null };
  commission_bps: number | null;
  cancellation?: { requested_at: string; effective_at: string; reason: string } | null;
  upcoming_notifications?: SubscriptionNotification[];
  invoices?: InvoiceRecord[];
  credit_notes?: CreditNoteRecord[];
  refunds?: RefundRecord[];
};

type GatewayState = {
  checked: boolean;
  configured: boolean;
  webhookConfigured: boolean;
  databaseSafe: boolean;
  checkoutEnabled: boolean;
  mode: string;
  error?: string;
};

type RecurringSubscriptionStatus = {
  consent_id: string;
  plan_key: string;
  billing_period: 'days_30' | 'annual';
  amount_paise: number;
  currency: 'INR';
  status: string;
  provider_status?: string | null;
  provider_subscription_id?: string | null;
  authorization_pending?: boolean;
  authorization_url?: string | null;
  can_abandon?: boolean;
  billing_period_start?: string | null;
  billing_period_end?: string | null;
  cancellation_requested_at?: string | null;
  cancellation_effective_at?: string | null;
};

type RazorpayCheckoutOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  handler: (result: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) => void | Promise<void>;
  modal?: { ondismiss?: () => void };
  theme?: { color?: string };
};

type RazorpayInstance = { open: () => void };
type CheckoutModalLifecycle = 'idle' | 'opening' | 'open' | 'payment-pending' | 'completed' | 'dismissed';
type RazorpayConstructor = new (options: RazorpayCheckoutOptions) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let razorpayLoader: Promise<void> | undefined;

function loadRazorpayCheckout(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Checkout is available only in a browser.'));
  if (window.Razorpay) return Promise.resolve();
  if (razorpayLoader) return razorpayLoader;

  razorpayLoader = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.setAttribute('fetchpriority', 'high');

    const timeout = window.setTimeout(() => {
      script.remove();
      razorpayLoader = undefined;
      reject(new Error('Razorpay Checkout did not load. Check your connection and retry.'));
    }, 15000);

    script.onload = () => {
      window.clearTimeout(timeout);
      if (window.Razorpay) resolve();
      else {
        razorpayLoader = undefined;
        reject(new Error('Razorpay Checkout loaded without its checkout client.'));
      }
    };

    script.onerror = () => {
      window.clearTimeout(timeout);
      script.remove();
      razorpayLoader = undefined;
      reject(new Error('Razorpay Checkout is unavailable. Please retry.'));
    };

    document.head.appendChild(script);
  });

  return razorpayLoader;
}

/** Warm the hosted Checkout SDK after the customer selects a plan and opens billing. */
export function warmRazorpayCheckout(): void {
  if (typeof window === 'undefined') return;
  if (!document.head.querySelector('link[rel="preconnect"][href="https://checkout.razorpay.com"]')) {
    const preconnect = document.createElement('link');
    preconnect.rel = 'preconnect';
    preconnect.href = 'https://checkout.razorpay.com';
    preconnect.crossOrigin = 'anonymous';
    document.head.appendChild(preconnect);
  }
  void loadRazorpayCheckout().catch(() => undefined);
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(date);
}

function formatBillingPeriod(period: string): string {
  if (period === 'annual') return 'Annual';
  if (period === 'days_30') return 'Monthly (30-day term)';
  if (period === 'trial') return 'Trial';
  return period.replaceAll('_', ' ');
}

function formatTermDuration(term: BillingTerm): string {
  if (!term.starts_at || !term.ends_at) return 'Not available';
  const start = new Date(term.starts_at).getTime();
  const end = new Date(term.ends_at).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 'Not available';
  const days = Math.round((end - start) / 86_400_000);
  return `${days} calendar days`;
}

function humanizeEntitlementId(value: string): string {
  return value.replaceAll(/[-_]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}

function isIncludedEntitlement(value: boolean | string): boolean {
  return value === true || value === 'included';
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  return fallback;
}

export type CheckoutActiveSubscription = {
  id: string | null;
  plan_key: PricingPlanId;
  plan_name: string;
  billing_period: 'trial' | 'days_30' | 'annual';
  starts_at: string | null;
  ends_at: string | null;
  remaining_days: number | null;
};

export type CheckoutErrorDetails = {
  code: string;
  message: string;
  retryable: boolean;
  requestId: string | null;
  providerRequestId: string | null;
  orderId: string | null;
  subscriptionOrderId: string | null;
  orderStatus: string | null;
  referenceId: string | null;
  referenceLabel: string | null;
  requestedPlan: PricingPlanId | null;
  requestedPeriod: 'days_30' | 'annual' | null;
  activeSubscription: CheckoutActiveSubscription | null;
};

async function getCheckoutErrorDetails(error: unknown, fallback: string): Promise<CheckoutErrorDetails> {
  const response = error && typeof error === 'object' && 'context' in error ? error.context : null;
  const httpResponse = response instanceof Response ? response : null;
  const body: unknown = httpResponse ? await httpResponse.clone().json().catch(() => null) : null;
  const details = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  const code = typeof details.error === 'string' ? details.error : '';
  const providerCode = typeof details.provider_code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(details.provider_code)
    ? details.provider_code
    : '';
  const providerStatus = Number.isInteger(details.provider_status) ? Number(details.provider_status) : null;
  const validReference = (value: unknown): string | null =>
    typeof value === 'string' && /^[A-Za-z0-9._:-]{6,100}$/.test(value) ? value : null;
  const requestId = validReference(details.request_id ?? httpResponse?.headers.get('x-request-id'));
  const providerRequestId = validReference(details.provider_request_id);
  const orderId = typeof details.order_id === 'string' && /^order_[A-Za-z0-9]+$/.test(details.order_id)
    ? details.order_id
    : null;
  const subscriptionOrderId = typeof details.subscription_order_id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(details.subscription_order_id)
    ? details.subscription_order_id
    : null;
  const orderStatus = typeof details.order_status === 'string' && /^[a-z_]{2,32}$/i.test(details.order_status)
    ? details.order_status
    : null;
  const validPlan = (value: unknown): value is PricingPlanId =>
    typeof value === 'string' && ['lite', 'grow', 'standard', 'premium'].includes(value);
  const requestedPlan = validPlan(details.requested_plan) ? details.requested_plan : null;
  const requestedPeriod = details.requested_period === 'annual' || details.requested_period === 'days_30'
    ? details.requested_period
    : null;
  const activeValue = details.active_subscription && typeof details.active_subscription === 'object'
    ? details.active_subscription as Record<string, unknown>
    : null;
  const activeSubscription: CheckoutActiveSubscription | null = activeValue &&
      validPlan(activeValue.plan_key) &&
      (activeValue.billing_period === 'trial' || activeValue.billing_period === 'days_30' || activeValue.billing_period === 'annual')
    ? {
      id: typeof activeValue.id === 'string' ? activeValue.id : null,
      plan_key: activeValue.plan_key,
      plan_name: typeof activeValue.plan_name === 'string'
        ? activeValue.plan_name
        : PRICING_PLANS.find(plan => plan.id === activeValue.plan_key)?.name ?? activeValue.plan_key,
      billing_period: activeValue.billing_period,
      starts_at: typeof activeValue.starts_at === 'string' && Number.isFinite(Date.parse(activeValue.starts_at))
        ? activeValue.starts_at
        : null,
      ends_at: typeof activeValue.ends_at === 'string' && Number.isFinite(Date.parse(activeValue.ends_at))
        ? activeValue.ends_at
        : null,
      remaining_days: typeof activeValue.remaining_days === 'number' && Number.isFinite(activeValue.remaining_days)
        ? Math.max(0, Math.ceil(activeValue.remaining_days))
        : null,
    }
    : null;
  const referenceId = orderId ?? subscriptionOrderId ?? requestId;
  const referenceLabel = orderId
    ? 'Razorpay Order ID'
    : subscriptionOrderId
      ? 'Subscription Order ID'
      : requestId
        ? 'Request ID'
        : null;
  const status = httpResponse?.status ?? null;
  const providerReason = providerStatus !== null
    ? `Razorpay returned HTTP ${providerStatus}${providerCode ? ` (${providerCode})` : ''}.`
    : providerCode ? `Razorpay returned ${providerCode}.` : '';

  let message: string;
  switch (code) {
    case 'GATEWAY_NOT_CONFIGURED':
    case 'CHECKOUT_DISABLED':
      message = 'Razorpay checkout is unavailable. Please contact Nexora support.';
      break;
    case 'PRODUCTION_REQUIRES_LIVE_RAZORPAY':
      message = 'The production checkout gateway mode is missing or unsupported. Ask Nexora support to verify the configured Razorpay credentials.';
      break;
    case 'TEST_CHECKOUT_PREVIEW_ORIGIN_REQUIRED':
      message = 'Razorpay Test checkout is available only from the approved NEXORA production site or StudioFlow preview.';
      break;
    case 'WORKSPACE_ACCESS_DENIED':
      message = 'Sign in with a salon owner account to open checkout.';
      break;
    case 'ACTIVE_SUBSCRIPTION_LOCKED':
      message = typeof details.message === 'string' && details.message.length <= 1400
        ? details.message
        : 'Your current plan is active. It will continue until expiry. A different plan is not queued or activated automatically; choose and pay for it after the current plan expires.';
      break;
    case 'ACTIVE_SUBSCRIPTION_STATUS_UNAVAILABLE':
      message = 'Your active subscription could not be verified. Refresh the page before trying checkout again.';
      break;
    case 'ORDER_ALREADY_PROCESSED':
      message = typeof details.message === 'string' && details.message.length <= 900
        ? details.message
        : 'This payment order has already been processed or is no longer open. Please do not pay again using this same order. Check your active plan and billing history first.';
      break;
    case 'ORDER_RECONCILIATION_REQUIRED':
    case 'ORDER_CLAIM_FAILED':
      message = 'The payment order is still being checked. Please wait and check your billing history before trying another payment.';
      break;
    case 'ORDER_CREATION_FAILED':
      message = `The Razorpay order could not be created${details.code ? ` (database code ${String(details.code).slice(0, 24)})` : ''}.`;
      break;
    case 'RAZORPAY_PROVIDER_REJECTED':
      message = `Razorpay Orders API rejected the request. ${providerReason || 'Provider error details were not returned.'}`;
      break;
    case 'INVALID_PAYMENT_SIGNATURE':
      message = 'Razorpay payment verification failed. Contact support before paying again.';
      break;
    default:
      message = status === 401
        ? 'Your salon owner session expired. Sign in again to continue checkout.'
        : getErrorMessage(error, fallback);
  }

  const retryableCodes = new Set([
    'ORDER_CREATION_FAILED',
    'ORDER_CLAIM_FAILED',
    'ORDER_RECONCILIATION_REQUIRED',
    'RAZORPAY_PROVIDER_REJECTED',
    'SUBSCRIPTION_OPERATION_FAILED',
  ]);
  const retryable = ['PRODUCTION_REQUIRES_LIVE_RAZORPAY', 'ACTIVE_SUBSCRIPTION_LOCKED', 'ORDER_ALREADY_PROCESSED'].includes(code)
    ? false
    : (status !== null && (status >= 500 || status === 408 || status === 409 || status === 429)) ||
      retryableCodes.has(code) ||
      (!httpResponse && (error instanceof TypeError || (error instanceof Error && /timeout|did not load|unavailable|network/i.test(error.message))));
  return {
    code,
    message,
    retryable,
    requestId,
    providerRequestId,
    orderId,
    subscriptionOrderId,
    orderStatus,
    referenceId,
    referenceLabel,
    requestedPlan,
    requestedPeriod,
    activeSubscription,
  };
}

export function CheckoutIssueNotice({
  issue,
  actionLabel,
  onAction,
}: {
  issue: CheckoutErrorDetails;
  actionLabel: string;
  onAction: () => void;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'unavailable'>('idle');
  const activeLock = issue.code === 'ACTIVE_SUBSCRIPTION_LOCKED';
  const processedOrder = issue.code === 'ORDER_ALREADY_PROCESSED';
  const active = issue.activeSubscription;
  const copyReference = async () => {
    if (!issue.referenceId) return;
    try {
      await navigator.clipboard.writeText(issue.referenceId);
      setCopyState('copied');
    } catch {
      setCopyState('unavailable');
    }
  };

  return (
    <section
      className={`nx-checkout-issue ${activeLock ? 'nx-checkout-issue--active' : processedOrder ? 'nx-checkout-issue--processed' : ''}`}
      role="alert"
      aria-live="assertive"
    >
      <h3>{activeLock
        ? 'Your current plan is still active'
        : processedOrder
          ? 'This payment order has already been processed'
          : 'Checkout needs your attention'}</h3>
      <p>{issue.message}</p>

      {activeLock && active ? (
        <>
          <dl className="nx-checkout-issue__details">
            <div><dt>Active plan</dt><dd>{active.plan_name} · {active.billing_period === 'annual' ? 'Yearly' : active.billing_period === 'days_30' ? 'Monthly' : 'Trial'}</dd></div>
            <div><dt>Started on</dt><dd>{formatDate(active.starts_at)}</dd></div>
            <div><dt>Valid until</dt><dd>{formatDate(active.ends_at)}</dd></div>
            <div><dt>Remaining days</dt><dd>{active.remaining_days === null
              ? active.ends_at ? 'Date unavailable' : 'No expiry date'
              : active.remaining_days === 1 ? '1 day remaining' : `${active.remaining_days} days remaining`}</dd></div>
            {issue.requestedPlan ? <div><dt>You selected</dt><dd>{PRICING_PLANS.find(plan => plan.id === issue.requestedPlan)?.name ?? issue.requestedPlan} · {issue.requestedPeriod === 'annual' ? 'Yearly' : 'Monthly'}</dd></div> : null}
          </dl>
          <div className="nx-checkout-issue__rules">
            <strong>What happens next?</strong>
            <p>No new payment was taken for this plan selection. Your current plan remains active until its expiry date.</p>
            <p>The different plan is <strong>not queued</strong> and will <strong>not activate automatically</strong>. Nexora does not apply an immediate mid-cycle upgrade. Unused days are not credited towards a different plan. After expiry, choose a plan and pay for it; it starts after payment is verified.</p>
          </div>
        </>
      ) : null}

      {processedOrder ? (
        <div className="nx-checkout-issue__warning">
          <strong>Please do not pay again using this same order.</strong>
          <p>This is an already processed or closed order, not a plan-change request. Check the active plan and payment history first.</p>
          {issue.orderStatus ? <p>Order status: <strong>{issue.orderStatus.replaceAll('_', ' ')}</strong>.</p> : null}
        </div>
      ) : null}

      {issue.referenceId ? (
        <div className="nx-checkout-issue__reference">
          <div>
            <span>{issue.referenceLabel ?? 'Reference ID'}</span>
            <code>{issue.referenceId}</code>
          </div>
          <button type="button" className="secondary-action" onClick={() => void copyReference()}>
            {copyState === 'copied' ? 'Copied' : copyState === 'unavailable' ? 'Copy unavailable' : 'Copy ID'}
          </button>
        </div>
      ) : null}
      {issue.requestId && issue.requestId !== issue.referenceId ? (
        <p className="nx-checkout-issue__request">Support Request ID: <code>{issue.requestId}</code></p>
      ) : null}
      {issue.providerRequestId ? (
        <p className="nx-checkout-issue__request">Razorpay reference: <code>{issue.providerRequestId}</code></p>
      ) : null}
      <div className="nx-checkout-issue__actions">
        <button type="button" className="secondary-action" onClick={onAction}>{actionLabel}</button>
      </div>
    </section>
  );
}

/**
 * Owner billing reads are provided by studioflow_owner_billing(), which checks
 * auth.uid() and the existing studioflow_is_salon_owner() authorization RPC.
 * The browser never reads commercial tables or chooses a price for an order.
 */
export function OwnerPlanBilling({
  planId,
  interval,
  onBack,
  onRequireSignIn = () => {},
  autoStartCheckout = false,
  historyOnly = false,
  showPostPaymentConfirmation = false,
  onSubscriptionActivated = () => {},
  onDismissConfirmation = () => {},
  onCheckoutEnded = () => {},
}: {
  planId: PricingPlanId;
  interval: BillingInterval;
  onBack: () => void;
  onRequireSignIn?: () => void;
  autoStartCheckout?: boolean;
  historyOnly?: boolean;
  showPostPaymentConfirmation?: boolean;
  onSubscriptionActivated?: () => void;
  onDismissConfirmation?: () => void;
  onCheckoutEnded?: (message?: string, issue?: CheckoutErrorDetails | null) => void;
}) {
  const selectedPlan = PRICING_PLANS.find(plan => plan.id === planId);
  const selectedTotal = PLAN_PRICE_PAISE[planId][interval];
  const [snapshot, setSnapshot] = useState<OwnerBillingSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [billingError, setBillingError] = useState('');
  const [gateway, setGateway] = useState<GatewayState>({
    checked: false,
    configured: false,
    webhookConfigured: false,
    databaseSafe: false,
    checkoutEnabled: false,
    mode: 'unavailable',
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');
  const [legalName, setLegalName] = useState('');
  const [gstin, setGstin] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [activatingTrial, setActivatingTrial] = useState(false);
  const [trialMessage, setTrialMessage] = useState('');
  const [checkoutPlan, setCheckoutPlan] = useState<PricingPlanId | null>(null);
  const [checkoutMessage, setCheckoutMessage] = useState('');
  const [checkoutIssue, setCheckoutIssue] = useState<CheckoutErrorDetails | null>(null);
  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const value = new URLSearchParams(window.location.search).get("subscription_payment_id");
    return value && PAYMENT_REFERENCE.test(value) ? value : null;
  });
  const [paymentReceipt, setPaymentReceipt] = useState<PaymentReceiptContext | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  const [testReceipt, setTestReceipt] = useState<TestPaymentReceipt | null>(null);
  const [testReceiptHistory, setTestReceiptHistory] = useState<TestPaymentReceipt[] | null>(null);
  const [testReceiptHistoryLoading, setTestReceiptHistoryLoading] = useState(false);
  const [testReceiptHistoryError, setTestReceiptHistoryError] = useState('');
  const [historyDownload, setHistoryDownload] = useState<string | null>(null);
  const [historyReceiptError, setHistoryReceiptError] = useState('');
  const [receiptOwnerId, setReceiptOwnerId] = useState<string | null>(null);
  const [receiptCustomer, setReceiptCustomer] = useState<{name:string; email:string; mobile:string; workspace:string} | null>(null);
  useEffect(() => {
    if (!receiptOwnerId || (!showPostPaymentConfirmation && !testReceipt)) return;
    let active = true;
    void (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.id !== receiptOwnerId || !active) return;
      const { data: profile } = await supabase.from('profiles').select('full_name,salon_name').eq('id',user.id).maybeSingle();
      if (active) setReceiptCustomer({
        name: String(profile?.full_name || user.user_metadata?.full_name || ''),
        email: user.email || '',
        mobile: String(user.phone || user.user_metadata?.whatsapp_number || user.user_metadata?.phone || ''),
        workspace: String(profile?.salon_name || user.user_metadata?.salon_name || ''),
      });
    })().catch(() => { if (active) setReceiptCustomer(null); });
    return () => { active = false; };
  }, [receiptOwnerId, showPostPaymentConfirmation, testReceipt]);
  const [recurringCheckoutEnabled, setRecurringCheckoutEnabled] = useState(false);
  const [recurringConsent, setRecurringConsent] = useState(false);
  const [recurringBusy, setRecurringBusy] = useState(false);
  const [recurringMessage, setRecurringMessage] = useState('');
  const [recurringError, setRecurringError] = useState('');
  const [recurringAuthorizationUrl, setRecurringAuthorizationUrl] = useState('');
  const [recurringStatus, setRecurringStatus] = useState<RecurringSubscriptionStatus | null>(null);
  const recurringRequestKey = useRef<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelMessage, setCancelMessage] = useState('');
  const [documentMessage, setDocumentMessage] = useState('');
  const checkoutRequestKey = useRef<string | null>(null);
  const checkoutOwnerIdRef = useRef<string | null>(null);
  const checkoutModalLifecycleRef = useRef<CheckoutModalLifecycle>('idle');
  const attemptedDirectCheckout = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const refresh = useCallback(() => setRefreshKey(value => value + 1), []);

  useEffect(() => {
    if (!historyOnly) warmRazorpayCheckout();
  }, [historyOnly]);

  const loadBilling = useCallback(async () => {
    setLoading(true);
    setBillingError('');

    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session?.user) {
      checkoutOwnerIdRef.current = null;
      setReceiptOwnerId(null);
      setSnapshot(null);
      setBillingError('Sign in with the salon owner account to view billing.');
      setLoading(false);
      if (autoStartCheckout) onRequireSignIn();
      return;
    }

    const ownerId = sessionData.session.user.id;
    checkoutOwnerIdRef.current = ownerId;
    setReceiptOwnerId(ownerId);

    // The direct path skips the separate status Edge Function call. create_order
    // performs authoritative owner, mode, readiness, price and idempotency checks.
    if (autoStartCheckout && !showPostPaymentConfirmation) {
      setSnapshot(null);
      setLoading(false);
      return;
    }

    const [billingResult, gatewayResult] = await Promise.all([
      supabase.rpc('studioflow_owner_billing'),
      showPostPaymentConfirmation || historyOnly
        ? Promise.resolve(null)
        : supabase.functions.invoke('studioflow-subscriptions', {
          body: { action: 'status' },
        }),
    ]);

    if (checkoutOwnerIdRef.current !== ownerId) return;
    if (billingResult.error || !billingResult.data || typeof billingResult.data !== 'object') {
      setSnapshot(null);
      setBillingError(
        billingResult.error?.message === 'WORKSPACE_ACCESS_DENIED'
          ? 'Only the salon owner can manage this subscription.'
          : getErrorMessage(billingResult.error, 'Could not load your billing information. Please retry.'),
      );
    } else {
      const next = billingResult.data as OwnerBillingSnapshot;
      setSnapshot(next);
      setLegalName(next.billing_profile?.legal_name ?? '');
      setGstin(next.billing_profile?.gstin ?? '');
      setBillingAddress(next.billing_profile?.billing_address ?? '');
      setStateCode(next.billing_profile?.state_code ?? '');
      setPostalCode(next.billing_profile?.postal_code ?? '');
    }

    // Confirmation polling uses only the authenticated billing snapshot.
    if (!gatewayResult) {
      setLoading(false);
      return;
    }
    if (gatewayResult.error || !gatewayResult.data?.success) {
      setGateway({
        checked: true,
        configured: false,
        webhookConfigured: false,
        databaseSafe: false,
        checkoutEnabled: false,
        mode: 'unavailable',
        error: getErrorMessage(gatewayResult.error, gatewayResult.data?.error || 'Subscription checkout service is unavailable.'),
      });
    } else {
      const data = gatewayResult.data;
      setGateway({
        checked: true,
        configured: data.gateway_configured === true || data.configured === true,
        webhookConfigured: data.webhook_configured === true,
        databaseSafe: data.database_safe === true,
        checkoutEnabled: data.checkout_enabled === true,
        mode: String(data.mode ?? 'unconfigured'),
      });
    }

    setLoading(false);
  }, [autoStartCheckout, historyOnly, onRequireSignIn, showPostPaymentConfirmation]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await loadBilling();
    };

    void run();

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextOwner = session?.user?.id ?? null;
      if (nextOwner !== checkoutOwnerIdRef.current) {
        setSnapshot(null);
        setTestReceipt(null);
        setTestReceiptHistory(null);
        setTestReceiptHistoryError('');
        setTestReceiptHistoryLoading(false);
        setHistoryDownload(null);
        setHistoryReceiptError('');
        setPaymentReceipt(null);
        setReceiptCustomer(null);
        setReceiptOwnerId(nextOwner);
      }
      checkoutOwnerIdRef.current = nextOwner;
      // Schedule after Supabase finishes its internal auth state update.
      window.setTimeout(() => {
        if (active) void loadBilling();
      }, 0);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [loadBilling, refreshKey]);

  const refreshRecurringStatus = useCallback(async (isCurrent: () => boolean = () => true) => {
    const requestKey = recurringRequestKey.current;
    const { data, error } = await supabase.functions.invoke('studioflow-subscriptions', {
      body: { action: 'recurring_status', request_key: requestKey },
    });
    if (!isCurrent() || recurringRequestKey.current !== requestKey) return;
    if (error || !data?.success) {
      setRecurringError(getErrorMessage(error, data?.error || 'Recurring subscription status is unavailable.'));
      return;
    }
    const subscription: RecurringSubscriptionStatus | null = data.subscription ?? null;
    setRecurringError('');
    setRecurringStatus(subscription);
    setRecurringAuthorizationUrl(subscription?.authorization_url ?? '');
    if (subscription?.provider_subscription_id || data.creation_failed_for_request === true) {
      recurringRequestKey.current = null;
    }
  }, []);

  useEffect(() => {
    if (!gateway.checked || gateway.mode !== 'test' || !gateway.databaseSafe || showPostPaymentConfirmation) {
      setRecurringCheckoutEnabled(false);
      setRecurringStatus(null);
      setRecurringAuthorizationUrl('');
      return;
    }
    let active = true;
    void (async () => {
      const { data: catalog, error: catalogError } = await supabase.functions.invoke('studioflow-subscriptions', {
        body: { action: 'recurring_catalog' },
      });
      if (!active) return;
      setRecurringCheckoutEnabled(!catalogError && catalog?.recurring_checkout_enabled === true && catalog?.mode === 'test');
      if (catalogError) setRecurringError(getErrorMessage(catalogError, 'Recurring Test Mode is unavailable.'));
      await refreshRecurringStatus(() => active);
    })();
    return () => { active = false; };
  }, [gateway.checked, gateway.databaseSafe, gateway.mode, showPostPaymentConfirmation, refreshKey, refreshRecurringStatus]);

  const currentTerm = snapshot?.current_term ?? null;
  const currentPlan = PRICING_PLANS.find(plan => plan.id === currentTerm?.plan_key);
  const selectedRecurringPlan = getRecurringPlan(planId, interval);
  const paymentHistory = snapshot?.payments ?? [];
  const checkoutReady = gateway.checkoutEnabled && gateway.databaseSafe && gateway.configured;
  const activeTermRemainingDays = currentTerm?.ends_at
    ? Number.isFinite(Date.parse(currentTerm.ends_at))
      ? Math.max(0, Math.ceil((Date.parse(currentTerm.ends_at) - Date.now()) / 86_400_000))
      : null
    : null;
  const activeTermIsCurrent = Boolean(
    currentTerm &&
    ['active', 'trial'].includes(snapshot?.status ?? '') &&
    (!currentTerm.ends_at || (Number.isFinite(Date.parse(currentTerm.ends_at)) && Date.parse(currentTerm.ends_at) > Date.now())),
  );
  const openCheckoutIssueContext = () => {
    const targetId = checkoutIssue?.code === 'ACTIVE_SUBSCRIPTION_LOCKED'
      ? 'active-plan-details'
      : 'billing-history';
    const target = document.getElementById(targetId);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (target instanceof HTMLElement) target.focus({ preventScroll: true });
  };
  const subscriptionHistory = snapshot?.history ?? [];

  const entitlements = useMemo(() => {
    const features = snapshot?.entitlements?.features ?? {};
    const catalogue = new Map(FEATURE_CATEGORIES.flatMap(category => category.items).map(item => [item.id, item] as const));
    return Object.entries(features)
      .map(([id, value]) => {
        const item = catalogue.get(id);
        return {
          id,
          label: item?.label ?? humanizeEntitlementId(id),
          description: item?.description ?? 'Included capability returned by the active server-side plan definition.',
          included: isIncludedEntitlement(value),
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [snapshot?.entitlements]);

  const entitlementLimits = useMemo(() => Object.entries(snapshot?.entitlements?.limits ?? {})
    .map(([id, limit]) => ({
      id,
      label: humanizeEntitlementId(id),
      configured: limit.configured !== false,
      maximum: limit.maximum,
      unit: typeof limit.unit === 'string' ? limit.unit : id === 'active_staff' ? 'seats' : '',
      period: typeof limit.period === 'string' ? limit.period : '',
      used: typeof limit.used === 'number' ? limit.used : null,
    }))
    .sort((a, b) => a.label.localeCompare(b.label)), [snapshot?.entitlements]);

  const expectedBillingPeriod = interval === 'annual' ? 'annual' : 'days_30';
  const confirmedTerm = showPostPaymentConfirmation &&
    snapshot?.status === 'active' &&
    currentTerm?.plan_key === planId &&
    currentTerm?.billing_period === expectedBillingPeriod
      ? currentTerm
      : null;

  const matchingCaptures = confirmedTerm
    ? paymentHistory.filter(payment => payment.workspace_term_id === confirmedTerm.id &&
        payment.provider === 'razorpay' && payment.entry_kind === 'capture' &&
        PAYMENT_REFERENCE.test(payment.provider_reference))
    : [];
  const confirmationPaymentId = receiptPaymentId ?? (matchingCaptures.length === 1
    ? matchingCaptures[0].provider_reference
    : null);

  useEffect(() => {
    setPaymentReceipt(null);
    setReceiptError('');
    setReceiptLoading(Boolean(receiptOwnerId && showPostPaymentConfirmation && confirmationPaymentId));
    if (!receiptOwnerId || !showPostPaymentConfirmation || !confirmationPaymentId) return;
    let active = true;
    void fetchPaymentReceipt(confirmationPaymentId)
      .then(receipt => { if (active && checkoutOwnerIdRef.current === receiptOwnerId) setPaymentReceipt(receipt); })
      .catch(error => { if (active) setReceiptError(getErrorMessage(error, 'Receipt lookup failed.')); })
      .finally(() => { if (active) setReceiptLoading(false); });
    return () => { active = false; };
  }, [confirmationPaymentId, receiptOwnerId, refreshKey, showPostPaymentConfirmation]);

  const loadTestReceiptHistory = async () => {
    const ownerId = checkoutOwnerIdRef.current;
    if (!ownerId) return;
    const isCurrentOwner = () => checkoutOwnerIdRef.current === ownerId;
    setTestReceiptHistoryLoading(true);
    setTestReceiptHistoryError('');
    try {
      const receipts = await fetchTestReceipts();
      if (isCurrentOwner()) setTestReceiptHistory(receipts);
    } catch (error) {
      if (isCurrentOwner()) setTestReceiptHistoryError(getErrorMessage(error, 'Test payment receipts could not be loaded.'));
    } finally {
      if (isCurrentOwner()) setTestReceiptHistoryLoading(false);
    }
  };

  const downloadHistoryReceipt = async (paymentId: string) => {
    const ownerId = checkoutOwnerIdRef.current;
    if (!ownerId) return;
    const isCurrentOwner = () => checkoutOwnerIdRef.current === ownerId;
    setHistoryDownload(paymentId);
    setHistoryReceiptError('');
    try {
      const receipt = await fetchPaymentReceipt(paymentId);
      if (isCurrentOwner()) downloadSubscriptionReceipt(receipt, 'live');
    } catch (error) {
      if (isCurrentOwner()) setHistoryReceiptError(getErrorMessage(error, 'Payment receipt download failed.'));
    } finally {
      if (isCurrentOwner()) setHistoryDownload(null);
    }
  };

  // Auto-poll the billing state while the post-payment confirmation is shown but
  // the active term is not yet confirmed (webhook/status reconciliation lag).
  // Bounded to ~30s (3s × 10) and fully cleaned up on unmount or once confirmed.
  useEffect(() => {
    if (!showPostPaymentConfirmation || confirmedTerm) return;
    let attempts = 0;
    const MAX_ATTEMPTS = 10;
    const id = window.setInterval(() => {
      attempts += 1;
      refresh();
      if (attempts >= MAX_ATTEMPTS) window.clearInterval(id);
    }, 3000);
    return () => window.clearInterval(id);
  }, [showPostPaymentConfirmation, confirmedTerm, refresh]);

  const saveBillingProfile = async () => {
    setSavingProfile(true);
    setProfileMessage('');
    const { error } = await supabase.rpc('studioflow_save_billing_profile', {
      p_legal_name: legalName.trim(),
      p_gstin: gstin.trim() || null,
      p_billing_address: billingAddress.trim(),
      p_state_code: stateCode.trim(),
      p_postal_code: postalCode.trim(),
    });
    setSavingProfile(false);

    if (error) {
      setProfileMessage(getErrorMessage(error, 'Could not save the billing profile.'));
      return;
    }

    setProfileMessage('Billing details saved.');
    refresh();
  };

  const activateTrial = async () => {
    setActivatingTrial(true);
    setTrialMessage('');

    const { data, error } = await supabase.rpc('studioflow_activate_trial', {
      p_plan: TRIAL_POLICY.planId,
    });

    setActivatingTrial(false);
    if (error || !data) {
      setTrialMessage(getErrorMessage(error, 'Trial could not be activated. Check eligibility and try again.'));
      return;
    }

    setTrialMessage('Your 14-day trial is active. No card is stored and no automatic payment will be taken.');
    refresh();
  };

  const startCheckout = useCallback(async (plan: PricingPlanId) => {
    checkoutModalLifecycleRef.current = 'idle';
    setCheckoutMessage('');
    setCheckoutIssue(null);
    // The server chooses the authoritative gateway mode. Test payments are
    // recorded only in the isolated test ledger and never activate live access.
    if (!autoStartCheckout && gateway.mode !== 'test' && gateway.mode !== 'live') {
      setCheckoutMessage(gateway.error || 'Razorpay checkout is not configured. Please retry later.');
      return;
    }
    if (!autoStartCheckout && !checkoutReady) {
      setCheckoutMessage(gateway.error || 'Razorpay checkout is not ready. Please retry.');
      return;
    }

    setCheckoutPlan(plan);
    setCheckoutMessage('');

    try {
      let ownerId = checkoutOwnerIdRef.current;
      if (!ownerId) {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session) {
          setCheckoutPlan(null);
          setCheckoutMessage('Sign in with the salon owner account to continue checkout.');
          onRequireSignIn();
          return;
        }
        ownerId = session.user.id;
        checkoutOwnerIdRef.current = ownerId;
      }
      const period = interval === 'annual' ? 'annual' : 'days_30';
      const storageKey = `nexora:subscription-order:${ownerId}:${plan}:${period}`;
      let savedRequestKey: string | null = null;
      try { savedRequestKey = sessionStorage.getItem(storageKey); } catch { /* In-memory retries still work. */ }
      const requestKey = checkoutRequestKey.current ?? savedRequestKey ?? crypto.randomUUID();
      checkoutRequestKey.current = requestKey;
      try { sessionStorage.setItem(storageKey, requestKey); } catch { /* In-memory retries still work. */ }
      // Start the hosted SDK and server-priced order request together.
      let sdkLoadError: unknown = null;
      const sdkReady = loadRazorpayCheckout().then(
        () => true,
        error => {
          sdkLoadError = error;
          return false;
        },
      );
      const { data: order, error } = await supabase.functions.invoke('studioflow-subscriptions', {
        body: {
          action: 'create_order',
          plan,
          period,
          request_key: requestKey,
        },
      });

      if (error || !order?.success || !order.order_id || !order.key_id) {
        const details = await getCheckoutErrorDetails(
          error || new Error(order?.error || 'Subscription order could not be created.'),
          'Subscription order could not be created. Please retry.',
        );
        setCheckoutIssue(details);
        setCheckoutMessage(details.message);
        setCheckoutPlan(null);
        if (autoStartCheckout) onCheckoutEnded(details.message, details);
        return;
      }
      if (!(await sdkReady)) {
        throw sdkLoadError instanceof Error
          ? sdkLoadError
          : new Error('Razorpay Checkout could not be loaded. Please retry.');
      }
      const checkoutMode = String(order.mode ?? '').trim().toLowerCase();
      if (checkoutMode !== 'test' && checkoutMode !== 'live') {
        throw new Error('The server returned an unsupported Razorpay payment mode.');
      }
      const requiredKeyPrefix = checkoutMode === 'live' ? 'rzp_live_' : 'rzp_test_';
      if (!String(order.key_id).startsWith(requiredKeyPrefix)) {
        throw new Error('Razorpay key ID does not match the server-selected payment mode.');
      }
      if (Number(order.amount) !== selectedTotal || order.currency !== 'INR') {
        throw new Error('Checkout price does not match the selected plan. Please contact support.');
      }

      const Checkout = window.Razorpay;
      if (!Checkout) throw new Error('Razorpay Checkout is unavailable. Please retry.');

      const checkout = new Checkout({
        key: order.key_id,
        order_id: order.order_id,
        amount: Number(order.amount),
        currency: String(order.currency ?? 'INR'),
        name: 'NEXORA SalonOS',
        description: `${plan.toUpperCase()} ${period === 'annual' ? 'yearly' : 'monthly'} subscription${checkoutMode === 'test' ? ' (Test Mode)' : ''}`,
        handler: async result => {
          // Payment verification takes precedence over any later SDK dismiss event.
          checkoutModalLifecycleRef.current = 'payment-pending';
          setCheckoutMessage(checkoutMode === 'test'
            ? 'Verifying Razorpay Test payment…'
            : 'Verifying payment and checking subscription activation…');
          if (checkoutMode !== 'test') {
            // Persist intent before verification so a reload can recover while a
            // server webhook/status reconciliation is still completing.
            saveSubscriptionConfirmation({
              planId: plan,
              billingInterval: interval,
              savedAt: Date.now(),
            });
            const confirmationUrl = new URL(window.location.href);
            confirmationUrl.searchParams.set('subscription_confirmed', '1');
            confirmationUrl.searchParams.set('confirmed_plan', plan);
            confirmationUrl.searchParams.set('billing_interval', interval);
            if (PAYMENT_REFERENCE.test(result.razorpay_payment_id)) {
              setReceiptPaymentId(result.razorpay_payment_id);
              confirmationUrl.searchParams.set('subscription_payment_id', result.razorpay_payment_id);
            }
            window.history.replaceState(
              window.history.state,
              '',
              `${confirmationUrl.pathname}${confirmationUrl.search}${confirmationUrl.hash}`,
            );
          }
          let verificationIssue: CheckoutErrorDetails | null = null;
          try {
            const { data: verified, error: verifyError } = await supabase.functions.invoke('studioflow-subscriptions', {
              body: {
                action: 'verify_payment',
                razorpay_order_id: result.razorpay_order_id,
                razorpay_payment_id: result.razorpay_payment_id,
                razorpay_signature: result.razorpay_signature,
              },
            });
            if (verifyError) {
              verificationIssue = await getCheckoutErrorDetails(
                verifyError,
                'Payment verification failed. Contact support before paying again.',
              );
              throw new Error(verificationIssue.message);
            }
            if (checkoutMode === 'test') {
              if (verified?.result?.test_payment_recorded !== true ||
                  verified?.result?.live_subscription_activated !== false ||
                  verified?.result?.live_invoice_issued !== false) {
                throw new Error(verified?.error || 'Sandbox payment was not recorded in the isolated test ledger.');
              }
              const receipt = verified.result.receipt ??
                (await fetchTestReceipts(result.razorpay_payment_id))[0];
              if (!receipt || receipt.payment_id !== result.razorpay_payment_id ||
                  !Number.isSafeInteger(receipt.amount_paise) || receipt.amount_paise <= 0 ||
                  receipt.currency !== 'INR') throw new Error('Verified test receipt is unavailable.');
              if (checkoutOwnerIdRef.current !== ownerId) return;
              setTestReceipt(receipt);
              setCheckoutMessage('');
            } else {
              if (verified?.result?.activation?.success !== true) throw new Error(verified?.error || 'Payment verification failed.');
              setCheckoutMessage('Payment verified. Loading your activated plan and benefits…');
              const verifiedPaymentId = typeof verified?.result?.payment_id === 'string'
                ? verified.result.payment_id
                : result.razorpay_payment_id;
              if (PAYMENT_REFERENCE.test(verifiedPaymentId)) {
                setReceiptPaymentId(verifiedPaymentId);
                const receiptUrl = new URL(window.location.href);
                receiptUrl.searchParams.set('subscription_payment_id', verifiedPaymentId);
                window.history.replaceState(
                  window.history.state,
                  '',
                  `${receiptUrl.pathname}${receiptUrl.search}${receiptUrl.hash}`,
                );
              }
              onSubscriptionActivated();
            }
            checkoutModalLifecycleRef.current = 'completed';
            checkoutRequestKey.current = null;
            try { sessionStorage.removeItem(storageKey); } catch { /* Storage may be unavailable. */ }
          } catch (error) {
            // A received payment may still need reconciliation. Never relabel it
            // as a dismissed modal or offer a duplicate checkout from this callback.
            checkoutModalLifecycleRef.current = 'payment-pending';
            const verificationMessage = `Payment received but verification is pending: ${getErrorMessage(error, 'Please retry verification or contact support.')}`;
            const preservedVerificationIssue = verificationIssue
              ? { ...verificationIssue, message: verificationMessage, retryable: false }
              : null;
            setCheckoutMessage(verificationMessage);
            if (preservedVerificationIssue) setCheckoutIssue(preservedVerificationIssue);
            if (checkoutMode !== 'test') {
              onSubscriptionActivated();
              if (preservedVerificationIssue) {
                onCheckoutEnded(verificationMessage, preservedVerificationIssue);
              }
            } else {
              onCheckoutEnded(verificationMessage, preservedVerificationIssue);
            }
          } finally {
            setCheckoutPlan(null);
          }
        },
        modal: {
          ondismiss: () => {
            // Razorpay may emit a dismiss after its payment callback. Only an
            // active, unpaid modal dismissal exits inline checkout.
            if (checkoutModalLifecycleRef.current !== 'open') return;
            checkoutModalLifecycleRef.current = 'dismissed';
            setCheckoutPlan(null);
            setCheckoutMessage('');
            onCheckoutEnded();
          },
        },
        theme: { color: '#db2777' },
      });

      // Treat the modal as active only after the SDK successfully returns from open().
      // Any synchronous dismiss emitted while the SDK is still initializing is ignored.
      checkoutModalLifecycleRef.current = 'opening';
      try {
        checkout.open();
        if (checkoutModalLifecycleRef.current === 'opening') {
          checkoutModalLifecycleRef.current = 'open';
        }
      } catch (error) {
        checkoutModalLifecycleRef.current = 'idle';
        throw error;
      }
    } catch (error) {
      const details = await getCheckoutErrorDetails(error, 'Checkout could not be started. Please retry.');
      setCheckoutIssue(details);
      setCheckoutMessage(details.message);
      setCheckoutPlan(null);
      if (autoStartCheckout) onCheckoutEnded(details.message, details);
    }
  }, [autoStartCheckout, checkoutReady, gateway.error, gateway.mode, interval, onCheckoutEnded, onRequireSignIn, onSubscriptionActivated, refresh, selectedTotal]);

  useEffect(() => {
    if (!autoStartCheckout || loading || attemptedDirectCheckout.current) return;

    attemptedDirectCheckout.current = true;
    // The create_order response is the authoritative server-side readiness gate.
    void startCheckout(planId);
  }, [autoStartCheckout, loading, planId, startCheckout]);

  const requestCancellation = async () => {
    if (!currentTerm?.id) return;
    setCancelBusy(true);
    setCancelMessage('');
    const { data, error } = await supabase.rpc('studioflow_request_subscription_cancellation', {
      p_term_id: currentTerm.id,
      p_reason: 'owner_request',
    });
    setCancelBusy(false);
    if (error || !data?.success) {
      setCancelMessage(getErrorMessage(error, data?.error || 'Cancellation could not be scheduled.'));
      return;
    }
    setCancelMessage(`Cancellation is scheduled for ${formatDate(data.effective_at)}. Your current access remains active until then; no automatic refund was requested.`);
    refresh();
  };

  const startRecurringCheckout = async () => {
    if (!recurringCheckoutEnabled || gateway.mode !== 'test' || !recurringConsent || recurringBusy) return;
    setRecurringBusy(true);
    setRecurringError('');
    setRecurringMessage('Persisting your mandate consent and preparing secure Razorpay Test authorization…');
    try {
      const requestKey = recurringRequestKey.current ?? crypto.randomUUID();
      recurringRequestKey.current = requestKey;
      const { data, error } = await supabase.functions.invoke('studioflow-subscriptions', {
        body: {
          action: 'create_recurring_subscription',
          plan: planId,
          interval: interval === 'annual' ? 'annual' : 'monthly',
          consent: true,
          request_key: requestKey,
        },
      });
      if (error || !data?.success || (data.status === 'created' && typeof data.authorization_url !== 'string')) {
        throw new Error(data?.error || getErrorMessage(error, 'Razorpay Test authorization could not be started.'));
      }
      setRecurringAuthorizationUrl(data.authorization_url ?? '');
      setRecurringMessage(data.authorization_url
        ? 'Test subscription created. Continue to Razorpay-hosted authorization. This is a Test Mode mandate.'
        : 'Existing Test subscription found. Check its current status below.');
      setRecurringConsent(false);
      await refreshRecurringStatus();
    } catch (error) {
      const message = getErrorMessage(error, 'Recurring authorization could not be started.');
      await refreshRecurringStatus();
      setRecurringError(message);
      setRecurringMessage(message.includes('RECONCILIATION')
        ? 'Creation is pending reconciliation. Do not retry yet; refresh status or contact support.'
        : 'No payment has been taken. Review the terms and retry when the Test Mode service is ready.');
    } finally {
      setRecurringBusy(false);
    }
  };

  const requestRecurringCancellation = async (abandonUnstarted = false) => {
    if (!recurringStatus?.consent_id || recurringBusy) return;
    setRecurringBusy(true);
    setRecurringError('');
    setRecurringMessage(abandonUnstarted
      ? 'Cancelling the unstarted Test authorization…'
      : 'Requesting cancellation at the end of the current paid period…');
    try {
      const { data, error } = await supabase.functions.invoke('studioflow-subscriptions', {
        body: {
          action: abandonUnstarted ? 'recurring_abandon_unstarted' : 'recurring_cancel_at_period_end',
          consent_id: recurringStatus.consent_id,
        },
      });
      if (error || !data?.success) {
        await refreshRecurringStatus();
        setRecurringError(getErrorMessage(error, data?.error || 'Cancellation could not be confirmed.'));
        setRecurringMessage('Check the updated subscription status before retrying.');
        return;
      }
      setRecurringAuthorizationUrl('');
      setRecurringStatus({ ...recurringStatus, ...data.cancellation, can_abandon: false });
      setRecurringMessage(abandonUnstarted
        ? 'Unstarted Test authorization cancelled. You can start a new one.'
        : `Cancellation is scheduled for ${formatDate(data.cancellation?.cancellation_effective_at)}. Paid access remains through that period.`);
      await refreshRecurringStatus();
    } finally {
      setRecurringBusy(false);
    }
  };

  const sharePaymentReceipt = () => {
    if (!paymentReceipt) return;
    const taxMessage = paymentReceipt.tax_invoice?.status === "issued"
      ? "Tax invoice issued separately: " + (paymentReceipt.tax_invoice.invoice_number || "recorded")
      : paymentReceipt.tax_invoice?.status === "not_issued"
        ? "No tax invoice was issued for this payment. This is a payment receipt, not a tax invoice."
        : "Tax invoice status could not be confirmed. This is a payment receipt, not a tax invoice.";
    const message = [
      "NEXORA SalonOS — Payment receipt",
      "Customer: " + (receiptCustomer?.name || "Not recorded"),
      "Payment: " + paymentReceipt.payment_id,
      "Razorpay order: " + paymentReceipt.order_id,
      "Amount: " + paymentReceipt.currency + " " + formatNexoraMoney(paymentReceipt.amount_paise / 100),
      "Paid at: " + formatDate(paymentReceipt.paid_at),
      "Plan: " + humanizeEntitlementId(paymentReceipt.plan_key),
      "Billing cycle: " + (paymentReceipt.billing_period === "annual" ? "Yearly" : "30 days"),
      "Validity: " + formatDate(paymentReceipt.starts_at) + " to " + formatDate(paymentReceipt.ends_at),
      taxMessage,
      "View receipt (sign-in required): " + window.location.href,
    ].join("\n");
    window.open("https://wa.me/?text=" + encodeURIComponent(message), "_blank", "noopener,noreferrer");
  };

  const receiptInvoice = paymentReceipt?.tax_invoice?.status === 'issued' && paymentReceipt.tax_invoice.invoice_number
    ? (snapshot?.invoices ?? []).find(invoice =>
        invoice.environment === 'live' &&
        invoice.invoice_number === paymentReceipt.tax_invoice.invoice_number &&
        invoice.pdf_available)
    : undefined;

  const printPaymentReceipt = () => {
    if (paymentReceipt) window.print();
  };

  const downloadDocument = async (kind: 'invoice' | 'credit_note', id: string) => {
    setDocumentMessage('');
    const { data, error } = await supabase.functions.invoke('studioflow-subscriptions', {
      body: {
        action: kind === 'invoice' ? 'download_invoice' : 'download_credit_note',
        document_id: id,
      },
    });
    if (error || typeof data?.signed_url !== 'string') {
      setDocumentMessage(getErrorMessage(error, data?.error || 'Document download is unavailable.'));
      return;
    }
    // Navigation is intentionally same-tab so browser popup blocking cannot interrupt the signed URL.
    window.location.assign(data.signed_url);
  };

  const billingHistory = (
      <section className="workspace-card" aria-label="Billing history">
        <h2>Billing history</h2>
        <h3>Subscription history</h3>
        {snapshot && subscriptionHistory.length === 0 && <p className="muted">No subscription terms are recorded yet.</p>}
        {subscriptionHistory.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="text-left p-2">Plan</th><th className="text-left p-2">Period</th><th className="text-left p-2">Start</th><th className="text-left p-2">End</th><th className="text-right p-2">Amount</th></tr></thead>
              <tbody>
                {subscriptionHistory.map((term, index) => (
                  <tr key={term.id ?? index} className="border-t">
                    <td className="p-2 capitalize">{term.plan_key}</td>
                    <td className="p-2">{term.billing_period === 'trial' ? 'Trial' : term.billing_period === 'annual' ? 'Yearly' : 'Monthly'}</td>
                    <td className="p-2">{formatDate(term.starts_at)}</td>
                    <td className="p-2">{formatDate(term.ends_at)}</td>
                    <td className="p-2 text-right">₹{formatNexoraMoney(Number(term.price_paise || 0) / 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3 className="mt-5">Verified payments</h3>
        {snapshot && paymentHistory.length === 0 && <p className="muted">No subscription payments are recorded yet.</p>}
        {paymentHistory.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="text-left p-2">Reference</th><th className="text-left p-2">Type</th><th className="text-left p-2">Verified</th><th className="text-right p-2">Amount</th><th className="p-2">Receipt</th></tr></thead>
              <tbody>
                {paymentHistory.map(payment => (
                  <tr key={payment.id} className="border-t">
                    <td className="p-2">{payment.provider_reference}</td>
                    <td className="p-2 capitalize">{payment.entry_kind}</td>
                    <td className="p-2">{formatDate(payment.verified_at)}</td>
                    <td className="p-2 text-right">₹{formatNexoraMoney(payment.amount_paise / 100)}</td>
                    <td className="p-2">{payment.provider === 'razorpay' && payment.entry_kind === 'capture' &&
                      PAYMENT_REFERENCE.test(payment.provider_reference) && (
                        <button type="button" className="secondary-action" disabled={historyDownload !== null}
                          onClick={() => void downloadHistoryReceipt(payment.provider_reference)}>
                          {historyDownload === payment.provider_reference ? 'Loading…' : 'Download receipt'}
                        </button>
                      )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {historyReceiptError && <p role="alert">{historyReceiptError}</p>}
        <h3 className="mt-5">Test payment receipts</h3>
        <button type="button" className="secondary-action" disabled={!snapshot || testReceiptHistoryLoading}
          onClick={() => void loadTestReceiptHistory()}>
          {testReceiptHistoryLoading ? 'Loading…' : 'Load Test receipts'}
        </button>
        {testReceiptHistoryError && <p role="alert">{testReceiptHistoryError}</p>}
        {testReceiptHistory?.length === 0 && <p className="muted">No captured Test payments are recorded for this workspace.</p>}
        {testReceiptHistory?.map(receipt => (
          <div key={receipt.payment_id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
            <span>{receipt.payment_id} · ₹{formatNexoraMoney(receipt.amount_paise / 100)} · {formatDate(receipt.paid_at)}</span>
            <button type="button" className="secondary-action" onClick={() => downloadSubscriptionReceipt(receipt, 'test')}>
              Download Test receipt
            </button>
          </div>
        ))}
        <h3 className="mt-5">Invoices</h3>
        {!snapshot && <p className="muted">Billing records are unavailable until your workspace information loads.</p>}
        {snapshot && (snapshot.invoices ?? []).length === 0 && <p className="muted">No subscription invoice records exist yet.</p>}
        {(snapshot?.invoices ?? []).map(invoice => (
          <div key={invoice.id} className="flex flex-wrap justify-between items-center gap-2 border-b py-2 text-sm">
            <div>
              <strong>{invoice.invoice_number}</strong>
              <p className="muted">{invoice.invoice_type.toUpperCase()} · {invoice.environment.toUpperCase()} · {formatDate(invoice.issued_at)} · ₹{formatNexoraMoney(invoice.gross_paise / 100)}</p>
            </div>
            {invoice.pdf_available && <button type="button" className="secondary-action" onClick={() => void downloadDocument('invoice', invoice.id)}>Download PDF</button>}
          </div>
        ))}
        <h3 className="mt-5">Credit notes</h3>
        {snapshot && (snapshot.credit_notes ?? []).length === 0 && <p className="muted">No refund credit notes have been issued.</p>}
        {(snapshot?.credit_notes ?? []).map(note => (
          <div key={note.id} className="flex flex-wrap justify-between items-center gap-2 border-b py-2 text-sm">
            <div>
              <strong>{note.credit_note_number}</strong>
              <p className="muted">{formatDate(note.issued_at)} · ₹{formatNexoraMoney(note.gross_paise / 100)}</p>
            </div>
            <button type="button" className="secondary-action" onClick={() => void downloadDocument('credit_note', note.id)}>Download PDF</button>
          </div>
        ))}
        <h3 className="mt-5">Refunds</h3>
        {snapshot && (snapshot.refunds ?? []).length === 0 && <p className="muted">No subscription refunds are recorded.</p>}
        {(snapshot?.refunds ?? []).map(refund => (
          <div key={refund.id} className="flex justify-between gap-2 border-b py-2 text-sm">
            <span>{refund.provider_refund_id} · {refund.status}</span>
            <span>₹{formatNexoraMoney(refund.amount_paise / 100)}</span>
          </div>
        ))}
        {documentMessage && <p role="status">{documentMessage}</p>}
        <h3 className="mt-5">Upcoming notices</h3>
        {snapshot && (snapshot.upcoming_notifications ?? []).length === 0 && <p className="muted">No upcoming expiry notices.</p>}
        {(snapshot?.upcoming_notifications ?? []).map(notice => (
          <p key={notice.id} className="text-sm border-b py-2">
            {notice.notice_type.replaceAll('_', ' ')} · {formatDate(notice.scheduled_for)} · {notice.status}
          </p>
        ))}
        <p className="text-xs muted mt-3">Tax document issuance remains disabled until supplier GST registration, legal address and service classification are independently verified.</p>
      </section>
  );

  if (historyOnly) {
    return (
      <div className="sl-container">
        {loading && <p role="status">Loading billing history…</p>}
        {billingError && <p role="alert">{billingError}</p>}
        {snapshot && billingHistory}
      </div>
    );
  }

  if (testReceipt) {
    const shareTestReceipt = () => {
      const message = ['NEXORA SalonOS — Test payment receipt', receiptCustomer?.name || '',
        'Payment: ' + testReceipt.payment_id, 'Amount: ' + formatNexoraMoney(testReceipt.amount_paise / 100),
        'No live subscription or tax invoice was issued.'].filter(Boolean).join('\n');
      window.open('https://wa.me/?text=' + encodeURIComponent(message), '_blank', 'noopener,noreferrer');
    };
    return <section className="nx-receipt" aria-labelledby="test-receipt-title">
      <span className="nx-receipt__testmode">Test Mode</span>
      <div className="nx-receipt__hero">
        <span className="nx-receipt__check" aria-hidden="true"><svg className="nx-receipt__check-svg" viewBox="0 0 52 52"><circle className="nx-receipt__check-circle" cx="26" cy="26" r="24" fill="none"/><path className="nx-receipt__check-mark" fill="none" d="M15 27 l7 7 l15 -16"/></svg></span>
        <p className="nx-receipt__eyebrow">Test payment confirmed</p>
        <h2 id="test-receipt-title" className="nx-receipt__title">Welcome to NEXORA SalonOS!</h2>
        <p className="nx-receipt__subtext">Your test payment was recorded. Your live subscription and billing are unchanged.</p>
      </div>
      <div className="nx-receipt__body"><div className="nx-receipt__card">
        <div className="nx-receipt__amount"><span>Total test amount</span><strong>{formatNexoraMoney(testReceipt.amount_paise / 100)}</strong></div>
        <dl className="nx-receipt__grid">
          <div><dt>Customer</dt><dd>{receiptCustomer?.name || '—'}</dd></div>
          <div><dt>Email</dt><dd>{receiptCustomer?.email || '—'}</dd></div>
          <div><dt>Mobile</dt><dd>{receiptCustomer?.mobile || '—'}</dd></div>
          <div><dt>Workspace</dt><dd>{receiptCustomer?.workspace || '—'}</dd></div>
          <div><dt>Plan selected</dt><dd>{selectedPlan?.name ?? humanizeEntitlementId(planId)} · {interval === 'annual' ? 'Annual' : 'Monthly'}</dd></div>
          <div><dt>Payment status</dt><dd>Verified test payment</dd></div>
          <div><dt>Payment reference</dt><dd>{testReceipt.payment_id}</dd></div>
          <div><dt>Razorpay order ID</dt><dd>{testReceipt.order_id}</dd></div>
          <div><dt>Payment date</dt><dd>{formatDate(testReceipt.paid_at ?? undefined)}</dd></div>
          <div><dt>Payment method</dt><dd>{testReceipt.payment_method ? humanizeEntitlementId(testReceipt.payment_method) : '—'}</dd></div>
          <div><dt>Tax invoice</dt><dd>Not issued · Test Mode</dd></div>
        </dl>
      </div><div className="nx-receipt__actions">
        <button type="button" className="secondary-action" onClick={shareTestReceipt}>Share on WhatsApp</button>
        <button type="button" className="secondary-action" onClick={() => downloadSubscriptionReceipt(testReceipt, 'test', receiptCustomer)}>Save PDF</button>
        <button type="button" className="secondary-action" onClick={() => window.print()}>Print / Save PDF</button>
      </div></div>
      <button type="button" className="primary-action nx-receipt__continue" onClick={() => { setTestReceipt(null); onCheckoutEnded(); }}>Continue to billing dashboard</button>
      <style>{`@media print { body * { visibility: hidden !important; } .nx-receipt, .nx-receipt * { visibility: visible !important; } .nx-receipt { position:absolute; inset:0 auto auto 0; width:100%; max-width:none; box-shadow:none; } .nx-receipt__actions,.nx-receipt__continue { display:none!important; } }`}</style>
    </section>;
  }
  if (autoStartCheckout) return null;

  return (
    <div className="stack">
      {showPostPaymentConfirmation ? (
        <section className="nx-receipt" aria-labelledby="subscription-confirmation-heading" aria-live="polite">
          {gateway.mode === 'test' ? (
            <span className="nx-receipt__testmode">Test Mode</span>
          ) : null}

          <div className="nx-receipt__hero">
            {confirmedTerm ? <span className="nx-receipt__check" aria-hidden="true">
              <svg className="nx-receipt__check-svg" viewBox="0 0 52 52" role="img" aria-label="Payment successful">
                <circle className="nx-receipt__check-circle" cx="26" cy="26" r="24" fill="none" />
                <path className="nx-receipt__check-mark" fill="none" d="M15 27 l7 7 l15 -16" />
              </svg>
            </span> : null}
            <p className="nx-receipt__eyebrow">{confirmedTerm ? "Subscription Confirmed" : "Activation pending"}</p>
            <h2 id="subscription-confirmation-heading" className="nx-receipt__title">{confirmedTerm ? "Welcome to NEXORA SalonOS!" : "We’re confirming your plan activation"}</h2>
            <p className="nx-receipt__subtext">
              Thank you for subscribing to the <strong>{selectedPlan?.name ?? humanizeEntitlementId(planId)}</strong> ({interval === 'annual' ? 'Annual' : 'Monthly'}) plan. {confirmedTerm ? 'Your workspace is now active.' : 'Your workspace activation is pending server confirmation.'}
            </p>
          </div>

          {confirmedTerm || paymentReceipt ? (
            <div className="nx-receipt__body">
              <div className="nx-receipt__card">
                <div className="nx-receipt__card-head">
                  <div>
                    <p className="nx-receipt__card-kicker">Invoice Receipt</p>
                    <h3 className="nx-receipt__card-title">{paymentReceipt ? "Payment confirmed" : "Subscription details"}</h3>
                  </div>
                  {paymentReceipt ? <span className="nx-receipt__pill nx-receipt__pill--paid">Paid</span> : null}
                </div>

                {paymentReceipt ? <div className="nx-receipt__amount"><span>Total amount paid</span><strong>{formatNexoraMoney(paymentReceipt.amount_paise / 100)}</strong></div> : null}
                <dl className="nx-receipt__grid">
                  <div><dt>Customer</dt><dd>{receiptCustomer?.name || '—'}</dd></div>
                  <div><dt>Mobile</dt><dd>{receiptCustomer?.mobile || '—'}</dd></div>
                  <div><dt>Email</dt><dd>{receiptCustomer?.email || '—'}</dd></div>
                  <div><dt>Workspace</dt><dd>{receiptCustomer?.workspace || '—'}</dd></div>
                  <div><dt>Payment reference</dt><dd>{paymentReceipt?.payment_id ?? '—'}</dd></div>
                  <div><dt>Razorpay order ID</dt><dd>{paymentReceipt?.order_id ?? '—'}</dd></div>
                  <div><dt>Amount</dt><dd>{paymentReceipt ? `${paymentReceipt.currency} ${formatNexoraMoney(paymentReceipt.amount_paise / 100)}` : confirmedTerm ? `${confirmedTerm.currency || 'INR'} ${formatNexoraMoney(Number(confirmedTerm.price_paise || 0) / 100)}` : '—'}</dd></div>
                  <div><dt>Payment date</dt><dd>{paymentReceipt ? formatDate(paymentReceipt.paid_at) : '—'}</dd></div>
                  <div><dt>Plan</dt><dd>{confirmedTerm ? (currentPlan?.name ?? humanizeEntitlementId(confirmedTerm.plan_key)) : humanizeEntitlementId(paymentReceipt?.plan_key ?? '')}</dd></div>
                  <div><dt>Billing cycle</dt><dd>{formatBillingPeriod(confirmedTerm?.billing_period ?? paymentReceipt?.billing_period ?? '')}</dd></div>
                  <div><dt>Valid from</dt><dd>{formatDate(confirmedTerm?.starts_at ?? paymentReceipt?.starts_at)}</dd></div>
                  <div><dt>Valid until</dt><dd>{formatDate(confirmedTerm?.ends_at ?? paymentReceipt?.ends_at)}</dd></div>
                  <div><dt>Term duration</dt><dd>{confirmedTerm ? formatTermDuration(confirmedTerm) : '—'}</dd></div>
                </dl>

                {receiptLoading ? <p className="nx-receipt__note" role="status">Loading payment details from the verified billing record…</p> : null}
                {receiptError ? <div className="nx-receipt__note nx-receipt__note--error">
                  <p role="alert">{receiptError}</p>
                  <button type="button" className="secondary-action" onClick={refresh}>Retry receipt</button>
                </div> : null}
                {confirmedTerm && !confirmationPaymentId && <p className="nx-receipt__note">
                  No verified payment is linked to this confirmation. Check Billing History for your receipts.
                </p>}

                {paymentReceipt?.tax_invoice ? (
                  <div className="nx-receipt__invoice">
                    <span className="nx-receipt__invoice-label">Tax invoice</span>
                    {paymentReceipt.tax_invoice.status === 'issued' ? (
                      <p className="nx-receipt__invoice-value">{paymentReceipt.tax_invoice.invoice_number || 'Issued'} · {formatDate(paymentReceipt.tax_invoice.issued_at)}</p>
                    ) : paymentReceipt.tax_invoice.status === 'not_issued' ? (
                      <p className="nx-receipt__invoice-value">Not issued for this payment</p>
                    ) : (
                      <p className="nx-receipt__invoice-value">Status not confirmed</p>
                    )}
                  </div>
                ) : null}
              </div>

              {confirmedTerm ? <>
              <div className="nx-receipt__card">
                <h3 className="nx-receipt__card-title">Included features and workspace services</h3>
                {entitlements.some(feature => feature.included) ? (
                  <ul className="nx-receipt__features">
                    {entitlements.filter(feature => feature.included).map(feature => (
                      <li key={feature.id}>
                        <span className="nx-receipt__feature-check" aria-hidden="true">✓</span>
                        <span>
                          <strong>{feature.label}</strong>
                          <span className="nx-receipt__feature-desc">{feature.description}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="nx-receipt__note">No included feature snapshot was returned yet.</p>
                )}
              </div>

              <div className="nx-receipt__card">
                <h3 className="nx-receipt__card-title">Limits and quotas</h3>
                {entitlementLimits.length ? (
                  <ul className="nx-receipt__limits">
                    {entitlementLimits.map(limit => (
                      <li key={limit.id}>
                        <span>{limit.label}{limit.period ? ` · ${limit.period}` : ''}</span>
                        <strong>
                          {!limit.configured ? 'Not configured'
                            : limit.maximum === null ? 'No maximum recorded'
                            : typeof limit.maximum === 'number' ? `${limit.maximum}${limit.unit ? ` ${limit.unit}` : ''}`
                            : 'Limit not specified'}
                          {limit.used !== null ? ` · ${limit.used} used` : ''}
                        </strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="nx-receipt__note">No numeric quotas are configured.</p>
                )}
              </div>

              <div className="nx-receipt__card nx-receipt__card--row">
                <div>
                  <h3 className="nx-receipt__card-title">Workspace usage</h3>
                  <p className="nx-receipt__note">{snapshot?.usage?.active_staff ?? 0} of {snapshot?.usage?.staff_limit ?? 'Not specified'} staff seats currently in use.</p>
                </div>
                {snapshot?.entitlements?.commission_bps === 0 ? (
                  <p className="nx-receipt__note">NEXORA subscription commission: 0%.</p>
                ) : null}
              </div>

              </> : null}
              {paymentReceipt ? <div className="nx-receipt__actions subscription-payment-receipt-actions">
                <button type="button" className="secondary-action" onClick={sharePaymentReceipt}>Share on WhatsApp</button>
                <button type="button" className="secondary-action" onClick={() => downloadSubscriptionReceipt(paymentReceipt, 'live', receiptCustomer)}>Save PDF</button>
                <button type="button" className="secondary-action" onClick={printPaymentReceipt}>Print Receipt</button>
                {receiptInvoice ? <button type="button" className="secondary-action" onClick={() => void downloadDocument('invoice', receiptInvoice.id)}>View Tax Invoice</button> : null}
                {documentMessage ? <p className="nx-receipt__note nx-receipt__note--error" role="alert">{documentMessage}</p> : null}
              </div> : null}
            </div>
          ) : null}
          {!confirmedTerm ? (
            <div className="nx-receipt__body">
              <div className="nx-receipt__card">
                <h3 className="nx-receipt__card-title">We’re confirming your plan activation</h3>
                <p className="nx-receipt__note" role="status">Payment verification has completed, but the owner billing snapshot has not yet confirmed an active subscription for this plan. Paid benefits will appear here once the server returns the active term and entitlements.</p>
                {gateway.mode === 'test' ? (
                  <p className="nx-receipt__note">This was a Razorpay Test Mode payment. No live subscription was activated and no tax invoice was issued — the verified sandbox payment is recorded separately.</p>
                ) : null}
                {billingError ? <p className="nx-receipt__note nx-receipt__note--error" role="alert">{billingError}</p> : null}
                <div className="nx-receipt__actions">
                  <button type="button" className="primary-action" disabled={loading} onClick={refresh}>{loading ? 'Refreshing…' : 'Refresh plan status'}</button>
                  <button type="button" className="secondary-action" onClick={onDismissConfirmation}>Back to billing dashboard</button>
                </div>
              </div>
            </div>
          ) : null}

          <button type="button" className="primary-action nx-receipt__continue" onClick={onDismissConfirmation}>Continue to billing dashboard</button>

          <style>{`@media print {
            body * { visibility: hidden !important; }
            .nx-receipt, .nx-receipt * { visibility: visible !important; }
            .nx-receipt { position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; max-width: none !important; border: 0 !important; box-shadow: none !important; }
            .nx-receipt__actions, .nx-receipt__continue { display: none !important; }
          }`}</style>
        </section>
      ) : null}
      <section className="workspace-card" aria-labelledby="owner-billing-heading">
        <button type="button" className="secondary-action" disabled={checkoutPlan !== null} onClick={onBack}>View all plans</button>
        <h2 id="owner-billing-heading" ref={headingRef} tabIndex={-1}>{selectedPlan?.name} plan checkout</h2>
        <p className="text-xl font-bold">₹{formatNexoraMoney(selectedTotal / 100)} / {interval === 'annual' ? 'year' : 'month'} · GST inclusive</p>
        <p>0% Nexora booking commission</p>

        {loading && <p role="status">Loading your verified billing details…</p>}
        {!loading && billingError && (
          <div role="alert">
            <p>{billingError}</p>
            <button type="button" className="secondary-action" onClick={refresh}>Retry</button>
          </div>
        )}

        {!loading && snapshot && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <article className="rounded-xl border p-4">
                <p className="text-xs muted">Current status</p>
                <strong className="text-lg capitalize">{snapshot.status}</strong>
              </article>
              <article className="rounded-xl border p-4">
                <p className="text-xs muted">Current plan</p>
                <strong className="text-lg">{currentPlan?.name ?? currentTerm?.plan_key ?? 'NEXORA Free'}</strong>
              </article>
              <article className="rounded-xl border p-4">
                <p className="text-xs muted">Remaining days</p>
                <strong className="text-lg">{activeTermRemainingDays === null ? '—' : activeTermRemainingDays}</strong>
              </article>
            </div>

            {currentTerm && (
              <div id="active-plan-details" className="nx-active-term mt-3" tabIndex={-1}>
                <h3>Your active plan &amp; schedule</h3>
                <dl className="nx-active-term__grid">
                  <div><dt>Active plan</dt><dd>{currentPlan?.name ?? humanizeEntitlementId(currentTerm.plan_key)}</dd></div>
                  <div><dt>Billing cycle</dt><dd>{currentTerm.billing_period === 'annual' ? 'Yearly' : currentTerm.billing_period === 'days_30' ? 'Monthly' : 'Trial'}</dd></div>
                  <div><dt>Started on</dt><dd>{formatDate(currentTerm.starts_at)}</dd></div>
                  <div><dt>Expires on</dt><dd>{formatDate(currentTerm.ends_at)}</dd></div>
                  <div><dt>Remaining days</dt><dd>{activeTermRemainingDays === null
                    ? currentTerm.ends_at ? 'Date unavailable' : 'No expiry date'
                    : activeTermRemainingDays === 1 ? '1 day remaining' : `${activeTermRemainingDays} days remaining`}</dd></div>
                </dl>
                {activeTermIsCurrent ? (
                  <div className="nx-active-term__rules">
                    <strong>When will another plan start?</strong>
                    <p>Your current plan continues until {formatDate(currentTerm.ends_at)}. Selecting another monthly or yearly plan now does not create a new order or take payment.</p>
                    <p>The new plan is not queued and will not activate automatically. There is no mid-cycle upgrade or unused-day credit. After expiry, choose your next plan and complete payment yourself. The new plan starts after that payment is verified.</p>
                  </div>
                ) : null}
              </div>
            )}
            {currentTerm && currentTerm.billing_period !== 'trial' && !snapshot.cancellation && (
              <div className="mt-3">
                <button type="button" className="secondary-action" disabled={cancelBusy} onClick={() => void requestCancellation()}>
                  {cancelBusy ? 'Scheduling…' : 'Cancel at term end'}
                </button>
              </div>
            )}
            {snapshot.cancellation && (
              <p className="mt-3" role="status">
                Cancellation requested. Access remains available until {formatDate(snapshot.cancellation.effective_at)}.
              </p>
            )}
            {cancelMessage && <p className="mt-2" role="status">{cancelMessage}</p>}

            <div className="mt-4 rounded-xl border p-4">
              <h3>Staff usage</h3>
              <p>{snapshot.entitlements?.limits?.active_staff?.unlimited
                ? `${snapshot.usage?.active_staff ?? 0} additional staff seats used · Unlimited`
                : `${snapshot.usage?.active_staff ?? 0} of ${snapshot.usage?.staff_limit ?? 0} additional staff seats used`}</p>
            </div>

            {snapshot.trial_eligible && (
              <div className="mt-4 rounded-xl border p-4">
                <h3>Start your free trial</h3>
                <p className="muted">14 days · no credit card · no automatic deduction · one trial per owner/workspace</p>
                <div className="flex flex-wrap items-center gap-3 mt-3">
                  <button type="button" className="primary-action" disabled={activatingTrial} onClick={activateTrial}>
                    {activatingTrial ? 'Activating…' : 'Start 14-day Standard trial'}
                  </button>
                </div>
                {trialMessage && <p role="status" className="mt-2">{trialMessage}</p>}
              </div>
            )}
          </>
        )}

        {!showPostPaymentConfirmation && !gateway.checked && <p className="muted mt-3">Checking payment checkout availability…</p>}
        {!showPostPaymentConfirmation && gateway.checked && (
          <div className="mt-4 rounded-xl border p-4">
            <h3>Payment checkout availability</h3>
            <p>{!gateway.databaseSafe
              ? 'Razorpay readiness is blocked because the gateway key and production Supabase project do not match.'
              : gateway.configured
                ? `Razorpay ${gateway.mode === 'live' ? 'Live' : 'Test'} Mode gateway is configured.`
                : 'The Razorpay API key or secret is incomplete.'}</p>
            <p>{gateway.mode === 'test'
              ? 'Sandbox payments use a separate test ledger. They never activate a live subscription or create a live tax invoice.'
              : gateway.databaseSafe
                ? 'The live payment database target matches the production project.'
                : 'The production project requires a Razorpay Live Mode key ID for Live checkout.'}</p>
            <p>{gateway.checkoutEnabled
              ? gateway.mode === 'test'
                ? 'Razorpay sandbox checkout is enabled. No real charge will be made.'
                : 'Live subscription checkout is enabled.'
              : !gateway.databaseSafe
                ? 'Subscription checkout is blocked by the production-project and gateway-mode safety check.'
                : !gateway.configured
                  ? 'Subscription checkout is blocked until the Razorpay API credentials are complete.'
                  : 'Live subscription checkout remains disabled until platform release and supplier/tax approvals are complete.'}</p>
            {gateway.mode === 'test' && !gateway.webhookConfigured && (
              <p role="status">Test checkout can open and verify payment callbacks. Add the Razorpay Test webhook secret to enable automatic sandbox webhook reconciliation.</p>
            )}
            {gateway.error && <p role="status">{gateway.error}</p>}
          </div>
        )}

        <a href="/pricing#comparison" className="secondary-action mt-4 inline-flex">Compare all features</a>
      </section>

      <section className="workspace-card" aria-label="Billing profile">
        <h2>Billing details</h2>
        <p className="muted">These details are saved to your owner billing profile for future invoices. Invoice issuance stays disabled until the supplier tax identity and classification are verified.</p>
        <div className="form-grid mt-3">
          <label><span className="field-label">Legal / billing name</span><input className="workspace-input" value={legalName} onChange={event => setLegalName(event.target.value)} maxLength={200}/></label>
          <label><span className="field-label">GSTIN (optional)</span><input className="workspace-input" value={gstin} onChange={event => setGstin(event.target.value.toUpperCase())} maxLength={15}/></label>
          <label><span className="field-label">Billing address</span><input className="workspace-input" value={billingAddress} onChange={event => setBillingAddress(event.target.value)} maxLength={500}/></label>
          <label><span className="field-label">State code</span><input className="workspace-input" value={stateCode} onChange={event => setStateCode(event.target.value)} maxLength={2}/></label>
          <label><span className="field-label">Pincode</span><input className="workspace-input" value={postalCode} onChange={event => setPostalCode(event.target.value)} maxLength={6}/></label>
        </div>
        <button type="button" className="secondary-action mt-3" disabled={savingProfile || loading || !legalName.trim() || !billingAddress.trim() || !stateCode.trim() || !postalCode.trim()} onClick={() => void saveBillingProfile()}>
          {savingProfile ? 'Saving…' : 'Save billing details'}
        </button>
        {profileMessage && <p role="status" className="mt-2">{profileMessage}</p>}
        {!showPostPaymentConfirmation && snapshot && !snapshot.billing_profile && <p className="mt-3">Save billing details to continue to payment.</p>}
        {!showPostPaymentConfirmation ? (
          <>
            <button type="button" className="primary-action mt-3" disabled={!checkoutReady || checkoutPlan !== null || loading || savingProfile} onClick={() => void startCheckout(planId)}>
              {checkoutPlan ? 'Checkout in progress…' : `Pay ₹${formatNexoraMoney(selectedTotal / 100)} with Razorpay`}
            </button>
            {checkoutIssue ? (
              <CheckoutIssueNotice
                issue={checkoutIssue}
                actionLabel={checkoutIssue.code === 'ACTIVE_SUBSCRIPTION_LOCKED' ? 'View Active Plan & Schedule' : 'View Billing History'}
                onAction={openCheckoutIssueContext}
              />
            ) : checkoutMessage ? <p role="status" className="mt-3">{checkoutMessage}</p> : null}
          </>
        ) : null}
        {!showPostPaymentConfirmation && selectedRecurringPlan && (
          <div className="mt-5 rounded-xl border p-4" aria-labelledby="recurring-mandate-heading">
            <h3 id="recurring-mandate-heading">Recurring Razorpay subscription · Test Mode only</h3>
            <p className="muted">
              {selectedPlan?.name ?? planId} · ₹{formatNexoraMoney(selectedRecurringPlan.amountPaise / 100)} / {interval === 'annual' ? 'year' : 'month'} · INR · GST inclusive.
              This renews indefinitely until cancelled. Cancellation takes effect at the end of the current paid billing period; access remains through that period. No mid-cycle proration or refund applies.
            </p>
            <p className="muted">
              App-managed payment retries and grace suspension are disabled. Razorpay-hosted authorization will show the payment methods supported for this account, including UPI AutoPay or card where available. Never share payment credentials with Nexora.
            </p>
            {gateway.mode !== 'test' ? (
              <p role="status">Recurring authorization is available only in configured Razorpay Test Mode here. Existing one-time Orders remain available separately.</p>
            ) : (
              <>
                {recurringStatus && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3" role="status">
                    <p><strong>Subscription status:</strong> {recurringStatus.status}</p>
                    <p><strong>Plan:</strong> {recurringStatus.plan_key} · {recurringStatus.billing_period === 'annual' ? 'yearly' : 'monthly'}</p>
                    {recurringStatus.billing_period_start && <p><strong>Current period:</strong> {formatDate(recurringStatus.billing_period_start)}{recurringStatus.billing_period_end ? ` – ${formatDate(recurringStatus.billing_period_end)}` : ''}</p>}
                    {recurringStatus.cancellation_effective_at && <p>Cancellation scheduled for {formatDate(recurringStatus.cancellation_effective_at)}; paid access remains through that date.</p>}
                  </div>
                )}
                <fieldset className="mt-3 grid gap-3" disabled={!recurringCheckoutEnabled || recurringBusy || Boolean(recurringStatus && !['cancelled', 'completed', 'expired', 'failed'].includes(recurringStatus.status))}>
                  <legend className="font-semibold">Mandate / auto-debit consent</legend>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={recurringConsent} onChange={event => setRecurringConsent(event.currentTarget.checked)} />
                    <span>I authorize the recurring Test Mode subscription described above. I understand billing continues until cancelled, cancellation applies at the current period end, access is retained through the paid period, and no mid-cycle proration/refund applies. I will review the final authorization and supported mandate methods on Razorpay-hosted checkout.</span>
                  </label>
                  <button type="button" className="primary-action" disabled={!recurringCheckoutEnabled || !recurringConsent || recurringBusy} onClick={() => void startRecurringCheckout()}>
                    {recurringBusy ? 'Preparing Test authorization…' : 'Continue to Razorpay-hosted Test authorization'}
                  </button>
                </fieldset>
                {!recurringCheckoutEnabled && <p className="mt-2" role="status">Recurring Test Mode requires all eight Razorpay Test plan mappings and the server-side feature gate. No consent is recorded until the server accepts the request.</p>}
                {recurringAuthorizationUrl && <a className="secondary-action mt-3 inline-flex" href={recurringAuthorizationUrl} target="_blank" rel="noopener noreferrer">Open Razorpay-hosted Test authorization</a>}
                {recurringStatus?.can_abandon && (
                  <button type="button" className="secondary-action mt-3" disabled={recurringBusy} onClick={() => void requestRecurringCancellation(true)}>
                    Cancel unstarted authorization
                  </button>
                )}
                {recurringStatus?.provider_subscription_id && recurringStatus.billing_period_end && !recurringStatus.cancellation_effective_at && !['created', 'cancel_scheduled', 'cancelled', 'completed', 'expired', 'failed'].includes(recurringStatus.status) && (
                  <button type="button" className="secondary-action mt-3" disabled={recurringBusy} onClick={() => void requestRecurringCancellation()}>
                    {recurringBusy ? 'Scheduling cancellation…' : 'Cancel at current period end'}
                  </button>
                )}
                <button type="button" className="secondary-action mt-3 ml-2" disabled={recurringBusy} onClick={() => void refreshRecurringStatus()}>
                  Refresh recurring status
                </button>
              </>
            )}
            {recurringMessage && <p className="mt-2" role="status">{recurringMessage}</p>}
            {recurringError && <p className="mt-2 text-red-700" role="alert">{recurringError}</p>}
          </div>
        )}
      </section>

      <section id="billing-history" className="workspace-card" aria-label="Billing history" tabIndex={-1}>
        <h2>Billing history</h2>
        <h3>Subscription history</h3>
        {snapshot && subscriptionHistory.length === 0 && <p className="muted">No subscription terms are recorded yet.</p>}
        {subscriptionHistory.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="text-left p-2">Plan</th><th className="text-left p-2">Period</th><th className="text-left p-2">Start</th><th className="text-left p-2">End</th><th className="text-right p-2">Amount</th></tr></thead>
              <tbody>
                {subscriptionHistory.map((term, index) => (
                  <tr key={term.id ?? index} className="border-t">
                    <td className="p-2 capitalize">{term.plan_key}</td>
                    <td className="p-2">{term.billing_period === 'trial' ? 'Trial' : term.billing_period === 'annual' ? 'Yearly' : 'Monthly'}</td>
                    <td className="p-2">{formatDate(term.starts_at)}</td>
                    <td className="p-2">{formatDate(term.ends_at)}</td>
                    <td className="p-2 text-right">₹{formatNexoraMoney(Number(term.price_paise || 0) / 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3 className="mt-5">Verified payments</h3>
        {snapshot && paymentHistory.length === 0 && <p className="muted">No subscription payments are recorded yet.</p>}
        {paymentHistory.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="text-left p-2">Reference</th><th className="text-left p-2">Type</th><th className="text-left p-2">Verified</th><th className="text-right p-2">Amount</th></tr></thead>
              <tbody>
                {paymentHistory.map(payment => (
                  <tr key={payment.id} className="border-t">
                    <td className="p-2">{payment.provider_reference}</td>
                    <td className="p-2 capitalize">{payment.entry_kind}</td>
                    <td className="p-2">{formatDate(payment.verified_at)}</td>
                    <td className="p-2 text-right">₹{formatNexoraMoney(payment.amount_paise / 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <h3 className="mt-5">Invoices</h3>
        {!snapshot && <p className="muted">Billing records are unavailable until your workspace information loads.</p>}
        {snapshot && (snapshot.invoices ?? []).length === 0 && <p className="muted">No subscription invoice records exist yet.</p>}
        {(snapshot?.invoices ?? []).map(invoice => (
          <div key={invoice.id} className="flex flex-wrap justify-between items-center gap-2 border-b py-2 text-sm">
            <div>
              <strong>{invoice.invoice_number}</strong>
              <p className="muted">{invoice.invoice_type.toUpperCase()} · {invoice.environment.toUpperCase()} · {formatDate(invoice.issued_at)} · ₹{formatNexoraMoney(invoice.gross_paise / 100)}</p>
            </div>
            {invoice.pdf_available && <button type="button" className="secondary-action" onClick={() => void downloadDocument('invoice', invoice.id)}>Download PDF</button>}
          </div>
        ))}
        <h3 className="mt-5">Credit notes</h3>
        {snapshot && (snapshot.credit_notes ?? []).length === 0 && <p className="muted">No refund credit notes have been issued.</p>}
        {(snapshot?.credit_notes ?? []).map(note => (
          <div key={note.id} className="flex flex-wrap justify-between items-center gap-2 border-b py-2 text-sm">
            <div>
              <strong>{note.credit_note_number}</strong>
              <p className="muted">{formatDate(note.issued_at)} · ₹{formatNexoraMoney(note.gross_paise / 100)}</p>
            </div>
            <button type="button" className="secondary-action" onClick={() => void downloadDocument('credit_note', note.id)}>Download PDF</button>
          </div>
        ))}
        <h3 className="mt-5">Refunds</h3>
        {snapshot && (snapshot.refunds ?? []).length === 0 && <p className="muted">No subscription refunds are recorded.</p>}
        {(snapshot?.refunds ?? []).map(refund => (
          <div key={refund.id} className="flex justify-between gap-2 border-b py-2 text-sm">
            <span>{refund.provider_refund_id} · {refund.status}</span>
            <span>₹{formatNexoraMoney(refund.amount_paise / 100)}</span>
          </div>
        ))}
        {documentMessage && <p role="status">{documentMessage}</p>}
        <h3 className="mt-5">Upcoming notices</h3>
        {snapshot && (snapshot.upcoming_notifications ?? []).length === 0 && <p className="muted">No upcoming expiry notices.</p>}
        {(snapshot?.upcoming_notifications ?? []).map(notice => (
          <p key={notice.id} className="text-sm border-b py-2">
            {notice.notice_type.replaceAll('_', ' ')} · {formatDate(notice.scheduled_for)} · {notice.status}
          </p>
        ))}
        <p className="text-xs muted mt-3">Tax document issuance remains disabled until supplier GST registration, legal address and service classification are independently verified.</p>
      </section>
      {billingHistory}

      <OwnerRouteSettlements />
      <section className="workspace-card" aria-label="Plan entitlements">
        <h2>Current feature access</h2>
        {!snapshot?.entitlements && <p className="muted">Feature access is resolved after the backend subscription snapshot loads. Your existing freemium and booking access is unchanged.</p>}
        {snapshot?.entitlements && (
          <>
            <p className="muted">Feature availability comes from the server-side versioned entitlement resolution.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {entitlements.map(feature => (
                <div key={feature.id} className="flex justify-between gap-3 border-b py-2">
                  <div>
                    <strong>{feature.label}</strong>
                    <p className="muted text-sm">{feature.description}</p>
                  </div>
                  <strong>{feature.included ? 'Included' : 'Not included'}</strong>
                </div>
              ))}
            </div>
            {entitlementLimits.length > 0 ? (
              <div className="mt-4">
                <h3>Plan limits and quotas</h3>
                {entitlementLimits.map(limit => (
                  <div key={limit.id} className="flex justify-between gap-3 border-b py-2 text-sm">
                    <span>{limit.label}{limit.period ? ` · ${limit.period}` : ''}</span>
                    <strong>
                      {!limit.configured
                        ? 'Not configured'
                        : limit.maximum === null
                          ? 'No maximum recorded'
                          : typeof limit.maximum === 'number'
                            ? `${limit.maximum}${limit.unit ? ` ${limit.unit}` : ''}`
                            : 'Limit not specified'}
                      {limit.used !== null ? ` · ${limit.used} used` : ''}
                    </strong>
                  </div>
                ))}
              </div>
            ) : null}
          </>
        )}
        <p className="muted mt-3">Plan changes do not alter booking payment fees. Paid plans use 0% Nexora commission; Marketplace Partner is a separate model.</p>
      </section>
    </div>
  );
}
