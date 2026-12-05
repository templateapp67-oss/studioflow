import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_VOICE_SESSION,
  canStartVoiceSession,
  createTestVoiceToolGateway,
  isAllowedTestVoiceTool,
  reduceVoiceSession,
} from '../src/lib/voiceSession.ts';
import {
  isAnyVoiceSurfaceEnabled,
  isVoiceProviderEnabled,
  isVoiceSalonAllowed,
  isVoiceSurfaceEnabled,
  readVoiceFeatureFlags,
} from '../server/voiceSessionGuard.ts';

test('voice flags default closed and require explicit TEST mode plus surface/provider flags', () => {
  assert.deepEqual(readVoiceFeatureFlags({}), {
    testMode: false, websiteEnabled: false, phoneEnabled: false, openaiEnabled: false, sarvamEnabled: false,
  });
  assert.equal(isVoiceSurfaceEnabled('website', {}), false);
  assert.equal(isVoiceSurfaceEnabled('phone', {}), false);
  assert.equal(isVoiceProviderEnabled('openai', {}), false);
  assert.equal(isVoiceProviderEnabled('sarvam', {}), false);
  assert.equal(isVoiceSalonAllowed('demo-salon', {}), false);
  assert.equal(isVoiceSalonAllowed('demo-salon', { NEXORA_VOICE_TEST_SALON_SLUGS: 'demo-salon,other' }), true);
  assert.equal(isVoiceSalonAllowed('not-listed', { NEXORA_VOICE_TEST_SALON_SLUGS: 'demo-salon' }), false);
  const enabled = {
    NEXORA_VOICE_TEST_MODE: 'true',
    NEXORA_VOICE_WEBSITE_ENABLED: 'true',
    NEXORA_VOICE_OPENAI_ENABLED: 'true',
  };
  assert.equal(isVoiceSurfaceEnabled('website', enabled), true);
  assert.equal(isVoiceSurfaceEnabled('phone', enabled), false);
  assert.equal(isVoiceProviderEnabled('openai', enabled), true);
  assert.equal(isVoiceProviderEnabled('sarvam', enabled), false);
  assert.equal(isAnyVoiceSurfaceEnabled(enabled), true);
});

test('session lifecycle supports permission, connect, listen, think, speak and stop', () => {
  let state = INITIAL_VOICE_SESSION;
  state = reduceVoiceSession(state, { type: 'REQUEST_PERMISSION' });
  assert.equal(state.status, 'requesting_permission');
  state = reduceVoiceSession(state, { type: 'CONNECT' });
  assert.equal(state.status, 'connecting');
  state = reduceVoiceSession(state, { type: 'CONNECTED', sessionId: 'mock-session-1' });
  assert.equal(state.status, 'listening');
  assert.equal(state.sessionId, 'mock-session-1');
  state = reduceVoiceSession(state, { type: 'THINKING' });
  state = reduceVoiceSession(state, { type: 'SPEAKING' });
  assert.equal(state.status, 'speaking');
  state = reduceVoiceSession(state, { type: 'STOP' });
  state = reduceVoiceSession(state, { type: 'ENDED' });
  assert.equal(state.status, 'ended');
  assert.equal(state.sessionId, null);
  assert.equal(state.testOnly, true);
});

test('session failures retain a text fallback and can transition to fallback', () => {
  let state = reduceVoiceSession(INITIAL_VOICE_SESSION, { type: 'CONNECT' });
  state = reduceVoiceSession(state, { type: 'FAILED', code: 'provider_unavailable' });
  assert.equal(state.status, 'error');
  assert.equal(state.errorCode, 'provider_unavailable');
  assert.equal(state.fallbackAvailable, true);
  state = reduceVoiceSession(state, { type: 'FALLBACK' });
  assert.equal(state.status, 'ended');
});

test('only allow-listed TEST booking tools can reach the tool gateway', async () => {
  assert.equal(isAllowedTestVoiceTool('get_salon_catalogue'), true);
  assert.equal(isAllowedTestVoiceTool('check_availability'), true);
  assert.equal(isAllowedTestVoiceTool('create_test_booking'), true);
  assert.equal(isAllowedTestVoiceTool('cancel_appointment'), false);
  let invoked = 0;
  const gateway = createTestVoiceToolGateway(async () => {
    invoked += 1;
    return {
      ok: true, mode: 'test_only', message: 'Test request saved; not a booking.',
      calendarReserved: false, paymentCreated: false,
    };
  });
  const result = await gateway.execute({
    name: 'create_test_booking', requestId: 'mock-1', arguments: { serviceId: 'fixture-service' },
  });
  assert.equal(result.calendarReserved, false);
  assert.equal(result.paymentCreated, false);
  await assert.rejects(
    gateway.execute({ name: 'cancel_appointment' as never, requestId: 'mock-2', arguments: {} }),
    { code: 'live_action_disabled' },
  );
  assert.equal(invoked, 1);
});

test('tool gateway rejects provider results that claim live side effects', async () => {
  const gateway = createTestVoiceToolGateway(async () => ({
    ok: true, mode: 'test_only', message: 'bad fixture',
    calendarReserved: true as false, paymentCreated: false,
  }));
  await assert.rejects(
    gateway.execute({ name: 'check_availability', requestId: 'mock-3', arguments: {} }),
    { code: 'unsafe_test_tool_result' },
  );
});

test('session start is denied unless the explicit TEST gate is enabled', () => {
  assert.equal(canStartVoiceSession({ mode: 'test_only', surface: 'website', provider: 'openai', enabled: false }), false);
  assert.equal(canStartVoiceSession({ mode: 'test_only', surface: 'phone', provider: 'sarvam', enabled: true }), true);
});


test('mock provider completes a session and routes TEST booking tools through the gateway', async () => {
  let capturedToolCall: ((request: import('../src/lib/voiceSession.ts').VoiceToolRequest) => Promise<import('../src/lib/voiceSession.ts').VoiceToolResult>) | null = null;
  const { createVoiceSessionController } = await import('../src/lib/voiceSession.ts');
  const { createTestVoiceToolGateway } = await import('../src/lib/voiceSession.ts');
  const adapter = {
    provider: 'openai' as const,
    async start(input: {
      surface: 'website' | 'phone';
      mode: 'test_only';
      onEvent: (event: import('../src/lib/voiceSession.ts').VoiceSessionEvent) => void;
      onToolCall: (request: import('../src/lib/voiceSession.ts').VoiceToolRequest) => Promise<import('../src/lib/voiceSession.ts').VoiceToolResult>;
    }) {
      capturedToolCall = input.onToolCall;
      return { sessionId: 'mock-provider-session' };
    },
    async stop(sessionId: string) {
      assert.equal(sessionId, 'mock-provider-session');
    },
  };
  const gateway = createTestVoiceToolGateway(async (request) => ({
    ok: true, mode: 'test_only', message: 'Saved as a test request only.',
    calendarReserved: false, paymentCreated: false,
  }));
  const controller = createVoiceSessionController(
    { mode: 'test_only', surface: 'website', provider: 'openai', enabled: true },
    adapter,
    gateway,
  );
  const started = await controller.start();
  assert.equal(started.status, 'listening');
  assert.equal(started.sessionId, 'mock-provider-session');
  assert.ok(capturedToolCall);
  const toolResult = await capturedToolCall!({
    name: 'create_test_booking', requestId: 'fixture-booking-1', arguments: { serviceId: 'fixture-service' },
  });
  assert.equal(toolResult.mode, 'test_only');
  assert.equal(toolResult.calendarReserved, false);
  const stopped = await controller.stop();
  assert.equal(stopped.status, 'ended');
  assert.equal(stopped.sessionId, null);
});

test('mock provider failures produce a recoverable fallback state without network access', async () => {
  const { createVoiceSessionController } = await import('../src/lib/voiceSession.ts');
  const adapter = {
    provider: 'sarvam' as const,
    async start() {
      throw Object.assign(new Error('fixture failure'), { code: 'mock_provider_timeout' });
    },
    async stop() {},
  };
  const gateway = createTestVoiceToolGateway(async () => ({
    ok: true, mode: 'test_only', message: 'unused',
    calendarReserved: false, paymentCreated: false,
  }));
  const controller = createVoiceSessionController(
    { mode: 'test_only', surface: 'phone', provider: 'sarvam', enabled: true },
    adapter,
    gateway,
  );
  const failed = await controller.start();
  assert.equal(failed.status, 'error');
  assert.equal(failed.errorCode, 'mock_provider_timeout');
  assert.equal(failed.fallbackAvailable, true);
});


test('phone surface requires explicit TEST mode and a separate phone flag', () => {
  const env = {
    NEXORA_VOICE_TEST_MODE: 'true',
    NEXORA_VOICE_PHONE_ENABLED: 'true',
    NEXORA_VOICE_SARVAM_ENABLED: 'true',
  };
  assert.equal(isVoiceSurfaceEnabled('phone', env), true);
  assert.equal(isVoiceSurfaceEnabled('website', env), false);
  assert.equal(isVoiceProviderEnabled('sarvam', env), true);
});
