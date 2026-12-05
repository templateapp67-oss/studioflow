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
    ...details,
    event_name: eventName,
    event_version: 1,
    occurred_at: new Date().toISOString(),
    page_path: window.location.pathname,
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
