import type {
  VoiceProviderAdapter,
  VoiceSessionEvent,
  VoiceToolRequest,
  VoiceToolResult,
} from './voiceSession';

interface ClientSecretResponse {
  ok: boolean;
  mode: 'test_only';
  clientSecret?: string;
  scopeToken?: string;
  error?: string;
  code?: string;
}

export interface OpenAIRealtimeRuntime {
  getUserMedia(): Promise<MediaStream>;
  createPeer(): RTCPeerConnection;
  createAudio(): HTMLAudioElement;
  fetcher(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  randomUUID(): string;
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(timer: number): void;
}

const browserOpenAIRuntime: OpenAIRealtimeRuntime = {
  getUserMedia: () => navigator.mediaDevices.getUserMedia({ audio: true }),
  createPeer: () => new RTCPeerConnection(),
  createAudio: () => new Audio(),
  fetcher: (input, init) => fetch(input, init),
  randomUUID: () => crypto.randomUUID(),
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: (timer) => window.clearTimeout(timer),
};

export async function waitForRealtimePeer(
  peer: Pick<RTCPeerConnection, 'connectionState' | 'addEventListener' | 'removeEventListener'>,
  runtime: Pick<OpenAIRealtimeRuntime, 'setTimeout' | 'clearTimeout'>,
  timeoutMs = 15_000,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let timer: number | null = null;
    let settled = false;
    const cleanup = () => {
      if (timer !== null) runtime.clearTimeout(timer);
      peer.removeEventListener('connectionstatechange', onStateChange);
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };
    const onStateChange = () => {
      if (peer.connectionState === 'connected') finish();
      else if (peer.connectionState === 'failed' || peer.connectionState === 'closed') {
        finish(Object.assign(new Error('OpenAI WebRTC connection failed.'), { code: 'openai_webrtc_connect_failed' }));
      }
    };
    peer.addEventListener('connectionstatechange', onStateChange);
    timer = runtime.setTimeout(() => {
      finish(Object.assign(new Error('OpenAI WebRTC connection timed out.'), { code: 'openai_webrtc_timeout' }));
    }, timeoutMs);
    onStateChange();
  });
}

function microphoneError(error: unknown): Error {
  const name = error && typeof error === 'object' && 'name' in error
    ? String((error as { name?: unknown }).name || '')
    : '';
  const mapped: Record<string, [string, string]> = {
    NotAllowedError: ['microphone_permission_denied', 'Microphone permission was denied. You can continue with the normal booking form.'],
    NotFoundError: ['microphone_not_found', 'No microphone was found on this device. You can continue with the normal booking form.'],
    NotReadableError: ['microphone_in_use', 'The microphone is unavailable or already in use. You can continue with the normal booking form.'],
    SecurityError: ['microphone_secure_context_required', 'Microphone access requires a secure HTTPS page.'],
  };
  const selected = mapped[name];
  return Object.assign(new Error(selected?.[1] || 'The microphone could not be started.'), {
    code: selected?.[0] || 'microphone_unavailable',
  });
}

export class OpenAIRealtimeBrowserAdapter implements VoiceProviderAdapter {
  readonly provider = 'openai' as const;
  private peer: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private channel: RTCDataChannel | null = null;
  private audio: HTMLAudioElement | null = null;
  private scopeToken = '';

  constructor(
    private readonly salonSlug: string,
    private readonly runtime: OpenAIRealtimeRuntime = browserOpenAIRuntime,
  ) {}

  async start(input: {
    surface: 'website' | 'phone';
    mode: 'test_only';
    onEvent: (event: VoiceSessionEvent) => void;
    onPermissionGranted?: () => void;
    onToolCall: (request: VoiceToolRequest) => Promise<VoiceToolResult>;
  }): Promise<{ sessionId: string }> {
    if (input.surface !== 'website' || input.mode !== 'test_only') {
      throw Object.assign(new Error('OpenAI browser adapter only supports website TEST sessions.'), {
        code: 'unsupported_voice_surface',
      });
    }

    try {
      try {
        // Invoked only from the visible Start button's user gesture.
        this.stream = await this.runtime.getUserMedia();
        input.onPermissionGranted?.();
      } catch (error) {
        throw microphoneError(error);
      }

      const tokenResponse = await this.runtime.fetcher('/api/voice/openai/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: this.salonSlug }),
      });
      const tokenData = await tokenResponse.json().catch(() => null) as ClientSecretResponse | null;
      if (!tokenResponse.ok || !tokenData?.ok || !tokenData.clientSecret || !tokenData.scopeToken) {
        throw Object.assign(new Error(tokenData?.error || 'OpenAI TEST voice session is unavailable.'), {
          code: tokenData?.code || 'openai_session_unavailable',
        });
      }
      this.scopeToken = tokenData.scopeToken;

      this.peer = this.runtime.createPeer();
      this.audio = this.runtime.createAudio();
      this.audio.autoplay = true;
      this.peer.ontrack = (event) => {
        if (!this.audio) return;
        this.audio.srcObject = event.streams[0];
        void this.audio.play().catch(() => undefined);
      };
      this.stream.getTracks().forEach((track) => this.peer!.addTrack(track, this.stream!));
      this.channel = this.peer.createDataChannel('oai-events');
      this.channel.onmessage = (event) => {
        void this.handleProviderEvent(String(event.data), input).catch(() => {
          input.onEvent({ type: 'FAILED', code: 'openai_event_handler_failed' });
        });
      };

      const offer = await this.peer.createOffer();
      await this.peer.setLocalDescription(offer);
      const answerResponse = await this.runtime.fetcher('https://api.openai.com/v1/realtime/calls', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + tokenData.clientSecret,
          'Content-Type': 'application/sdp',
        },
        body: offer.sdp || '',
      });
      if (!answerResponse.ok) {
        throw Object.assign(new Error('OpenAI could not establish the TEST voice connection.'), {
          code: 'openai_webrtc_connect_failed',
        });
      }
      const answerSdp = await answerResponse.text();
      await this.peer.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      await waitForRealtimePeer(this.peer, this.runtime, 15_000);
      return { sessionId: 'openai-' + this.runtime.randomUUID() };
    } catch (error) {
      this.cleanup();
      throw error;
    }
  }

  private async handleProviderEvent(
    raw: string,
    input: {
      onEvent: (event: VoiceSessionEvent) => void;
      onToolCall: (request: VoiceToolRequest) => Promise<VoiceToolResult>;
    },
  ): Promise<void> {
    let message: {
      type?: string;
      call_id?: string;
      name?: string;
      arguments?: string;
      error?: { code?: string };
    };
    try {
      message = JSON.parse(raw) as typeof message;
    } catch {
      return;
    }

    if (message.type === 'response.created') input.onEvent({ type: 'THINKING' });
    if (message.type === 'response.output_audio_transcript.delta') input.onEvent({ type: 'SPEAKING' });
    if (message.type === 'response.done' || message.type === 'input_audio_buffer.speech_started') {
      input.onEvent({ type: 'LISTENING' });
    }
    if (message.type === 'error') {
      input.onEvent({ type: 'FAILED', code: message.error?.code || 'openai_realtime_error' });
      return;
    }
    if (message.type !== 'response.function_call_arguments.done') return;

    const callId = typeof message.call_id === 'string' ? message.call_id : '';
    const name = message.name;
    if (!callId || (name !== 'get_salon_catalogue'
      && name !== 'check_availability'
      && name !== 'create_test_booking')) {
      return;
    }

    let args: Record<string, unknown>;
    try {
      const parsed = JSON.parse(message.arguments || '{}') as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid_arguments');
      args = parsed as Record<string, unknown>;
    } catch {
      return this.sendToolOutput(callId, {
        ok: false, mode: 'test_only', message: 'The tool arguments were invalid. Please ask the customer to retry.',
        calendarReserved: false, paymentCreated: false,
      });
    }

    input.onEvent({ type: 'THINKING' });
    let result: VoiceToolResult;
    try {
      result = await input.onToolCall({
        name,
        arguments: args,
        requestId: callId,
        scopeToken: this.scopeToken,
      });
    } catch {
      result = {
        ok: false, mode: 'test_only',
        message: 'The TEST booking service is unavailable. Continue with the normal website booking flow.',
        calendarReserved: false, paymentCreated: false,
      };
    }
    this.sendToolOutput(callId, result);
  }

  private sendToolOutput(callId: string, result: VoiceToolResult): void {
    if (!this.channel || this.channel.readyState !== 'open') return;
    this.channel.send(JSON.stringify({
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify(result),
      },
    }));
    this.channel.send(JSON.stringify({ type: 'response.create' }));
  }

  async stop(): Promise<void> {
    this.cleanup();
  }

  private cleanup(): void {
    this.channel?.close();
    this.peer?.close();
    this.stream?.getTracks().forEach((track) => track.stop());
    if (this.audio) {
      this.audio.pause();
      this.audio.srcObject = null;
    }
    this.channel = null;
    this.peer = null;
    this.stream = null;
    this.audio = null;
    this.scopeToken = '';
  }
}

/** Shape of the documented sarvam-conv-ai-sdk/browser Web SDK exports. */
export interface SarvamBrowserSdkModule {
  ConversationAgent: new (options: {
    apiKey: '';
    baseUrl: '/api/sarvam/';
    config: {
      org_id: string;
      workspace_id: string;
      app_id: string;
      version?: number;
      user_identifier: string;
      user_identifier_type: 'custom';
      interaction_type: unknown;
      input_sample_rate: number;
      output_sample_rate: number;
      agent_variables: Record<string, unknown>;
    };
    audioInterface: unknown;
    transcriptCallback?: (text: unknown) => void;
    stateCallback?: (state: unknown) => void;
    eventCallback?: (event: unknown) => void;
    startCallback?: () => void;
    endCallback?: () => void;
  }) => SarvamConversationAgent;
  BrowserAudioInterface: new () => unknown;
  InteractionType: { CALL: unknown };
}

export interface SarvamConversationAgent {
  start(): Promise<void>;
  waitForConnect(timeoutSeconds: number): Promise<boolean>;
  stop(): Promise<void>;
}

export type SarvamBrowserSdkFactory = () => Promise<SarvamBrowserSdkModule>;

function mapSarvamState(value: unknown, onEvent: (event: VoiceSessionEvent) => void): void {
  const state = String(value ?? '').toLowerCase();
  if (state.includes('listen') || state.includes('connect')) onEvent({ type: 'LISTENING' });
  else if (state.includes('think') || state.includes('process')) onEvent({ type: 'THINKING' });
  else if (state.includes('speak') || state.includes('response')) onEvent({ type: 'SPEAKING' });
  else if (state.includes('error') || state.includes('fail')) onEvent({ type: 'FAILED', code: 'sarvam_session_error' });
}

export class SarvamBrowserAdapter implements VoiceProviderAdapter {
  readonly provider = 'sarvam' as const;
  private active: SarvamConversationAgent | null = null;
  private sessionId: string | null = null;

  constructor(
    private readonly salonSlug: string,
    private readonly sdkFactory?: SarvamBrowserSdkFactory,
  ) {}

  async start(input: {
    surface: 'website' | 'phone';
    mode: 'test_only';
    onEvent: (event: VoiceSessionEvent) => void;
    onToolCall: (request: VoiceToolRequest) => Promise<VoiceToolResult>;
  }): Promise<{ sessionId: string }> {
    if (input.surface !== 'website' || input.mode !== 'test_only') {
      throw Object.assign(new Error('Sarvam browser adapter only supports website TEST sessions.'), {
        code: 'unsupported_voice_surface',
      });
    }
    if (!this.sdkFactory) {
      throw Object.assign(new Error('The pinned Sarvam browser SDK is not available in this build. Use the text booking flow.'), {
        code: 'sarvam_browser_sdk_unavailable',
      });
    }

    let agent: SarvamConversationAgent | null = null;
    try {
      const response = await fetch('/api/sarvam/config?slug=' + encodeURIComponent(this.salonSlug), {
        cache: 'no-store',
      });
      const config = await response.json().catch(() => null) as Record<string, unknown> | null;
      if (!response.ok || config?.enabled !== true || config?.mode !== 'test_only'
        || typeof config.org_id !== 'string'
        || typeof config.workspace_id !== 'string'
        || typeof config.app_id !== 'string'
        || !config.agent_variables || typeof config.agent_variables !== 'object') {
        throw Object.assign(new Error('Sarvam is not enabled for this salon TEST session.'), {
          code: 'sarvam_test_config_unavailable',
        });
      }
      const sdk = await this.sdkFactory();
      const audioInterface = new sdk.BrowserAudioInterface();
      const agentConfig = {
        org_id: config.org_id,
        workspace_id: config.workspace_id,
        app_id: config.app_id,
        ...(typeof config.version === 'number' ? { version: config.version } : {}),
        user_identifier: typeof config.user_identifier === 'string' ? config.user_identifier : 'nexora-test-storefront',
        user_identifier_type: 'custom' as const,
        interaction_type: sdk.InteractionType.CALL,
        input_sample_rate: 16000,
        output_sample_rate: 16000,
        agent_variables: config.agent_variables as Record<string, unknown>,
      };
      agent = new sdk.ConversationAgent({
        apiKey: '',
        baseUrl: '/api/sarvam/',
        config: agentConfig,
        audioInterface,
        transcriptCallback: () => undefined,
        stateCallback: (state) => mapSarvamState(state, input.onEvent),
        eventCallback: (event) => {
          const candidate = event && typeof event === 'object' ? event as Record<string, unknown> : {};
          if (candidate.type === 'error') input.onEvent({ type: 'FAILED', code: 'sarvam_session_error' });
        },
        startCallback: () => input.onEvent({ type: 'LISTENING' }),
        endCallback: () => input.onEvent({ type: 'ENDED' }),
      });
      this.active = agent;
      await agent.start();
      input.onPermissionGranted?.();
      const connected = await agent.waitForConnect(10);
      if (!connected) {
        await agent.stop();
        this.active = null;
        throw Object.assign(new Error('Sarvam voice session did not connect in time.'), {
          code: 'sarvam_connect_timeout',
        });
      }
      this.sessionId = 'sarvam-' + crypto.randomUUID();
      return { sessionId: this.sessionId };
    } catch (error) {
      if (agent) await agent.stop().catch(() => undefined);
      this.active = null;
      this.sessionId = null;
      const name = error && typeof error === 'object' && 'name' in error
        ? String((error as { name?: unknown }).name || '')
        : '';
      if (name === 'NotAllowedError' || name === 'NotFoundError' || name === 'NotReadableError' || name === 'SecurityError') {
        throw microphoneError(error);
      }
      throw error;
    }
  }

  async stop(): Promise<void> {
    const active = this.active;
    this.active = null;
    this.sessionId = null;
    if (active) await active.stop();
  }
}
