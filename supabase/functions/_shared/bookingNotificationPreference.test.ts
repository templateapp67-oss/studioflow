// Runtime checks for the owner alert preference guard.
// Mirrors the other `_shared` suites (e.g. resendEmail.test.ts). Run with:
//   deno test supabase/functions/_shared/bookingNotificationPreference.test.ts
// or offline through scripts/verify-booking-notification-guard.mjs.
import {
  BOOKING_NOTIFICATION_METADATA_KEY,
  ownerBookingAlertsEnabled,
  parseBookingNotificationPreference,
  readBookingNotificationPreference,
  resolveOwnerBookingAlerts,
  suppressedReason,
} from './bookingNotificationPreference.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};
const equal = (actual: unknown, expected: unknown, message: string) => {
  if (actual !== expected) throw new Error(`${message} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
};

const checks: string[] = [];
const check = (label: string, run: () => void) => {
  run();
  checks.push(label);
};

/* ---------------------------------------------------------------- parsing */
check('booleans pass through', () => {
  equal(parseBookingNotificationPreference(true), true, 'true');
  equal(parseBookingNotificationPreference(false), false, 'false');
});
check('browser "on"/"off" strings are understood', () => {
  equal(parseBookingNotificationPreference('on'), true, 'on');
  equal(parseBookingNotificationPreference('OFF'), false, 'OFF');
  equal(parseBookingNotificationPreference(' true '), true, 'padded true');
});
check('numbers and yes/no aliases are understood', () => {
  equal(parseBookingNotificationPreference(1), true, '1');
  equal(parseBookingNotificationPreference(0), false, '0');
  equal(parseBookingNotificationPreference('yes'), true, 'yes');
  equal(parseBookingNotificationPreference('no'), false, 'no');
});
check('unknown values mean "no explicit choice"', () => {
  equal(parseBookingNotificationPreference(undefined), null, 'undefined');
  equal(parseBookingNotificationPreference(null), null, 'null');
  equal(parseBookingNotificationPreference(''), null, 'empty');
  equal(parseBookingNotificationPreference('maybe'), null, 'maybe');
  equal(parseBookingNotificationPreference(2), null, '2');
  equal(parseBookingNotificationPreference({}), null, 'object');
});

/* --------------------------------------------------------------- reading */
check('metadata is read from user_metadata', () => {
  equal(readBookingNotificationPreference({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: false } }), false, 'off');
});
check('metadata is read from raw_user_meta_data', () => {
  equal(readBookingNotificationPreference({ raw_user_meta_data: { [BOOKING_NOTIFICATION_METADATA_KEY]: true } }), true, 'on');
});
check('a missing account value is null, not false', () => {
  equal(readBookingNotificationPreference({ user_metadata: {} }), null, 'empty metadata');
  equal(readBookingNotificationPreference({}), null, 'no metadata');
  equal(readBookingNotificationPreference(null), null, 'null user');
  equal(readBookingNotificationPreference(undefined), null, 'undefined user');
});

/* -------------------------------------------------------------- decision */
check('an explicit false disables owner alerts', () => {
  equal(ownerBookingAlertsEnabled({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: false } }), false, 'disabled');
});
check('everything else stays enabled (fail open)', () => {
  equal(ownerBookingAlertsEnabled({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: true } }), true, 'on');
  equal(ownerBookingAlertsEnabled({ user_metadata: {} }), true, 'unset');
  equal(ownerBookingAlertsEnabled(null), true, 'unknown user');
});

/* ------------------------------------------------------- account lookup */
const stubClient = (response: unknown) => ({
  auth: { admin: { getUserById: async () => response as never } },
});

const lookupChecks = async () => {
  const disabled = await resolveOwnerBookingAlerts(
    stubClient({ data: { user: { user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: 'off' } } }, error: null }),
    'owner-1',
  );
  equal(disabled.enabled, false, 'explicit off resolves disabled');
  equal(disabled.explicit, true, 'explicit off is explicit');

  const unset = await resolveOwnerBookingAlerts(stubClient({ data: { user: { user_metadata: {} } }, error: null }), 'owner-2');
  equal(unset.enabled, true, 'unset resolves enabled');
  equal(unset.explicit, false, 'unset is not explicit');

  const failed = await resolveOwnerBookingAlerts(stubClient({ data: null, error: { message: 'lookup failed' } }), 'owner-3');
  equal(failed.enabled, true, 'lookup failure fails open');

  const thrown = await resolveOwnerBookingAlerts(
    { auth: { admin: { getUserById: async () => { throw new Error('network'); } } } },
    'owner-4',
  );
  equal(thrown.enabled, true, 'thrown lookup fails open');

  const noOwner = await resolveOwnerBookingAlerts(stubClient({ data: null, error: null }), '');
  equal(noOwner.enabled, true, 'anonymous booking still alerts the salon');
};

/* --------------------------- device-app three-state contract --------------------------- */
// The Nexora device app only ever sees three meaningful states. Pin their
// meaning so a sender cannot quietly change the default.
check('true allows delivery', () => {
  equal(ownerBookingAlertsEnabled({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: true } }), true, 'true');
  equal(ownerBookingAlertsEnabled({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: 'on' } }), true, "'on'");
});
check('false suppresses delivery', () => {
  equal(ownerBookingAlertsEnabled({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: false } }), false, 'false');
  equal(ownerBookingAlertsEnabled({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: 'off' } }), false, "'off'");
});
check('undefined defaults to enabled', () => {
  equal(ownerBookingAlertsEnabled({ user_metadata: {} }), true, 'missing key');
  equal(ownerBookingAlertsEnabled({}), true, 'missing metadata');
  equal(ownerBookingAlertsEnabled({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: null } }), true, 'null');
  equal(ownerBookingAlertsEnabled({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: '' } }), true, 'empty');
  equal(ownerBookingAlertsEnabled({ user_metadata: { [BOOKING_NOTIFICATION_METADATA_KEY]: 'maybe' } }), true, 'garbage');
});

check('the suppression reason is stable for log drains', () => {
  equal(suppressedReason('booking'), 'owner_booking_notifications_disabled:booking', 'booking');
  equal(suppressedReason('payment'), 'owner_booking_notifications_disabled:payment', 'payment');
});

await lookupChecks();
checks.push('owner lookup: explicit off, unset, failure and missing owner');

console.log(`ok bookingNotificationPreference — ${checks.length} groups passed`);
