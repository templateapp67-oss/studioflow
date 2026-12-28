import test from 'node:test';
import assert from 'node:assert/strict';
import { isVoiceBookingEntry, requestedVoiceBookingSlug } from '../src/lib/bookingDeepLink.ts';
import {
  INITIAL_VOICE_SESSION,
  canStartVoiceSession,
  createTestVoiceToolGateway,
  isAllowedTestVoiceTool,
  reduceVoiceSession,
  type VoiceSessionEvent,
} from '../src/lib/voiceSession.ts';
import {
  isAnyVoiceSurfaceEnabled,
  isVoiceProviderEnabled,
  isSarvamBrowserSdkReady,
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
  assert.equal(isSarvamBrowserSdkReady({}), false);
  assert.equal(isSarvamBrowserSdkReady({ NEXORA_VOICE_SARVAM_BROWSER_SDK_READY: 'true' }), false);
  assert.equal(isSarvamBrowserSdkReady({
    NEXORA_VOICE_TEST_MODE: 'true',
    NEXORA_VOICE_SARVAM_ENABLED: 'true',
    NEXORA_VOICE_SARVAM_BROWSER_SDK_READY: 'true',
  }), true);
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
      input.onPermissionGranted?.();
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


import { issueVoiceScopeToken, verifyVoiceScopeToken } from '../server/voiceScope.ts';
import { securityHeaders } from '../server/httpSecurityHeadersShared.js';
import { voicePhoneFixtureHandler } from '../server/voicePhoneFixture.ts';
import {
  OpenAIRealtimeBrowserAdapter,
  SarvamBrowserAdapter,
  waitForRealtimePeer,
  type OpenAIRealtimeRuntime,
} from '../src/lib/voiceProviders.ts';

test('voice scope token binds one provider, surface and salon for at most ten minutes', () => {
  const env = {
    NEXORA_VOICE_SESSION_SIGNING_SECRET: 'v'.repeat(48),
    NEXORA_VOICE_TEST_MODE: 'true',
    NEXORA_VOICE_WEBSITE_ENABLED: 'true',
    NEXORA_VOICE_OPENAI_ENABLED: 'true',
    NEXORA_VOICE_SARVAM_ENABLED: 'true',
    NEXORA_VOICE_TEST_SALON_SLUGS: 'scope-salon',
  };
  const issued = issueVoiceScopeToken('openai', 'website', 'scope-salon', env, 1_800_000_000_000);
  assert.ok(issued);
  assert.equal(issued.scope.salonSlug, 'scope-salon');
  assert.equal(verifyVoiceScopeToken(issued.token, 'openai', 'website', env, 1_800_000_100_000)?.salonSlug, 'scope-salon');
  assert.equal(verifyVoiceScopeToken(issued.token, 'sarvam', 'website', env, 1_800_000_100_000), null);
  assert.equal(verifyVoiceScopeToken(issued.token, 'openai', 'phone', env, 1_800_000_100_000), null);
  assert.equal(verifyVoiceScopeToken(issued.token, 'openai', 'website', env, 1_800_000_700_000), null);
  assert.equal(verifyVoiceScopeToken(issued.token + 'x', 'openai', 'website', env, 1_800_000_100_000), null);
  assert.equal(issueVoiceScopeToken('openai', 'website', 'not-allowed', env), null);
});

function fixtureResponse() {
  return {
    code: 200,
    body: null as Record<string, unknown> | null,
    headers: {} as Record<string, string>,
    status(code: number) { this.code = code; return this; },
    json(body: Record<string, unknown>) { this.body = body; return this; },
    setHeader(name: string, value: string) { this.headers[name] = value; return this; },
  };
}

function fixtureRequest(body: Record<string, unknown>, token = 'f'.repeat(40)) {
  return {
    method: 'POST',
    url: '/api/voice/phone/fixture',
    originalUrl: '/api/voice/phone/fixture',
    headers: { 'x-nexora-voice-test-token': token },
    body,
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
  } as never;
}

test('phone fixture uses durable shared idempotency and fails closed without the store', async () => {
  const keys = [
    'NEXORA_VOICE_TEST_MODE',
    'NEXORA_VOICE_PHONE_ENABLED',
    'NEXORA_VOICE_OPENAI_ENABLED',
    'NEXORA_VOICE_SARVAM_ENABLED',
    'NEXORA_VOICE_PHONE_FIXTURE_TOKEN',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_SECRET_KEY',
    'STUDIOFLOW_DISABLE_DISTRIBUTED_RATE_LIMIT',
  ] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const rpcStatuses = ['created', 'duplicate', 'conflict'];
  const rpcCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
  try {
    process.env.NEXORA_VOICE_TEST_MODE = 'true';
    process.env.NEXORA_VOICE_PHONE_ENABLED = 'true';
    process.env.NEXORA_VOICE_OPENAI_ENABLED = 'true';
    process.env.NEXORA_VOICE_SARVAM_ENABLED = 'false';
    process.env.NEXORA_VOICE_PHONE_FIXTURE_TOKEN = 'f'.repeat(40);
    process.env.SUPABASE_URL = 'https://zilwgiuiygqqardzutxi.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 's'.repeat(48);
    process.env.SUPABASE_SECRET_KEY = '';
    // Keep this test focused on fixture idempotency, not the generic request
    // limiter (which has its own shared-store integration and CI fallback).
    process.env.STUDIOFLOW_DISABLE_DISTRIBUTED_RATE_LIMIT = '1';

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = typeof init?.body === 'string'
        ? JSON.parse(init.body) as Record<string, unknown>
        : {};
      rpcCalls.push({ url, body });
      assert.match(url, /studioflow_voice_phone_fixture_claim$/);
      assert.match(String(body.p_key_hash), /^[0-9a-f]{64}$/);
      assert.match(String(body.p_fingerprint), /^[0-9a-f]{64}$/);
      assert.equal(body.p_ttl_seconds, 600);
      assert.equal(JSON.stringify(body).includes('fixture_call_000001'), false);
      const status = rpcStatuses.shift();
      return new Response(JSON.stringify({ status }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const event = {
      provider: 'openai',
      callId: 'fixture_call_000001',
      eventId: '11111111-1111-4111-8111-111111111111',
      event: 'call.started',
    };
    const first = fixtureResponse();
    await voicePhoneFixtureHandler(fixtureRequest(event), first as never);
    assert.equal(first.code, 200);
    assert.equal(first.body?.duplicate, false);
    assert.equal(first.body?.dialed, false);
    assert.equal(first.body?.bookingCreated, false);

    const retry = fixtureResponse();
    await voicePhoneFixtureHandler(fixtureRequest(event), retry as never);
    assert.equal(retry.code, 200);
    assert.equal(retry.body?.duplicate, true);

    const reused = fixtureResponse();
    await voicePhoneFixtureHandler(fixtureRequest({ ...event, event: 'call.ended' }), reused as never);
    assert.equal(reused.code, 409);
    assert.equal(reused.body?.code, 'fixture_event_id_reused');
    assert.equal(rpcCalls.length, 3);

    const unauthorized = fixtureResponse();
    await voicePhoneFixtureHandler(
      fixtureRequest({ ...event, eventId: '22222222-2222-4222-8222-222222222222' }, 'bad'),
      unauthorized as never,
    );
    assert.equal(unauthorized.code, 404);
    assert.equal(rpcCalls.length, 3);

    // The shared store is mandatory: missing service credentials must not be
    // papered over by a process-local Map or acknowledged as a valid event.
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const unavailable = fixtureResponse();
    await voicePhoneFixtureHandler(
      fixtureRequest({ ...event, eventId: '33333333-3333-4333-8333-333333333333' }),
      unavailable as never,
    );
    assert.equal(unavailable.code, 503);
    assert.equal(unavailable.body?.code, 'fixture_idempotency_unavailable');
    assert.equal(rpcCalls.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

function makeMockOpenAIRuntime(options: {
  permissionError?: Error;
  connected?: boolean;
  immediateTimeout?: boolean;
} = {}) {
  const stoppedTracks = { count: 0 };
  const peerState = { closed: false, listeners: new Set<(event: Event) => void>() };
  const channelState = { closed: false, messages: [] as string[], onmessage: null as ((event: MessageEvent) => void) | null };
  const audioState = { paused: false, srcObject: null as MediaStream | null };
  const fakePeer = {
    connectionState: options.connected ? 'connected' : 'connecting',
    ontrack: null as ((event: RTCTrackEvent) => void) | null,
    addTrack() {},
    createDataChannel() {
      return {
        readyState: 'open',
        set onmessage(handler: ((event: MessageEvent) => void) | null) { channelState.onmessage = handler; },
        send(value: string) { channelState.messages.push(value); },
        close() { channelState.closed = true; },
      } as unknown as RTCDataChannel;
    },
    async createOffer() { return { type: 'offer', sdp: 'offer-sdp' } as RTCSessionDescriptionInit; },
    async setLocalDescription() {},
    async setRemoteDescription() {},
    addEventListener(_name: string, listener: EventListener) { peerState.listeners.add(listener as (event: Event) => void); },
    removeEventListener(_name: string, listener: EventListener) { peerState.listeners.delete(listener as (event: Event) => void); },
    close() { peerState.closed = true; },
  } as unknown as RTCPeerConnection;
  const runtime: OpenAIRealtimeRuntime = {
    async getUserMedia() {
      if (options.permissionError) throw options.permissionError;
      return {
        getTracks: () => [{ stop: () => { stoppedTracks.count += 1; } }],
      } as unknown as MediaStream;
    },
    createPeer: () => fakePeer,
    createAudio: () => ({
      autoplay: false,
      srcObject: null,
      async play() {},
      pause() { audioState.paused = true; },
    } as unknown as HTMLAudioElement),
    async fetcher(input) {
      if (String(input).includes('/api/voice/openai/session')) {
        return new Response(JSON.stringify({
          ok: true, mode: 'test_only', clientSecret: 'short-lived-client-secret', scopeToken: 'signed-test-scope',
        }), { status: 200 });
      }
      if (String(input).includes('/v1/realtime/calls')) return new Response('answer-sdp', { status: 200 });
      throw new Error('Unexpected mock request');
    },
    randomUUID: () => 'mock-session-id',
    setTimeout(callback) {
      if (options.immediateTimeout) callback();
      return 1;
    },
    clearTimeout() {},
  };
  return { runtime, fakePeer, peerState, channelState, audioState, stoppedTracks };
}

test('OpenAI browser adapter maps denied microphone permission to a safe fallback', async () => {
  const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
  const mocks = makeMockOpenAIRuntime({ permissionError: denied });
  const adapter = new OpenAIRealtimeBrowserAdapter('scope-salon', mocks.runtime);
  await assert.rejects(
    adapter.start({
      surface: 'website', mode: 'test_only',
      onEvent() {},
      async onToolCall() { throw new Error('not used'); },
    }),
    { code: 'microphone_permission_denied' },
  );
});

test('OpenAI WebRTC timeout closes tracks, channel and peer and falls back', async () => {
  const mocks = makeMockOpenAIRuntime({ immediateTimeout: true });
  const adapter = new OpenAIRealtimeBrowserAdapter('scope-salon', mocks.runtime);
  await assert.rejects(
    adapter.start({
      surface: 'website', mode: 'test_only',
      onEvent() {},
      async onToolCall() { throw new Error('not used'); },
    }),
    { code: 'openai_webrtc_timeout' },
  );
  assert.equal(mocks.stoppedTracks.count, 1);
  assert.equal(mocks.peerState.closed, true);
  assert.equal(mocks.channelState.closed, true);
  assert.equal(mocks.audioState.paused, true);
});

test('OpenAI WebRTC start and stop clean up microphone and audio tracks', async () => {
  const mocks = makeMockOpenAIRuntime({ connected: true });
  const adapter = new OpenAIRealtimeBrowserAdapter('scope-salon', mocks.runtime);
  const started = await adapter.start({
    surface: 'website', mode: 'test_only',
    onEvent() {},
    async onToolCall() {
      return { ok: true, mode: 'test_only', message: 'TEST only', calendarReserved: false, paymentCreated: false };
    },
  });
  assert.equal(started.sessionId, 'openai-mock-session-id');
  await adapter.stop();
  assert.equal(mocks.stoppedTracks.count, 1);
  assert.equal(mocks.peerState.closed, true);
  assert.equal(mocks.channelState.closed, true);
  assert.equal(mocks.audioState.paused, true);
});

test('Sarvam adapter uses documented ConversationAgent/BrowseAudioInterface contract and stops on timeout', async () => {
  const originalFetch = globalThis.fetch;
  const previousMode = process.env.NEXORA_VOICE_TEST_MODE;
  const capturedOptions: { current?: Record<string, unknown> } = {};
  let stopCount = 0;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      enabled: true,
      mode: 'test_only',
      org_id: 'org-test',
      workspace_id: 'workspace-test',
      app_id: 'app-test',
      version: 1,
      user_identifier: 'nexora-public-storefront',
      agent_variables: { salon_slug: 'scope-salon', voice_scope_token: 'signed-scope' },
    }), { status: 200 });
    process.env.NEXORA_VOICE_TEST_MODE = 'true';
    class MockConversationAgent {
      constructor(options: Record<string, unknown>) { capturedOptions.current = options; }
      async start() {}
      async waitForConnect(seconds: number) { assert.equal(seconds, 10); return false; }
      async stop() { stopCount += 1; }
    }
    const adapter = new SarvamBrowserAdapter('scope-salon', async () => ({
      ConversationAgent: MockConversationAgent as never,
      BrowserAudioInterface: class {},
      InteractionType: { CALL: 'CALL' },
    }));
    await assert.rejects(
      adapter.start({
        surface: 'website', mode: 'test_only',
        onEvent() {},
        async onToolCall() { throw new Error('Sarvam uses its configured HTTP tool bridge'); },
      }),
      { code: 'sarvam_connect_timeout' },
    );
    assert.equal(capturedOptions.current?.apiKey, '');
    assert.equal(capturedOptions.current?.baseUrl, '/api/sarvam/');
    assert.equal(stopCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousMode === undefined) delete process.env.NEXORA_VOICE_TEST_MODE;
    else process.env.NEXORA_VOICE_TEST_MODE = previousMode;
  }
});


test('microphone permission and provider origins remain deny-by-default and route-scoped', () => {
  const denied = securityHeaders({});
  assert.match(denied['Permissions-Policy'], /microphone=\(\)/);
  assert.doesNotMatch(denied['Content-Security-Policy'], /api\.openai\.com|apps\.sarvam\.ai/);

  const allowedOpenAI = securityHeaders({ allowMicrophone: true, allowOpenAIRealtime: true });
  assert.match(allowedOpenAI['Permissions-Policy'], /microphone=\(self\)/);
  assert.match(allowedOpenAI['Content-Security-Policy'], /https:\/\/api\.openai\.com/);
  assert.doesNotMatch(allowedOpenAI['Content-Security-Policy'], /wss:\/\/apps\.sarvam\.ai/);

  const allowedSarvam = securityHeaders({ allowMicrophone: true, allowSarvamRealtime: true });
  assert.match(allowedSarvam['Permissions-Policy'], /microphone=\(self\)/);
  assert.match(allowedSarvam['Content-Security-Policy'], /wss:\/\/apps\.sarvam\.ai/);
  assert.doesNotMatch(allowedSarvam['Content-Security-Policy'], /https:\/\/api\.openai\.com/);
});


import { executeScopedVoiceTool } from '../server/voiceToolGateway.ts';

test('server voice gateway derives salon from signed scope, rejects tenant overrides and writes TEST ledger only', async () => {
  const originalFetch = globalThis.fetch;
  const keys = [
    'SUPABASE_URL',
    'NEXORA_TAWK_BOOKING_API_KEY',
    'NEXORA_VOICE_SESSION_SIGNING_SECRET',
    'NEXORA_VOICE_TEST_MODE',
    'NEXORA_VOICE_WEBSITE_ENABLED',
    'NEXORA_VOICE_OPENAI_ENABLED',
    'NEXORA_VOICE_TEST_SALON_SLUGS',
  ] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const calls: Array<{ url: string; init?: RequestInit; body?: Record<string, unknown> }> = [];
  try {
    process.env.SUPABASE_URL = 'https://zilwgiuiygqqardzutxi.supabase.co';
    process.env.NEXORA_TAWK_BOOKING_API_KEY = 't'.repeat(48);
    process.env.NEXORA_VOICE_SESSION_SIGNING_SECRET = 's'.repeat(48);
    process.env.NEXORA_VOICE_TEST_MODE = 'true';
    process.env.NEXORA_VOICE_WEBSITE_ENABLED = 'true';
    process.env.NEXORA_VOICE_OPENAI_ENABLED = 'true';
    process.env.NEXORA_VOICE_TEST_SALON_SLUGS = 'scope-salon';
    const issued = issueVoiceScopeToken('openai', 'website', 'scope-salon');
    assert.ok(issued);

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined;
      calls.push({ url: String(input), init, body });
      return new Response(JSON.stringify({
        ok: true,
        mode: 'test_only',
        testBooking: {
          id: 'test-ledger-row',
          payload: { serviceName: 'Haircut', date: '2027-02-01', time: '11:00', servicePriceINR: 500 },
        },
        idempotentRetry: false,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const rejected = await executeScopedVoiceTool({
      scope: issued.scope,
      name: 'check_availability',
      arguments: {
        serviceIds: ['service-1'],
        date: '2027-02-01',
        stylistId: 'any',
        slug: 'attacker-salon',
      },
    });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.code, 'unknown_tool_field');
    assert.equal(calls.length, 0);

    const bookingArgs = {
      serviceIds: ['service-1'],
      date: '2027-02-01',
      time: '11:00',
      stylistId: 'any',
      customerName: 'Test Customer',
      customerPhone: '9876543210',
      notes: '',
      customerConfirmed: true,
    };
    const first = await executeScopedVoiceTool({
      scope: issued.scope,
      name: 'create_test_booking',
      arguments: bookingArgs,
    });
    const retry = await executeScopedVoiceTool({
      scope: issued.scope,
      name: 'create_test_booking',
      arguments: bookingArgs,
    });

    assert.equal(first.status, 200);
    assert.equal(first.body.mode, 'test_only');
    assert.equal(first.body.calendarReserved, false);
    assert.equal(first.body.paymentCreated, false);
    assert.equal(first.body.testBookingId, 'test-ledger-row');
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /studioflow-whatsapp-booking\/test-booking$/);
    assert.equal(calls[0].body?.slug, 'scope-salon');
    assert.equal(calls[1].body?.slug, 'scope-salon');
    assert.equal(calls[0].body?.requestId, calls[1].body?.requestId);
    assert.match(String(calls[0].body?.requestId), /^[0-9a-f-]{36}$/i);
    assert.equal(first.body.calendarReserved, false);
    assert.equal(retry.body.paymentCreated, false);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});


test('OpenAI Realtime tool events forward only signed scope and return TEST tool output', async () => {
  const mocks = makeMockOpenAIRuntime({ connected: true });
  const received: Array<Record<string, unknown>> = [];
  const adapter = new OpenAIRealtimeBrowserAdapter('scope-salon', mocks.runtime);
  await adapter.start({
    surface: 'website',
    mode: 'test_only',
    onEvent() {},
    async onToolCall(request) {
      received.push(request as unknown as Record<string, unknown>);
      return {
        ok: true,
        mode: 'test_only',
        message: 'Saved as a test request only.',
        calendarReserved: false,
        paymentCreated: false,
      };
    },
  });
  assert.ok(mocks.channelState.onmessage);
  mocks.channelState.onmessage!({
    data: JSON.stringify({
      type: 'response.function_call_arguments.done',
      call_id: 'call_fixture_01',
      name: 'create_test_booking',
      arguments: JSON.stringify({ serviceIds: ['service-1'], date: '2027-02-01' }),
    }),
  } as MessageEvent);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(received.length, 1);
  assert.equal(received[0].name, 'create_test_booking');
  assert.equal(received[0].scopeToken, 'signed-test-scope');
  assert.equal(received[0].requestId, 'call_fixture_01');
  assert.equal(mocks.channelState.messages.length, 2);
  const output = JSON.parse(mocks.channelState.messages[0]) as Record<string, unknown>;
  assert.equal(output.type, 'conversation.item.create');
  const item = output.item as Record<string, unknown>;
  assert.equal(item.type, 'function_call_output');
  const result = JSON.parse(String(item.output)) as Record<string, unknown>;
  assert.equal(result.mode, 'test_only');
  assert.equal(result.calendarReserved, false);
  await adapter.stop();
});

test('Sarvam successful mocked SDK session notifies permission, waits for connect and stops once', async () => {
  const originalFetch = globalThis.fetch;
  let stopCount = 0;
  let permissionCount = 0;
  const callbacks: VoiceSessionEvent[] = [];
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      enabled: true,
      mode: 'test_only',
      org_id: 'org-test',
      workspace_id: 'workspace-test',
      app_id: 'app-test',
      version: 1,
      user_identifier: 'nexora-public-storefront',
      agent_variables: { salon_slug: 'scope-salon', voice_scope_token: 'signed-scope' },
    }), { status: 200 });
    class MockConversationAgent {
      constructor(private readonly options: Record<string, unknown>) {}
      async start() {
        const callback = this.options.startCallback;
        if (typeof callback === 'function') {
          await (callback as () => void | Promise<void>)();
        }
      }
      async waitForConnect(seconds: number) { assert.equal(seconds, 10); return true; }
      async stop() { stopCount += 1; }
    }
    const adapter = new SarvamBrowserAdapter('scope-salon', async () => ({
      ConversationAgent: MockConversationAgent as never,
      BrowserAudioInterface: class {},
      InteractionType: { CALL: 'CALL' },
    }));
    const started = await adapter.start({
      surface: 'website',
      mode: 'test_only',
      onEvent(event) { callbacks.push(event); },
      onPermissionGranted() { permissionCount += 1; },
      async onToolCall() {
        throw new Error('Sarvam tool calls are performed server-side.');
      },
    });
    assert.match(started.sessionId, /^sarvam-/);
    assert.equal(permissionCount, 1);
    await adapter.stop();
    assert.equal(stopCount, 1);
    assert.ok(callbacks.length >= 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// Voice checkout links are only public navigation hints; the real booking flow still validates availability and identity.

test('voice checkout targets exactly one valid published-salon hint and rejects demo or booking-ID routes', () => {
  assert.equal(requestedVoiceBookingSlug('?site=verified-salon&voice_booking=1'), 'verified-salon');
  assert.equal(isVoiceBookingEntry('?tab=explore&voice_booking=1'), true);
  for (const query of [
    '?site=salon&voice_booking=1&demo=1', '?site=a&site=b&voice_booking=1',
    '?site=https://evil.test&voice_booking=1', '?site=salon&voice_booking=1&voice_booking=1',
    '?site=salon&voice_booking=1&booking=private', '?site=salon',
  ]) assert.equal(requestedVoiceBookingSlug(query), '');
});
