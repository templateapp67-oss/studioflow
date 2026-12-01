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

const NEXORA_FUNNEL_EVENT_NAMES = new Set<NexoraFunnelEventName>([
  'cta_click',
  'plan_selection',
  'form_start',
  'form_submission',
  'form_completion',
  'form_error',
  'form_validation_error',
  'booking_start',
  'booking_submission',
  'booking_completion',
  'booking_error',
  'booking_validation_error',
]);

export type NexoraFunnelEventDetails = Record<string, string | number | boolean | null | undefined>;

type NexoraAnalyticsWindow = Window & {
  dataLayer?: Array<Record<string, unknown>>;
  gtag?: (command: 'event', eventName: string, parameters: Record<string, unknown>) => void;
};

/**
 * Sends allowlisted, structured funnel events to configured analytics sinks.
 * Unknown keys and values are discarded before either analytics or DOM dispatch.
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
  if (typeof window === 'undefined' || !NEXORA_FUNNEL_EVENT_NAMES.has(eventName)) return;

  // Treat event details as untrusted input. This allowlist is the privacy
  // boundary: arbitrary strings, URL paths, identifiers and PII are dropped.
  const safeValues: Record<string, ReadonlySet<string>> = {
    form_type: new Set(['account_signup', 'account_signup_verification', 'password_reset', 'sign_in', 'enquiry']),
    auth_method: new Set(['email', 'google']),
    plan_id: new Set(['lite', 'grow', 'standard', 'premium']),
    plan_name: new Set(['Lite', 'Grow', 'Standard', 'Premium']),
    billing_interval: new Set(['annual']),
    billing_period: new Set(['annual']),
    outcome: new Set(['email_verified', 'session_created', 'google_profile_saved', 'profile_completed', 'signed_in', 'reset_link_requested', 'verification_code_resent']),
    error_code: new Set([
      'email_already_registered', 'verification_email_delivery_unconfirmed', 'verification_failed',
      'signup_rejected', 'auth_request_failed', 'oauth_start_failed', 'required_profile_fields_missing',
      'account_name_conflict', 'oauth_callback_failed', 'profile_completion_failed',
      'native_constraint', 'invalid_password', 'password_mismatch', 'invalid_phone',
      'invalid_birth_date', 'invalid_referral', 'invalid_verification_code',
    ]),
    field: new Set(['salon_or_owner_name', 'owner_name', 'salon_name', 'email', 'password',
      'verification_code', 'full_name', 'phone', 'date_of_birth', 'referral_code']),
    field_id: new Set([
      'guest_name', 'phone', 'email', 'date_of_birth', 'service_or_specialist', 'branch',
      'payment_amount', 'customer_authentication', 'payment_method_availability', 'form_timing',
      'human_verification', 'name', 'salon_name', 'city', 'consent', 'unknown',
    ]),
    form_id: new Set(['product_walkthrough']),
    placement: new Set(['mobile_sticky_bar', 'pricing_hero', 'salonos_pricing_card', 'template_library', 'homepage_hero', 'homepage_how_it_works', 'homepage_faq', 'homepage_awards', 'homepage_closing']),
    destination: new Set(['walkthrough_enquiry', 'plan_selection', 'account_setup',
      'account_setup_or_plan_summary', '#pricing', '#comparison']),
    next_step: new Set(['account_setup', 'account_setup_or_plan_summary']),
    completion_state: new Set(['accepted']),
    booking_surface: new Set(['published_salon_website']),
    initial_step: new Set(['service_selection']),
    booking_step: new Set(['service_selection', 'guest_details', 'payment']),
    payment_method: new Set(['online', 'venue', 'pay_at_salon', 'zero_value']),
    booking_state: new Set(['confirmed']),
    payment_state: new Set(['paid', 'unpaid', 'paid_deposit', 'paid_full', 'pay_at_salon', 'pending']),
    error_category: new Set([
      'submission_rejected_or_unavailable', 'fallback_submission_failed',
      'booking_or_payment_confirmation_failed',
    ]),
    cta_id: new Set(['request_product_walkthrough', 'create_salon_website', 'preview_salon_template', 'explore_16_templates', 'explore_partner_rewards', 'view_annual_plans',
      'compare_plan_features', 'discuss_premium_setup', 'continue_with_lite', 'continue_with_grow',
      'continue_with_standard', 'continue_with_premium']),
  };
  const safeDetails: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(details ?? {})) {
    if (key === 'service_count') {
      if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10) safeDetails[key] = value;
      continue;
    }
    const allowed = safeValues[key];
    if (allowed && typeof value === 'string' && allowed.has(value)) safeDetails[key] = value;
  }

  const payload: Record<string, unknown> = {
    ...safeDetails,
    event_name: eventName,
    event_version: 1,
    occurred_at: new Date().toISOString(),
  };
  const analyticsWindow = window as NexoraAnalyticsWindow;
  const integrationEventName = `nexora_${eventName}`;

  try {
    if (typeof analyticsWindow.gtag === 'function') {
      analyticsWindow.gtag('event', integrationEventName, payload);
    } else if (Array.isArray(analyticsWindow.dataLayer)) {
      analyticsWindow.dataLayer.push({ event: integrationEventName, ...payload });
    }
  } catch {
    // Analytics must never interrupt a booking, enquiry, signup, or payment flow.
  }

  try {
    window.dispatchEvent(new CustomEvent('nexora:funnel', { detail: payload }));
  } catch {
    // CustomEvent may be unavailable in unusual embedded environments.
  }
}
