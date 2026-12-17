import { useEffect, useRef, useState } from 'react';
import { Mic, Square, X } from 'lucide-react';
import {
  createTestVoiceToolGateway,
  createVoiceSessionController,
  INITIAL_VOICE_SESSION,
  type VoiceProvider,
  type VoiceSessionController,
  type VoiceSessionSnapshot,
} from '../lib/voiceSession';
import { OpenAIRealtimeBrowserAdapter, SarvamBrowserAdapter } from '../lib/voiceProviders';

interface VoiceConfigResponse {
  enabled?: boolean;
  mode?: 'test_only';
  providers?: VoiceProvider[];
}

interface VoiceAssistantWidgetProps {
  slug: string;
}

const STATUS_COPY: Record<VoiceSessionSnapshot['status'], string> = {
  idle: 'Test voice assistant',
  requesting_permission: 'Microphone permission required',
  connecting: 'Connecting securely…',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
  stopping: 'Stopping…',
  ended: 'Session ended',
  error: 'Voice unavailable — use the normal booking form.',
};

export default function VoiceAssistantWidget({ slug }: VoiceAssistantWidgetProps) {
  const [config, setConfig] = useState<VoiceConfigResponse | null>(null);
  const [snapshot, setSnapshot] = useState<VoiceSessionSnapshot>(INITIAL_VOICE_SESSION);
  const [expanded, setExpanded] = useState(false);
  const controller = useRef<VoiceSessionController | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const abort = new AbortController();
    // Voice configuration is only needed for an optional tool, not first paint.
    const timer = window.setTimeout(() => {
      fetch('/api/voice/config?slug=' + encodeURIComponent(slug), {
        cache: 'no-store',
        signal: abort.signal,
      })
        .then((response) => response.ok ? response.json() : null)
        .then((data: VoiceConfigResponse | null) => {
          if (mounted.current && data?.enabled === true && data.mode === 'test_only') setConfig(data);
        })
        .catch(() => undefined);
    }, 2500);
    return () => {
      mounted.current = false;
      window.clearTimeout(timer);
      abort.abort();
      void controller.current?.stop();
      controller.current = null;
    };
  }, [slug]);

  if (!config?.enabled || config.mode !== 'test_only') return null;

  const provider: VoiceProvider = config.providers?.includes('openai') ? 'openai' : 'sarvam';
  const busy = ['requesting_permission', 'connecting', 'listening', 'thinking', 'speaking', 'stopping'].includes(snapshot.status);
  const canStop = busy || (snapshot.status === 'error' && !!controller.current);

  const startSession = async () => {
    if (busy) return;
    const adapter = provider === 'openai'
      ? new OpenAIRealtimeBrowserAdapter(slug)
      : new SarvamBrowserAdapter(slug);
    const gateway = createTestVoiceToolGateway(async (request) => {
      if (provider !== 'openai' || !request.scopeToken) {
        throw Object.assign(new Error('This provider tool call is not available through the website client.'), {
          code: 'voice_tool_scope_missing',
        });
      }
      const response = await fetch('/api/voice/tools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          scopeToken: request.scopeToken,
          name: request.name,
          arguments: request.arguments,
          requestId: request.requestId,
        }),
      });
      const data = await response.json().catch(() => null) as Record<string, unknown> | null;
      return {
        ok: response.ok && data?.ok === true,
        mode: 'test_only',
        message: typeof data?.customerMessage === 'string'
          ? data.customerMessage
          : typeof data?.notice === 'string'
            ? data.notice
            : typeof data?.error === 'string'
              ? data.error
              : 'TEST tool completed. No real booking or payment was made.',
        calendarReserved: false,
        paymentCreated: false,
      };
    });
    const next = createVoiceSessionController(
      { mode: 'test_only', surface: 'website', provider, enabled: true },
      adapter,
      gateway,
      (value) => { if (mounted.current) setSnapshot(value); },
    );
    controller.current = next;
    setExpanded(true);
    await next.start();
  };

  const stopSession = async () => {
    await controller.current?.stop();
    controller.current = null;
  };

  return (
    <aside className="fixed bottom-5 left-4 z-[90] w-[min(340px,calc(100vw-2rem))]" aria-label="NEXORA test voice assistant">
      {expanded && (
        <section className="mb-3 rounded-2xl border border-violet-200 bg-white p-4 shadow-xl text-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">NEXORA Voice Assistant</p>
              <p className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-violet-700">TEST MODE · {provider}</p>
            </div>
            <button type="button" onClick={() => setExpanded(false)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100" aria-label="Close voice assistant panel">
              <X size={17} />
            </button>
          </div>
          <p className="mt-3 text-sm" role="status" aria-live="polite">{STATUS_COPY[snapshot.status]}</p>
          {snapshot.status === 'error' && (
            <p className="mt-2 text-xs text-slate-600">Your normal salon booking options remain available. This test session cannot reserve a slot or take payment.</p>
          )}
          <div className="mt-4 flex gap-2">
            {!busy && snapshot.status !== 'error' && (
              <button type="button" onClick={() => void startSession()} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-violet-700 px-4 py-3 text-sm font-semibold text-white">
                <Mic size={16} /> Start test session
              </button>
            )}
            {canStop && (
              <button type="button" onClick={() => void stopSession()} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white">
                <Square size={15} /> Stop
              </button>
            )}
            {snapshot.status === 'error' && (
              <button type="button" onClick={() => { setSnapshot(INITIAL_VOICE_SESSION); setExpanded(false); }} className="flex-1 rounded-xl border px-4 py-3 text-sm font-semibold">
                Close
              </button>
            )}
          </div>
          <p className="mt-3 text-[11px] text-slate-500">TEST only. No appointment is confirmed, no calendar slot is reserved and no payment is created.</p>
        </section>
      )}
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className="ml-auto flex items-center gap-2 rounded-full bg-violet-700 px-4 py-3 text-sm font-semibold text-white shadow-lg"
        aria-expanded={expanded}
        aria-label="Open NEXORA test voice assistant"
      >
        <Mic size={17} /> Voice assistant <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px]">TEST</span>
      </button>
    </aside>
  );
}
