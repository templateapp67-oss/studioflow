/**
 * Browser-local consent for optional NEXORA marketing analytics.
 * Necessary application storage remains separate. Optional analytics is denied
 * until the visitor chooses Accept and the preference is never associated with
 * a customer, salon, booking, owner or staff record.
 */
export type NexoraAnalyticsConsent = 'accepted' | 'rejected' | null;

export const NEXORA_ANALYTICS_CONSENT_STORAGE_KEY = 'nexora.analytics-consent.v1';
export const NEXORA_PRIVACY_SETTINGS_EVENT = 'nexora:open-privacy-settings';
export const NEXORA_PRIVACY_CONSENT_CHANGED_EVENT = 'nexora:privacy-consent-changed';

type ClarityCommand = ((...args: unknown[]) => void) & { q?: unknown[][] };
type ClarityWindow = Window & { clarity?: ClarityCommand };
let sessionChoice: NexoraAnalyticsConsent = null;
let sessionOnly = false;

function browserWindow(): ClarityWindow | null {
  return typeof window === 'undefined' ? null : window as ClarityWindow;
}

export function readNexoraAnalyticsConsent(): NexoraAnalyticsConsent {
  const current = browserWindow();
  if (!current) return null;
  // If a write failed, reading an older persisted value must not undo the
  // visitor's most recent in-tab choice (especially a withdrawal).
  if (sessionOnly) return sessionChoice;
  try {
    const value = current.localStorage.getItem(NEXORA_ANALYTICS_CONSENT_STORAGE_KEY);
    sessionChoice = value === 'accepted' || value === 'rejected' ? value : null;
  } catch {
    // Use the in-memory choice for this visit when storage is unavailable.
  }
  return sessionChoice;
}

export function hasNexoraAnalyticsConsent(): boolean {
  const current = browserWindow();
  return Boolean(
    current &&
    isOfficialMarketingHost(current.location.hostname) &&
    readNexoraAnalyticsConsent() === 'accepted',
  );
}

function ensureClarityQueue(current: ClarityWindow): ClarityCommand {
  if (typeof current.clarity === 'function') return current.clarity;
  const queued = ((...args: unknown[]) => {
    queued.q = queued.q ?? [];
    queued.q.push(args);
  }) as ClarityCommand;
  queued.q = [];
  current.clarity = queued;
  return queued;
}

function isOfficialMarketingHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'nexorasalon.online' || host === 'www.nexorasalon.online';
}

/**
 * Clarity Consent V2 is sent before its loader is injected. Advertising
 * storage remains denied; this website only enables optional analytics.
 */
export function applyNexoraAnalyticsConsent(choice: Exclude<NexoraAnalyticsConsent, null>): void {
  const current = browserWindow();
  if (!current) return;

  if (choice === 'accepted') {
    if (!isOfficialMarketingHost(current.location.hostname)) return;
    const clarity = ensureClarityQueue(current);
    clarity('consentv2', {
      ad_Storage: 'denied',
      analytics_Storage: 'granted',
    });

    if (typeof document !== 'undefined' && !document.getElementById('nexora-clarity-consent-loader')) {
      const script = document.createElement('script');
      script.id = 'nexora-clarity-consent-loader';
      script.src = '/clarity.js';
      script.async = true;
      document.head.appendChild(script);
    }
    return;
  }

  if (typeof current.clarity === 'function') {
    current.clarity('consentv2', {
      ad_Storage: 'denied',
      analytics_Storage: 'denied',
    });
  }
}

export function saveNexoraAnalyticsConsent(choice: Exclude<NexoraAnalyticsConsent, null>): void {
  const current = browserWindow();
  if (!current) return;
  sessionChoice = choice;
  try {
    current.localStorage.setItem(NEXORA_ANALYTICS_CONSENT_STORAGE_KEY, choice);
    sessionOnly = false;
  } catch {
    // The in-page choice still applies for this visit if browser storage is blocked.
    sessionOnly = true;
  }
  applyNexoraAnalyticsConsent(choice);
  try {
    current.dispatchEvent(new CustomEvent(NEXORA_PRIVACY_CONSENT_CHANGED_EVENT, {
      detail: { choice, preferenceVersion: 1 },
    }));
  } catch {
    // Preference persistence and analytics gating must not affect page controls.
  }
}
