export type PhoneOutboundPurpose =
  | 'appointment_confirmation'
  | 'appointment_reminder'
  | 'requested_callback'
  | 'missed_booking_follow_up'
  | 'rebooking_45_day'
  | 'customer_feedback';

export interface PhoneReceptionistFlags {
  testMode: boolean;
  consoleEnabled: boolean;
  inboundSimulationEnabled: boolean;
  outboundPreviewEnabled: boolean;
  /** Hard-coded safety boundaries; no environment variable can enable these. */
  liveInboundEnabled: false;
  liveOutboundEnabled: false;
  callRecordingEnabled: false;
  transcriptPersistenceEnabled: false;
}

export type PhoneReceptionistEnvironment = Record<string, string | undefined>;

export function readPhoneReceptionistFlags(
  env: PhoneReceptionistEnvironment = process.env,
): PhoneReceptionistFlags {
  const testMode = env.NEXORA_PHONE_RECEPTIONIST_TEST_MODE === 'true';
  return {
    testMode,
    consoleEnabled: testMode && env.NEXORA_PHONE_RECEPTIONIST_CONSOLE_ENABLED === 'true',
    inboundSimulationEnabled: testMode && env.NEXORA_PHONE_RECEPTIONIST_INBOUND_SIMULATION === 'true',
    outboundPreviewEnabled: testMode && env.NEXORA_PHONE_RECEPTIONIST_OUTBOUND_PREVIEW === 'true',
    liveInboundEnabled: false,
    liveOutboundEnabled: false,
    callRecordingEnabled: false,
    transcriptPersistenceEnabled: false,
  };
}

export interface OutboundConsentEvidence {
  granted: boolean;
  purpose: PhoneOutboundPurpose;
  source: 'customer_opt_in' | 'booking_callback_request' | 'consent_registry' | 'unknown';
  recordedAt: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
  optedOut?: boolean;
}

export interface OutboundEligibility {
  eligibleForPreview: boolean;
  canDial: false;
  reasons: string[];
}

/**
 * Checks whether a synthetic campaign preview has sufficient purpose-specific
 * consent evidence. Passing this check never authorizes a real outbound call.
 */
export function evaluateOutboundPreviewEligibility(input: {
  flags: PhoneReceptionistFlags;
  purpose: PhoneOutboundPurpose;
  consent: OutboundConsentEvidence | null;
  now?: number;
}): OutboundEligibility {
  const reasons: string[] = [];
  const now = input.now ?? Date.now();
  const consent = input.consent;

  if (!input.flags.testMode || !input.flags.outboundPreviewEnabled) {
    reasons.push('outbound_test_preview_disabled');
  }
  if (!consent || consent.granted !== true) {
    reasons.push('explicit_consent_missing');
  } else {
    if (consent.purpose !== input.purpose) reasons.push('consent_purpose_mismatch');
    if (consent.source === 'unknown') reasons.push('consent_source_unverified');
    if (consent.optedOut === true || consent.revokedAt) reasons.push('customer_opted_out_or_revoked');
    const recordedAt = Date.parse(consent.recordedAt);
    if (!Number.isFinite(recordedAt) || recordedAt > now) reasons.push('consent_timestamp_invalid');
    if (consent.expiresAt) {
      const expiresAt = Date.parse(consent.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= now) reasons.push('consent_expired');
    }
  }

  return {
    eligibleForPreview: reasons.length === 0,
    canDial: false,
    reasons,
  };
}
