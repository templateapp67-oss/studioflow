import test from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveSubscriptionDatabaseTarget,
  resolveSubscriptionGatewayState,
} from '../supabase/functions/_shared/subscriptionEnvironment.mjs';

const productionUrl = 'https://zilwgiuiygqqardzutxi.supabase.co';
const serviceRoleKey = 'test-service-role-placeholder';

test('allows only the production Supabase project with a Razorpay Live key', () => {
  const result = resolveSubscriptionDatabaseTarget({
    authProjectUrl: productionUrl,
    authServiceKey: serviceRoleKey,
    gatewayMode: 'live',
    gatewayKeyId: 'rzp_live_example',
  });

  assert.equal(result.allowed, true);
  assert.equal(result.mode, 'production-live');
  assert.equal(result.databaseUrl, productionUrl);
  assert.equal(result.serviceRoleKey, serviceRoleKey);
});

test('blocks Razorpay Test keys against the production Supabase project', () => {
  const result = resolveSubscriptionDatabaseTarget({
    authProjectUrl: productionUrl,
    authServiceKey: serviceRoleKey,
    gatewayMode: 'test',
    gatewayKeyId: 'rzp_test_example',
  });

  assert.equal(result.allowed, false);
  assert.equal(result.mode, 'blocked');
  assert.equal(result.databaseUrl, '');
  assert.equal(result.serviceRoleKey, '');
});

test('blocks every non-production Supabase project, including Test Mode projects', () => {
  const result = resolveSubscriptionDatabaseTarget({
    authProjectUrl: 'https://nonproduction-example.supabase.co',
    authServiceKey: serviceRoleKey,
    gatewayMode: 'test',
    gatewayKeyId: 'rzp_test_example',
  });

  assert.equal(result.allowed, false);
  assert.equal(result.mode, 'blocked');
});

test('blocks a Live key when the configured gateway mode is not Live', () => {
  const result = resolveSubscriptionDatabaseTarget({
    authProjectUrl: productionUrl,
    authServiceKey: serviceRoleKey,
    gatewayMode: 'test',
    gatewayKeyId: 'rzp_live_example',
  });

  assert.equal(result.allowed, false);
});

test('blocks the production project when the key prefix is not Live', () => {
  const result = resolveSubscriptionDatabaseTarget({
    authProjectUrl: productionUrl,
    authServiceKey: serviceRoleKey,
    gatewayMode: 'live',
    gatewayKeyId: 'rzp_test_example',
  });

  assert.equal(result.allowed, false);
});

test('keeps checkout disabled when the database target is blocked, even with secrets present', () => {
  const databaseTarget = resolveSubscriptionDatabaseTarget({
    authProjectUrl: productionUrl,
    authServiceKey: serviceRoleKey,
    gatewayMode: 'test',
    gatewayKeyId: 'rzp_test_example',
  });
  const state = resolveSubscriptionGatewayState({
    databaseTarget,
    keySecret: 'placeholder-key-secret',
    webhookSecret: 'placeholder-webhook-secret',
    checkoutEnabled: true,
    liveReleaseApproved: true,
    supplierTaxReady: true,
  });

  assert.equal(state.configured, false);
  assert.equal(state.checkoutReady, false);
});
