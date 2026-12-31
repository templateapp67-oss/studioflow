import { hasNexoraAnalyticsConsent } from './nexoraPrivacyConsent';

export type NexoraFunnelEventName =
  | 'cta_click'
  | 'plan_selection'
  | 'form_start'
  | 'form_submission'
  | 'form_completion'
  | 'form_error'
  | 'form_validation_error'
  | 'booking_start'
  | 'booking_submission'
  | 'booking_completion'
  | 'booking_error'
  | 'booking_validation_error';

export type NexoraFunnelEventDetails = Record<string, string | number | boolean | null | undefined>;

type NexoraAnalyticsWindow = Window & {
  dataLayer?: Array<Record<string, unknown>>;
  gtag?: (command: 'event', eventName: string, parameters: Record<string, unknown>) => void;
};

const PRIVATE_ANALYTICS_KEY = /(^|_)(?:name|full_name|first_name|last_name|email|phone|mobile|otp|password|secret|token|message|address|booking|appointment|payment|transaction|invoice|customer|user|slot|service|notes|reference|order|card|upi|dob|birth|credential)(_|$)/i;

/** Remove properties that could contain private customer or transaction data. */
function safeAnalyticsDetails(details: NexoraFunnelEventDetails): NexoraFunnelEventDetails {
  return Object.fromEntries(
    Object.entries(details).filter(([key, value]) =>
      !PRIVATE_ANALYTICS_KEY.test(key) && value !== undefined &&
      (typeof value !== 'string' || value.length <= 120),
    ),
  );
}

function maySendAnalytics(): boolean {
  try {
    return hasNexoraAnalyticsConsent();
  } catch {
    return false;
  }
}

/**
 * Sends privacy-conscious, structured funnel events to whichever analytics
 * integration is configured. Never pass customer names, email addresses,
 * phone numbers, messages, or payment credentials in event details.
 *
 * GTM can listen for the nexora_* dataLayer event names. A gtag installation
 * receives the same event directly. A DOM CustomEvent remains available for
 * QA and integrations that subscribe locally. No network request or layout
 * update is performed here.
 */
export function trackNexoraFunnel(
  eventName: NexoraFunnelEventName,
  details: NexoraFunnelEventDetails = {},
): void {
  if (typeof window === 'undefined' || typeof window.location?.pathname !== 'string') return;

  const payload: Record<string, unknown> = {
    ...safeAnalyticsDetails(details),
    event_name: eventName,
    event_version: 1,
    occurred_at: new Date().toISOString(),
    page_path: window.location.pathname,
  };
  const analyticsWindow = window as NexoraAnalyticsWindow;
  const integrationEventName = `nexora_${eventName}`;

  try {
    if (maySendAnalytics()) {
      if (typeof analyticsWindow.gtag === 'function') {
        analyticsWindow.gtag('event', integrationEventName, payload);
      } else if (Array.isArray(analyticsWindow.dataLayer)) {
        analyticsWindow.dataLayer.push({ event: integrationEventName, ...payload });
      }
    }
  } catch {
    // Analytics must never interrupt a booking, enquiry, signup, or payment flow.
  }

  try {
    if (maySendAnalytics()) {
      window.dispatchEvent(new CustomEvent('nexora:funnel', { detail: payload }));
    }
  } catch {
    // Analytics event delivery must not interrupt a booking, enquiry, signup, or payment flow.
  }
}
/** Event names defined by the public NEXORA website enhancement PRD. */
export type NexoraMarketingEventName =
  | 'homepage_cta_click'
  | 'free_forever_click'
  | 'trial_start_click'
  | 'pricing_plan_view'
  | 'pricing_plan_select'
  | 'template_preview_open'
  | 'customer_app_open'
  | 'voice_booking_page_view'
  | 'marketplace_open'
  | 'job_portal_open'
  | 'growth_partner_open'
  | 'faq_search'
  | 'faq_question_expand'
  | 'contact_form_submit';

/**
 * Sends public marketing events through the already configured analytics
 * integration. Event properties must remain anonymous and must never contain
 * names, email addresses, phone numbers, OTPs, booking details or payment data.
 */
export function trackNexoraMarketingEvent(
  eventName: NexoraMarketingEventName,
  details: NexoraFunnelEventDetails = {},
): void {
  if (typeof window === 'undefined' || typeof window.location?.pathname !== 'string') return;

  const payload: Record<string, unknown> = {
    ...safeAnalyticsDetails(details),
    event_name: eventName,
    event_version: 1,
    occurred_at: new Date().toISOString(),
    page_path: window.location.pathname,
  };
  const analyticsWindow = window as NexoraAnalyticsWindow;

  try {
    if (maySendAnalytics()) {
      if (typeof analyticsWindow.gtag === 'function') {
        analyticsWindow.gtag('event', eventName, payload);
      } else if (Array.isArray(analyticsWindow.dataLayer)) {
        analyticsWindow.dataLayer.push({ event: eventName, ...payload });
      }
    }
  } catch {
    // Analytics must never interrupt navigation, registration or checkout.
  }

  try {
    if (maySendAnalytics()) {
      window.dispatchEvent(new CustomEvent('nexora:marketing', { detail: payload }));
    }
  } catch {
    // Analytics event delivery must not interrupt navigation, registration or checkout.
  }
}
