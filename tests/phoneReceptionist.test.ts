import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateOutboundPreviewEligibility,
  readPhoneReceptionistFlags,
} from '../server/phoneReceptionistGuard.ts';

const validConsent = {
  granted: true,
  purpose: 'appointment_reminder' as const,
  source: 'customer_opt_in' as const,
  recordedAt: '2026-12-01T10:00:00.000Z',
};

test('phone receptionist flags default OFF and can never enable live dialling', () => {
  const flags = readPhoneReceptionistFlags({});
  assert.equal(flags.testMode, false);
  assert.equal(flags.consoleEnabled, false);
  assert.equal(flags.inboundSimulationEnabled, false);
  assert.equal(flags.outboundPreviewEnabled, false);
  assert.equal(flags.liveInboundEnabled, false);
  assert.equal(flags.liveOutboundEnabled, false);
  assert.equal(flags.callRecordingEnabled, false);
  assert.equal(flags.transcriptPersistenceEnabled, false);
});

test('TEST flags enable only the console, inbound mock and outbound preview', () => {
  const flags = readPhoneReceptionistFlags({
    NEXORA_PHONE_RECEPTIONIST_TEST_MODE: 'true',
    NEXORA_PHONE_RECEPTIONIST_CONSOLE_ENABLED: 'true',
    NEXORA_PHONE_RECEPTIONIST_INBOUND_SIMULATION: 'true',
    NEXORA_PHONE_RECEPTIONIST_OUTBOUND_PREVIEW: 'true',
  });
  assert.equal(flags.consoleEnabled, true);
  assert.equal(flags.inboundSimulationEnabled, true);
  assert.equal(flags.outboundPreviewEnabled, true);
  assert.equal(flags.liveInboundEnabled, false);
  assert.equal(flags.liveOutboundEnabled, false);
});

test('outbound preview requires purpose-specific explicit consent evidence', () => {
  const flags = readPhoneReceptionistFlags({
    NEXORA_PHONE_RECEPTIONIST_TEST_MODE: 'true',
    NEXORA_PHONE_RECEPTIONIST_OUTBOUND_PREVIEW: 'true',
  });
  const result = evaluateOutboundPreviewEligibility({
    flags,
    purpose: 'appointment_reminder',
    consent: validConsent,
    now: Date.parse('2026-12-06T10:00:00.000Z'),
  });
  assert.equal(result.eligibleForPreview, true);
  assert.equal(result.canDial, false);
  assert.deepEqual(result.reasons, []);
});

test('marketing consent does not authorize a different purpose', () => {
  const flags = readPhoneReceptionistFlags({
    NEXORA_PHONE_RECEPTIONIST_TEST_MODE: 'true',
    NEXORA_PHONE_RECEPTIONIST_OUTBOUND_PREVIEW: 'true',
  });
  const result = evaluateOutboundPreviewEligibility({
    flags,
    purpose: 'rebooking_45_day',
    consent: validConsent,
    now: Date.parse('2026-12-06T10:00:00.000Z'),
  });
  assert.equal(result.eligibleForPreview, false);
  assert.ok(result.reasons.includes('consent_purpose_mismatch'));
  assert.equal(result.canDial, false);
});

test('opt-out, revoked and expired consent block outbound previews', () => {
  const flags = readPhoneReceptionistFlags({
    NEXORA_PHONE_RECEPTIONIST_TEST_MODE: 'true',
    NEXORA_PHONE_RECEPTIONIST_OUTBOUND_PREVIEW: 'true',
  });
  const optedOut = evaluateOutboundPreviewEligibility({
    flags,
    purpose: 'appointment_reminder',
    consent: { ...validConsent, optedOut: true },
    now: Date.parse('2026-12-06T10:00:00.000Z'),
  });
  const revoked = evaluateOutboundPreviewEligibility({
    flags,
    purpose: 'appointment_reminder',
    consent: { ...validConsent, revokedAt: '2026-12-05T10:00:00.000Z' },
    now: Date.parse('2026-12-06T10:00:00.000Z'),
  });
  const expired = evaluateOutboundPreviewEligibility({
    flags,
    purpose: 'appointment_reminder',
    consent: { ...validConsent, expiresAt: '2026-12-05T10:00:00.000Z' },
    now: Date.parse('2026-12-06T10:00:00.000Z'),
  });
  assert.ok(optedOut.reasons.includes('customer_opted_out_or_revoked'));
  assert.ok(revoked.reasons.includes('customer_opted_out_or_revoked'));
  assert.ok(expired.reasons.includes('consent_expired'));
  assert.equal(optedOut.canDial, false);
  assert.equal(revoked.canDial, false);
  assert.equal(expired.canDial, false);
});

test('outbound preview is blocked unless the explicit TEST preview switch is enabled', () => {
  const flags = readPhoneReceptionistFlags({ NEXORA_PHONE_RECEPTIONIST_TEST_MODE: 'true' });
  const result = evaluateOutboundPreviewEligibility({
    flags,
    purpose: 'appointment_reminder',
    consent: validConsent,
    now: Date.parse('2026-12-06T10:00:00.000Z'),
  });
  assert.equal(result.eligibleForPreview, false);
  assert.ok(result.reasons.includes('outbound_test_preview_disabled'));
  assert.equal(result.canDial, false);
});
