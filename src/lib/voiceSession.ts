export type VoiceSurface = 'website' | 'phone';
export type VoiceProvider = 'openai' | 'sarvam';
export type VoiceMode = 'test_only';
export type VoiceSessionStatus =
  | 'idle'
  | 'requesting_permission'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'stopping'
  | 'ended'
  | 'error';

export type VoiceToolName = 'get_salon_catalogue' | 'check_availability' | 'create_test_booking';

export interface VoiceSessionConfig {
  mode: VoiceMode;
  surface: VoiceSurface;
  provider: VoiceProvider;
  enabled: boolean;
}

export interface VoiceSessionSnapshot {
  status: VoiceSessionStatus;
  sessionId: string | null;
  errorCode: string | null;
  fallbackAvailable: boolean;
  testOnly: true;
}

export type VoiceSessionEvent =
  | { type: 'REQUEST_PERMISSION' }
  | { type: 'CONNECT' }
  | { type: 'CONNECTED'; sessionId: string }
  | { type: 'LISTENING' }
  | { type: 'THINKING' }
  | { type: 'SPEAKING' }
  | { type: 'STOP' }
  | { type: 'ENDED' }
  | { type: 'FAILED'; code: string }
  | { type: 'FALLBACK' };

export interface VoiceToolRequest {
  name: VoiceToolName;
  arguments: Record<string, unknown>;
  requestId: string;
  /** Short-lived HMAC capability; used only by the OpenAI server-side TEST tool bridge. */
  scopeToken?: string;
}

export interface VoiceToolResult {
  ok: boolean;
  mode: 'test_only';
  message: string;
  calendarReserved: false;
  paymentCreated: false;
}

export interface VoiceProviderAdapter {
  readonly provider: VoiceProvider;
  start(input: {
    surface: VoiceSurface;
    mode: 'test_only';
    onEvent: (event: VoiceSessionEvent) => void;
    onPermissionGranted?: () => void;
    onToolCall: (request: VoiceToolRequest) => Promise<VoiceToolResult>;
  }): Promise<{ sessionId: string }>;
  stop(sessionId: string): Promise<void>;
}

export interface VoiceToolGateway {
  execute(request: VoiceToolRequest): Promise<VoiceToolResult>;
}

export const INITIAL_VOICE_SESSION: VoiceSessionSnapshot = {
  status: 'idle',
  sessionId: null,
  errorCode: null,
  fallbackAvailable: true,
  testOnly: true,
};

const TRANSITIONS: Record<VoiceSessionStatus, Partial<Record<VoiceSessionEvent['type'], VoiceSessionStatus>>> = {
  idle: { REQUEST_PERMISSION: 'requesting_permission', CONNECT: 'connecting', FAILED: 'error' },
  requesting_permission: { CONNECT: 'connecting', STOP: 'stopping', FAILED: 'error' },
  connecting: { CONNECTED: 'listening', STOP: 'stopping', FAILED: 'error' },
  listening: { THINKING: 'thinking', SPEAKING: 'speaking', STOP: 'stopping', FAILED: 'error' },
  thinking: { LISTENING: 'listening', SPEAKING: 'speaking', STOP: 'stopping', FAILED: 'error' },
  speaking: { LISTENING: 'listening', THINKING: 'thinking', STOP: 'stopping', FAILED: 'error' },
  stopping: { ENDED: 'ended', FAILED: 'error' },
  ended: { REQUEST_PERMISSION: 'requesting_permission', CONNECT: 'connecting' },
  error: { REQUEST_PERMISSION: 'requesting_permission', CONNECT: 'connecting', FALLBACK: 'ended' },
};

export function reduceVoiceSession(
  current: VoiceSessionSnapshot,
  event: VoiceSessionEvent,
): VoiceSessionSnapshot {
  const nextStatus = TRANSITIONS[current.status]?.[event.type];
  if (!nextStatus) return current;
  return {
    ...current,
    status: nextStatus,
    sessionId: event.type === 'CONNECTED' ? event.sessionId : event.type === 'ENDED' ? null : current.sessionId,
    errorCode: event.type === 'FAILED' ? event.code : event.type === 'FALLBACK' ? current.errorCode : null,
    fallbackAvailable: event.type === 'FAILED' || event.type === 'FALLBACK' ? true : current.fallbackAvailable,
    testOnly: true,
  };
}

const ALLOWED_TEST_TOOLS = new Set<VoiceToolName>([
  'get_salon_catalogue',
  'check_availability',
  'create_test_booking',
]);

export function isAllowedTestVoiceTool(name: string): name is VoiceToolName {
  return ALLOWED_TEST_TOOLS.has(name as VoiceToolName);
}

export function createTestVoiceToolGateway(
  execute: (request: VoiceToolRequest) => Promise<VoiceToolResult>,
): VoiceToolGateway {
  return {
    async execute(request) {
      if (!isAllowedTestVoiceTool(request.name)) {
        throw Object.assign(new Error('This voice action is disabled in TEST mode.'), {
          code: 'live_action_disabled',
        });
      }
      const result = await execute(request);
      if (result.mode !== 'test_only' || result.calendarReserved !== false || result.paymentCreated !== false) {
        throw Object.assign(new Error('The tool response violated the TEST-only contract.'), {
          code: 'unsafe_test_tool_result',
        });
      }
      return result;
    },
  };
}

export function canStartVoiceSession(config: VoiceSessionConfig): boolean {
  return config.mode === 'test_only' && config.enabled === true;
}


export interface VoiceSessionController {
  getSnapshot(): VoiceSessionSnapshot;
  start(): Promise<VoiceSessionSnapshot>;
  stop(): Promise<VoiceSessionSnapshot>;
}

export function createVoiceSessionController(
  config: VoiceSessionConfig,
  adapter: VoiceProviderAdapter,
  gateway: VoiceToolGateway,
  onChange: (snapshot: VoiceSessionSnapshot) => void = () => undefined,
): VoiceSessionController {
  let snapshot = INITIAL_VOICE_SESSION;
  const dispatch = (event: VoiceSessionEvent) => {
    snapshot = reduceVoiceSession(snapshot, event);
    onChange(snapshot);
  };

  return {
    getSnapshot: () => snapshot,
    async start() {
      if (!canStartVoiceSession(config) || adapter.provider !== config.provider) {
        dispatch({ type: 'FAILED', code: 'voice_feature_disabled' });
        return snapshot;
      }
      dispatch({ type: 'REQUEST_PERMISSION' });
      try {
        const session = await adapter.start({
          surface: config.surface,
          mode: 'test_only',
          onEvent: dispatch,
          onPermissionGranted: () => dispatch({ type: 'CONNECT' }),
          onToolCall: (request) => gateway.execute(request),
        });
        dispatch({ type: 'CONNECTED', sessionId: session.sessionId });
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code || 'provider_unavailable')
          : 'provider_unavailable';
        dispatch({ type: 'FAILED', code });
      }
      return snapshot;
    },
    async stop() {
      const sessionId = snapshot.sessionId;
      if (!sessionId) {
        dispatch({ type: 'ENDED' });
        return snapshot;
      }
      dispatch({ type: 'STOP' });
      try {
        await adapter.stop(sessionId);
        dispatch({ type: 'ENDED' });
      } catch {
        dispatch({ type: 'FAILED', code: 'session_stop_failed' });
      }
      return snapshot;
    },
  };
}
