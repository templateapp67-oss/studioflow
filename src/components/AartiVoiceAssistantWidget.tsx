import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Mic, MicOff, Sparkles, X } from 'lucide-react';

type AartiState = 'loading' | 'disabled' | 'preview' | 'ready' | 'connecting' | 'connected' | 'error';
type AartiMessage = { role: 'user' | 'assistant'; content: string };

interface AartiAgentConfig {
  org_id: string;
  workspace_id: string;
  app_id: string;
  version?: number;
  user_identifier_type: 'custom';
  user_identifier: string;
  interaction_type: 'CALL';
  input_sample_rate: 16000;
  output_sample_rate: 16000;
  agent_variables: Record<string, string>;
}

interface AartiWidgetConfig {
  enabled: boolean;
  preview?: boolean;
  mode: 'disabled' | 'preview_only' | 'test_only';
  message?: string;
  baseUrl?: string;
  scopeToken?: string;
  agentConfig?: AartiAgentConfig;
}

interface AartiVoiceSession {
  start(): Promise<void>;
  stop(): Promise<void>;
  waitForConnect?(timeoutSeconds?: number): Promise<boolean>;
  mute?(): void;
  unmute?(): void;
  isMuted?(): boolean;
}

interface AartiVoiceSdkAdapter {
  createSession(options: {
    apiKey: '';
    baseUrl: string;
    config: AartiAgentConfig;
    customHeaders: Record<string, string>;
    onState: (state: string) => void;
    onTranscript: (message: AartiMessage) => void;
  }): Promise<AartiVoiceSession>;
}

declare global {
  interface Window {
    /** Registered only by the separately reviewed Sarvam browser-SDK adapter. */
    NEXORA_AARTI_VOICE_SDK?: AartiVoiceSdkAdapter;
  }
}

const STATUS_TEXT: Record<AartiState, string> = {
  loading: 'Checking assistant availability…',
  disabled: 'Aarti is not enabled for this salon yet.',
  preview: 'Preview only — voice and microphone are not connected.',
  ready: 'Ready when you are.',
  connecting: 'Connecting to Aarti…',
  connected: 'Aarti is listening.',
  error: 'Voice connection is unavailable. Please use the normal booking page.',
};

export const AartiVoiceAssistantWidget: React.FC<{
  slug: string;
  salonName: string;
  visible?: boolean;
}> = ({ slug, salonName, visible = true }) => {
  const [config, setConfig] = useState<AartiWidgetConfig | null>(null);
  const [state, setState] = useState<AartiState>('loading');
  const [open, setOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [messages, setMessages] = useState<AartiMessage[]>([]);
  const sessionRef = useRef<AartiVoiceSession | null>(null);
  const mountedRef = useRef(true);
  const generation = useRef(0);
  const startingRef = useRef(false);

  // Invalidating an attempt prevents callbacks and pending SDK promises from
  // reviving a call after close, salon change, or unmount.
  const cancelAttempt = useCallback(async () => {
    generation.current += 1;
    startingRef.current = false;
    const current = sessionRef.current;
    sessionRef.current = null;
    if (current) await current.stop().catch(() => {});
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    setConfig(null);
    setOpen(false);
    setMuted(false);
    setMessages([]);
    if (!visible || !/^[a-z0-9][a-z0-9-]{1,79}$/.test(slug)) {
      setState('disabled');
    } else {
      setState('loading');
      void fetch('/api/aarti/config?slug=' + encodeURIComponent(slug), {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      }).then(async (response) => {
        if (!response.ok) throw new Error('Aarti configuration is unavailable.');
        return await response.json() as AartiWidgetConfig;
      }).then((next) => {
        if (!mountedRef.current || controller.signal.aborted) return;
        setConfig(next);
        setState(next.enabled ? 'ready' : next.preview ? 'preview' : 'disabled');
      }).catch(() => {
        if (mountedRef.current && !controller.signal.aborted) {
          setConfig(null);
          setState('disabled');
        }
      });
    }
    return () => {
      controller.abort();
      mountedRef.current = false;
      void cancelAttempt();
    };
  }, [slug, visible, cancelAttempt]);

  const stopSession = useCallback(async () => {
    const stopping = cancelAttempt();
    setMuted(false);
    setState(config?.enabled ? 'ready' : config?.preview ? 'preview' : 'disabled');
    await stopping;
  }, [config, cancelAttempt]);

  const closeAssistant = useCallback(() => {
    setOpen(false);
    void stopSession();
  }, [stopSession]);

  const startSession = useCallback(async () => {
    if (!config?.enabled || !config.agentConfig || !config.baseUrl || !config.scopeToken || sessionRef.current || startingRef.current) return;
    const adapter = typeof window !== 'undefined' ? window.NEXORA_AARTI_VOICE_SDK : undefined;
    if (!adapter) {
      setState('error');
      return;
    }

    const attempt = ++generation.current;
    startingRef.current = true;
    const currentAttempt = () => mountedRef.current && generation.current === attempt;
    const finish = (next: 'ready' | 'error') => {
      if (!currentAttempt()) return;
      void cancelAttempt();
      setMuted(false);
      setState(next);
    };
    setState('connecting');
    setMessages([]);
    let session: AartiVoiceSession | null = null;
    try {
      session = await adapter.createSession({
        apiKey: '',
        baseUrl: config.baseUrl,
        config: config.agentConfig,
        customHeaders: { Authorization: 'Bearer ' + config.scopeToken },
        onState: (next) => {
          if (!currentAttempt()) return;
          const normalized = String(next).toLowerCase().trim();
          if (/error|fail/.test(normalized)) finish('error');
          else if (/disconnect|closed|ended|stopped/.test(normalized)) finish('ready');
          else if (normalized === 'connecting') setState('connecting');
          else if (['connected','listening','speaking'].includes(normalized)) setState('connected');
        },
        onTranscript: (message) => {
          if (!currentAttempt() || !message?.content) return;
          const role: AartiMessage['role'] = message.role === 'user' ? 'user' : 'assistant';
          setMessages((current) => [...current, {
            role,
            content: String(message.content).slice(0, 1000),
          }].slice(-16));
        },
      });
      if (!currentAttempt()) {
        await session.stop().catch(() => {});
        return;
      }
      sessionRef.current = session;
      await session.start();
      if (!currentAttempt()) {
        await session.stop().catch(() => {});
        return;
      }
      const connected = session.waitForConnect ? await session.waitForConnect(10) : true;
      if (!currentAttempt()) {
        await session.stop().catch(() => {});
        return;
      }
      if (!connected) throw new Error('Aarti did not connect in time.');
      startingRef.current = false;
      setState('connected');
    } catch {
      if (currentAttempt()) finish('error');
      else if (session) await session.stop().catch(() => {});
    }
  }, [config, cancelAttempt]);

  const toggleMute = useCallback(() => {
    const current = sessionRef.current;
    if (!current) return;
    if (muted) current.unmute?.();
    else current.mute?.();
    setMuted(!muted);
  }, [muted]);

  if (!visible || (!config?.enabled && !config?.preview)) return null;

  return (
    <div className="fixed bottom-24 right-5 z-[97] flex flex-col items-end gap-3" data-aarti-voice-widget>
      {open && (
        <section
          role="dialog"
          aria-label={'Aarti voice assistant for ' + salonName}
          className="w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-violet-200 bg-white text-slate-900 shadow-2xl"
        >
          <header className="flex items-center justify-between gap-3 bg-violet-950 px-4 py-3 text-white">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-bold"><Sparkles size={16} /> Aarti</p>
              <p className="truncate text-xs text-violet-200">{salonName || 'Your salon assistant'}</p>
            </div>
            <button type="button" onClick={closeAssistant} className="rounded-full p-2 hover:bg-white/10" aria-label="Close Aarti assistant">
              <X size={18} />
            </button>
          </header>
          <div className="space-y-3 p-4">
            <p role="status" aria-live="polite" className="text-sm text-slate-700">{STATUS_TEXT[state]}</p>
            {state === 'preview' && (
              <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                This is a UI preview only. It does not capture audio, contact Sarvam, check live availability or create bookings.
              </p>
            )}
            {state === 'error' && (
              <p className="flex gap-2 rounded-xl bg-rose-50 p-3 text-xs leading-5 text-rose-800">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                The verified Sarvam browser adapter is not available or the voice session failed. No booking was attempted.
              </p>
            )}
            {messages.length > 0 && (
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3" aria-label="Aarti conversation transcript">
                {messages.map((message, index) => (
                  <p key={index} className="text-xs leading-5">
                    <strong>{message.role === 'user' ? 'You' : 'Aarti'}:</strong> {message.content}
                  </p>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              {state === 'connected' ? (
                <>
                  <button type="button" onClick={toggleMute} className="min-h-11 flex-1 rounded-xl border border-slate-300 px-3 text-sm font-semibold">
                    {muted ? <span className="inline-flex items-center gap-2"><Mic size={16}/> Unmute</span> : <span className="inline-flex items-center gap-2"><MicOff size={16}/> Mute</span>}
                  </button>
                  <button type="button" onClick={() => void stopSession()} className="min-h-11 flex-1 rounded-xl bg-rose-700 px-3 text-sm font-semibold text-white">
                    End voice
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void startSession()}
                  disabled={!config?.enabled || state === 'connecting' || state === 'preview'}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-700 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Mic size={17} /> {state === 'connecting' ? 'Connecting…' : 'Start voice assistant'}
                </button>
              )}
            </div>
            <p className="text-[11px] leading-4 text-slate-500">Aarti must use verified StudioFlow tools for prices and availability. This integration is TEST-only; it cannot confirm a real appointment or payment.</p>
          </div>
        </section>
      )}
      <button
        type="button"
        onClick={() => { if (open) closeAssistant(); else setOpen(true); }}
        aria-expanded={open}
        aria-label={open ? 'Close Aarti voice assistant' : 'Open Aarti voice assistant'}
        className="inline-flex min-h-14 items-center gap-2 rounded-full bg-violet-800 px-5 py-3 text-sm font-bold text-white shadow-xl transition hover:scale-105 hover:bg-violet-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-700"
      >
        <Mic size={20} aria-hidden="true" />
        <span>Talk to Aarti</span>
      </button>
    </div>
  );
};
