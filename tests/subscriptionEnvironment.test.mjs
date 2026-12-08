import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isProductionSubscriptionOrigin,
  isScopedSubscriptionPreviewOrigin,
  subscriptionModeRequestError,
  resolveSubscriptionDatabaseTarget,
  resolveSubscriptionGatewayState,
} from '../supabase/functions/_shared/subscriptionEnvironment.mjs';

const productionUrl = 'https://zilwgiuiygqqardzutxi.supabase.co';
const retiredStagingUrl = 'https://nuwhwhlbhirzcrwzquzg.supabase.co';
const serviceRoleKey = 'test-service-role-placeholder';

const target = (authProjectUrl, gatewayMode, gatewayKeyId, authServiceKey = serviceRoleKey, requestOrigin) =>
  resolveSubscriptionDatabaseTarget({ authProjectUrl, authServiceKey, gatewayMode, gatewayKeyId, requestOrigin });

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

test('identifies only the exact production website origins', () => {
  assert.equal(isProductionSubscriptionOrigin('https://nexorasalon.online'), true);
  assert.equal(isProductionSubscriptionOrigin('https://www.nexorasalon.online'), true);
  assert.equal(isProductionSubscriptionOrigin('https://studioflow-preview-templateapp67-oss-projects.vercel.app'), false);
  assert.equal(isProductionSubscriptionOrigin('https://nexorasalon.online.evil.example'), false);
  assert.equal(isProductionSubscriptionOrigin('http://nexorasalon.online'), false);
  assert.equal(isProductionSubscriptionOrigin('https://nexorasalon.online/'), false);
});

test('allows Test API keys from the exact production website and scoped preview origins', () => {
  for (const origin of [
    'https://nexorasalon.online',
    'https://www.nexorasalon.online',
    'https://studioflow-preview-templateapp67-oss-projects.vercel.app',
  ]) {
    const result = target(productionUrl, 'test', 'rzp_test_example', serviceRoleKey, origin);
    assert.equal(result.allowed, true);
    assert.equal(result.mode, 'production-test');
    assert.equal(result.databaseUrl, productionUrl);
    assert.equal(result.serviceRoleKey, serviceRoleKey);
  }
});

test('allows a Live API key on the production site and keeps Test on its separate target mode', () => {
  const live = target(productionUrl, 'live', 'rzp_live_example', serviceRoleKey, 'https://nexorasalon.online');
  assert.equal(live.allowed, true);
  assert.equal(live.mode, 'production-live');

  const productionTest = target(productionUrl, 'test', 'rzp_test_example', serviceRoleKey, 'https://nexorasalon.online');
  assert.equal(productionTest.allowed, true);
  assert.equal(productionTest.mode, 'production-test');

  const previewTest = target(productionUrl, 'test', 'rzp_test_example', serviceRoleKey, 'https://studioflow-preview-templateapp67-oss-projects.vercel.app');
  assert.equal(previewTest.allowed, true);
  assert.equal(previewTest.mode, 'production-test');
});

test('allows Test create and verify only from exact production or scoped StudioFlow Preview origins', () => {
  const production = 'https://nexorasalon.online';
  const preview = 'https://studioflow-preview-templateapp67-oss-projects.vercel.app';
  assert.equal(isScopedSubscriptionPreviewOrigin(preview), true);
  assert.equal(isScopedSubscriptionPreviewOrigin('https://other-project-templateapp67-oss-projects.vercel.app'), false);
  assert.equal(isScopedSubscriptionPreviewOrigin('https://studioflow-preview-templateapp67-oss-projects.vercel.app/'), false);

  for (const action of ['create_order', 'verify_payment']) {
    assert.equal(subscriptionModeRequestError({ action, gatewayMode: 'test', requestOrigin: production }), null);
    assert.equal(subscriptionModeRequestError({ action, gatewayMode: 'test', requestOrigin: 'https://www.nexorasalon.online' }), null);
    assert.equal(subscriptionModeRequestError({ action, gatewayMode: 'test', requestOrigin: preview }), null);
    assert.equal(subscriptionModeRequestError({ action, gatewayMode: 'test', requestOrigin: '' }), 'TEST_CHECKOUT_PREVIEW_ORIGIN_REQUIRED');
    assert.equal(subscriptionModeRequestError({ action, gatewayMode: 'test', requestOrigin: 'https://untrusted.example' }), 'TEST_CHECKOUT_PREVIEW_ORIGIN_REQUIRED');
    assert.equal(subscriptionModeRequestError({ action, gatewayMode: 'live', requestOrigin: production }), null);
    assert.equal(subscriptionModeRequestError({ action, gatewayMode: 'unknown', requestOrigin: production }), 'PRODUCTION_REQUIRES_LIVE_RAZORPAY');
  }

  // Webhooks are handled before owner actions and remain origin-less by design.
  assert.equal(subscriptionModeRequestError({ action: 'webhook', gatewayMode: 'test', requestOrigin: '' }), null);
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
