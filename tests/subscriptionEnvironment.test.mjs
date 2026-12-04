import test from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveSubscriptionDatabaseTarget,
  resolveSubscriptionGatewayState,
} from '../supabase/functions/_shared/subscriptionEnvironment.mjs';

const productionUrl = 'https://zilwgiuiygqqardzutxi.supabase.co';
const retiredStagingUrl = 'https://nuwhwhlbhirzcrwzquzg.supabase.co';
const serviceRoleKey = 'test-service-role-placeholder';

const target = (authProjectUrl, gatewayMode, gatewayKeyId, authServiceKey = serviceRoleKey) =>
  resolveSubscriptionDatabaseTarget({ authProjectUrl, authServiceKey, gatewayMode, gatewayKeyId });

test('allows production Live Mode only with a production URL and rzp_live_ key prefix', () => {
  const result = target(productionUrl, 'live', 'rzp_live_example');
  assert.equal(result.allowed, true);
  assert.equal(result.mode, 'production-live');
  assert.equal(result.databaseUrl, productionUrl);
  assert.equal(result.serviceRoleKey, serviceRoleKey);
});

test('allows production Test Mode only with rzp_test_ and returns a test-only target', () => {
  const result = target(productionUrl, 'test', 'rzp_test_example');
  assert.equal(result.allowed, true);
  assert.equal(result.mode, 'production-test');
  assert.equal(result.databaseUrl, productionUrl);
  assert.equal(result.serviceRoleKey, serviceRoleKey);
});

test('does not route Test Mode to the retired staging project', () => {
  const result = target(retiredStagingUrl, 'test', 'rzp_test_example');
  assert.equal(result.allowed, false);
  assert.equal(result.mode, 'blocked');
  assert.equal(result.databaseUrl, '');
  assert.equal(result.serviceRoleKey, '');
});

test('blocks a Test key in Live Mode and a Live key in Test Mode', () => {
  assert.equal(target(productionUrl, 'live', 'rzp_test_example').allowed, false);
  assert.equal(target(productionUrl, 'test', 'rzp_live_example').allowed, false);
});

test('blocks non-production URLs, URL paths and missing service keys in either mode', () => {
  for (const result of [
    target('https://unapproved-project.supabase.co', 'test', 'rzp_test_example'),
    target(productionUrl + '/wrong', 'test', 'rzp_test_example'),
    target(productionUrl, 'test', 'rzp_test_example', ''),
    target(retiredStagingUrl, 'live', 'rzp_live_example'),
  ]) {
    assert.equal(result.allowed, false);
    assert.equal(result.mode, 'blocked');
    assert.equal(result.databaseUrl, '');
    assert.equal(result.serviceRoleKey, '');
  }
});

test('enables sandbox checkout with Test API credentials without live-release or supplier-tax approvals', () => {
  const databaseTarget = target(productionUrl, 'test', 'rzp_test_example');
  const state = resolveSubscriptionGatewayState({
    databaseTarget,
    keySecret: 'placeholder-test-key-secret',
    webhookSecret: '',
    checkoutEnabled: false,
    liveReleaseApproved: false,
    supplierTaxReady: false,
  });

  assert.equal(state.configured, true);
  assert.equal(state.webhookConfigured, false);
  assert.equal(state.checkoutReady, true);
});

test('keeps Live checkout blocked until webhook, enablement, release and tax gates are satisfied', () => {
  const databaseTarget = target(productionUrl, 'live', 'rzp_live_example');
  const base = {
    databaseTarget,
    keySecret: 'placeholder-live-key-secret',
    webhookSecret: 'placeholder-live-webhook-secret',
    checkoutEnabled: true,
    liveReleaseApproved: true,
    supplierTaxReady: true,
  };
  assert.deepEqual(resolveSubscriptionGatewayState(base), {
    configured: true,
    webhookConfigured: true,
    checkoutReady: true,
  });

  for (const override of [
    { keySecret: '' },
    { webhookSecret: '' },
    { checkoutEnabled: false },
    { liveReleaseApproved: false },
    { supplierTaxReady: false },
  ]) {
    assert.equal(resolveSubscriptionGatewayState({ ...base, ...override }).checkoutReady, false);
  }
});

test('blocks checkout when the database target is invalid even with Test API credentials', () => {
  const databaseTarget = target(retiredStagingUrl, 'test', 'rzp_test_example');
  const state = resolveSubscriptionGatewayState({
    databaseTarget,
    keySecret: 'placeholder-test-key-secret',
    webhookSecret: 'placeholder-test-webhook-secret',
    checkoutEnabled: true,
    liveReleaseApproved: true,
    supplierTaxReady: true,
  });
  assert.deepEqual(state, {
    configured: false,
    webhookConfigured: true,
    checkoutReady: false,
  });
});

test('normalizes Razorpay gateway mode casing and surrounding whitespace', () => {
  const testResult = target(productionUrl, '  TEST  ', 'rzp_test_example');
  assert.equal(testResult.allowed, true);
  assert.equal(testResult.mode, 'production-test');

  const liveResult = target(productionUrl, 'LIVE', 'rzp_live_example');
  assert.equal(liveResult.allowed, true);
  assert.equal(liveResult.mode, 'production-live');
});
