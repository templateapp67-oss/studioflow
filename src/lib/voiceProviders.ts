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
  error?: string;
  code?: string;
}

export class OpenAIRealtimeBrowserAdapter implements VoiceProviderAdapter {
  readonly provider = 'openai' as const;
  private peer: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private channel: RTCDataChannel | null = null;
  private audio: HTMLAudioElement | null = null;

  constructor(private readonly salonSlug: string) {}

  async start(input: {
    surface: 'website' | 'phone';
    mode: 'test_only';
    onEvent: (event: VoiceSessionEvent) => void;
    onToolCall: (request: VoiceToolRequest) => Promise<VoiceToolResult>;
  }): Promise<{ sessionId: string }> {
    if (input.surface !== 'website' || input.mode !== 'test_only') {
      throw Object.assign(new Error('OpenAI browser adapter only supports website TEST sessions.'), {
        code: 'unsupported_voice_surface',
      });
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      throw Object.assign(new Error('This browser does not support microphone voice sessions.'), {
        code: 'browser_voice_unsupported',
      });
    }

    try {
      // Called only from the widget's explicit Start button handler.
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tokenResponse = await fetch('/api/voice/openai/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: this.salonSlug }),
      });
      const tokenData = await tokenResponse.json().catch(() => null) as ClientSecretResponse | null;
      if (!tokenResponse.ok || !tokenData?.ok || !tokenData.clientSecret) {
        throw Object.assign(new Error(tokenData?.error || 'OpenAI TEST voice session is unavailable.'), {
          code: tokenData?.code || 'openai_session_unavailable',
        });
      }

      this.peer = new RTCPeerConnection();
      this.audio = new Audio();
      this.audio.autoplay = true;
      this.peer.ontrack = (event) => {
        this.audio!.srcObject = event.streams[0];
        void this.audio!.play().catch(() => undefined);
      };
      this.stream.getTracks().forEach((track) => this.peer!.addTrack(track, this.stream!));
      this.channel = this.peer.createDataChannel('oai-events');
      this.channel.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data)) as { type?: string; error?: { code?: string } };
          if (message.type === 'response.created') input.onEvent({ type: 'THINKING' });
          if (message.type === 'response.output_audio_transcript.delta') input.onEvent({ type: 'SPEAKING' });
          if (message.type === 'response.done' || message.type === 'input_audio_buffer.speech_started') {
            input.onEvent({ type: 'LISTENING' });
          }
          if (message.type === 'error') {
            input.onEvent({ type: 'FAILED', code: message.error?.code || 'openai_realtime_error' });
          }
        } catch {
          // Ignore malformed provider events; never surface raw event payloads.
        }
      };

      const offer = await this.peer.createOffer();
      await this.peer.setLocalDescription(offer);
      const answerResponse = await fetch('https://api.openai.com/v1/realtime/calls', {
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
      await new Promise<void>((resolve, reject) => {
        const peer = this.peer!;
        if (peer.connectionState === 'connected') return resolve();
        const timeout = window.setTimeout(() => {
          peer.removeEventListener('connectionstatechange', onStateChange);
          reject(Object.assign(new Error('OpenAI WebRTC connection timed out.'), { code: 'openai_webrtc_timeout' }));
        }, 15_000);
        const onStateChange = () => {
          if (peer.connectionState === 'connected') {
            window.clearTimeout(timeout);
            peer.removeEventListener('connectionstatechange', onStateChange);
            resolve();
          } else if (peer.connectionState === 'failed' || peer.connectionState === 'closed') {
            window.clearTimeout(timeout);
            peer.removeEventListener('connectionstatechange', onStateChange);
            reject(Object.assign(new Error('OpenAI WebRTC connection failed.'), { code: 'openai_webrtc_connect_failed' }));
          }
        };
        peer.addEventListener('connectionstatechange', onStateChange);
      });
      const sessionId = 'openai-' + crypto.randomUUID();
      return { sessionId };
    } catch (error) {
      this.cleanup();
      throw error;
    }
  }

  async stop(): Promise<void> {
    try {
      if (this.channel?.readyState === 'open') {
        this.channel.send(JSON.stringify({ type: 'session.close' }));
      }
    } catch {
      // Cleanup remains authoritative even if the provider channel has closed.
    }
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
  }
}

export interface SarvamBrowserSdkSession {
  sessionId: string;
  stop(): Promise<void>;
}

export interface SarvamBrowserSdk {
  startSession(input: {
    config: Record<string, unknown>;
    onEvent: (event: VoiceSessionEvent) => void;
    onToolCall: (request: VoiceToolRequest) => Promise<VoiceToolResult>;
  }): Promise<SarvamBrowserSdkSession>;
}

export type SarvamBrowserSdkFactory = () => Promise<SarvamBrowserSdk>;

/**
 * Adapter seam for the official Sarvam browser SDK. The SDK is injected so
 * unit tests can mock it and the app never guesses at an undocumented wire
 * protocol. Until the dependency/factory is supplied, it fails with a clear
 * text-booking fallback instead of attempting a partial connection.
 */
export class SarvamBrowserAdapter implements VoiceProviderAdapter {
  readonly provider = 'sarvam' as const;
  private active: SarvamBrowserSdkSession | null = null;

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
      throw Object.assign(new Error('Sarvam browser SDK is not installed; use the text booking flow.'), {
        code: 'sarvam_browser_sdk_unavailable',
      });
    }
    const response = await fetch('/api/sarvam/config?slug=' + encodeURIComponent(this.salonSlug), {
      cache: 'no-store',
    });
    const config = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (!response.ok || config?.enabled !== true || config?.mode !== 'test_only') {
      throw Object.assign(new Error('Sarvam is not enabled for this salon TEST session.'), {
        code: 'sarvam_test_config_unavailable',
      });
    }
    const sdk = await this.sdkFactory();
    this.active = await sdk.startSession({
      config,
      onEvent: input.onEvent,
      onToolCall: input.onToolCall,
    });
    return { sessionId: this.active.sessionId };
  }

  async stop(): Promise<void> {
    const active = this.active;
    this.active = null;
    if (active) await active.stop();
  }
}
