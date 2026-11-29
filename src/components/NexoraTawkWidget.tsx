import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Headset, MessageCircle, MessagesSquare } from 'lucide-react';
import { NEXORA_OFFICIAL_WHATSAPP_URL } from '../lib/whatsappContact';
import { NEXORA_KNOWLEDGE_BASE_URL } from '../lib/nexoraSupport';
import './nexoraTawkWidget.css';

export const NEXORA_TAWK_WIDGET_URL =
  'https://embed.tawk.to/6af928650ca0f03c41f84ba9/1k7ekbjg3';
const NEXORA_TAWK_WIDGET_SCRIPT_ID = 'nexora-tawk-widget-script';

type TawkWidgetApi = {
  onBeforeLoad?: () => void;
  onLoad?: () => void;
  maximize?: () => void;
  hideWidget?: () => void;
  showWidget?: () => void;
};
type TawkWidgetWindow = Window & { Tawk_API?: TawkWidgetApi; Tawk_LoadStart?: Date };

/**
 * Shared public-page support disclosure. The third-party launcher stays hidden;
 * Tawk is loaded only when a visitor asks to open Live Chat.
 */
export function NexoraTawkWidget() {
  const [openChatRequested, setOpenChatRequested] = useState(false);
  const [chatError, setChatError] = useState('');
  const openChatRequestedRef = useRef(false);
  const tawkApiRef = useRef<TawkWidgetApi | null>(null);
  const loadWidgetRef = useRef<() => void>(() => undefined);
  const supportDetailsRef = useRef<HTMLDetailsElement>(null);
  const supportSummaryRef = useRef<HTMLSummaryElement>(null);

  useEffect(() => {
    const tawkWindow = window as TawkWidgetWindow;
    const tawkApi = tawkWindow.Tawk_API ?? {};
    tawkWindow.Tawk_API = tawkApi;
    tawkApiRef.current = tawkApi;

    let isMounted = true;
    const hideDefaultLauncher = () => tawkApi.hideWidget?.();

    // Hide before the widget paints, then hide again after it has rendered.
    // The second call is a fallback for widget versions that skip onBeforeLoad.
    tawkApi.onBeforeLoad = hideDefaultLauncher;
    tawkApi.onLoad = () => {
      hideDefaultLauncher();

      if (!isMounted || !openChatRequestedRef.current || typeof tawkApi.maximize !== 'function') return;

      openChatRequestedRef.current = false;
      setOpenChatRequested(false);
      tawkApi.maximize();
      supportDetailsRef.current?.removeAttribute('open');
      supportSummaryRef.current?.focus();
    };

    function loadWidget() {
      const existingScript = document.getElementById(NEXORA_TAWK_WIDGET_SCRIPT_ID);
      if (existingScript) {
        hideDefaultLauncher();

        // The script may already have finished loading before this disclosure
        // was opened. Open immediately when the API is ready; otherwise onLoad
        // will consume the queued request above.
        if (openChatRequestedRef.current && typeof tawkApi.maximize === 'function') {
          openChatRequestedRef.current = false;
          if (isMounted) setOpenChatRequested(false);
          tawkApi.maximize();
          supportDetailsRef.current?.removeAttribute('open');
          supportSummaryRef.current?.focus();
        }
        return;
      }

      tawkWindow.Tawk_LoadStart = tawkWindow.Tawk_LoadStart ?? new Date();
      const script = document.createElement('script');
      script.id = NEXORA_TAWK_WIDGET_SCRIPT_ID;
      script.async = true;
      script.src = NEXORA_TAWK_WIDGET_URL;
      script.charset = 'UTF-8';
      script.setAttribute('crossorigin', '*');
      script.onerror = () => {
        script.remove();
        openChatRequestedRef.current = false;
        if (!isMounted) return;
        setOpenChatRequested(false);
        setChatError('Live Chat is temporarily unavailable. Please use WhatsApp Support or the Help Centre.');
      };
      document.head.appendChild(script);
    }

    loadWidgetRef.current = loadWidget;
    hideDefaultLauncher();

    return () => {
      isMounted = false;
      hideDefaultLauncher();
      if (tawkApiRef.current === tawkApi) tawkApiRef.current = null;
      loadWidgetRef.current = () => undefined;
    };
  }, []);

  const openLiveChat = useCallback(() => {
    setChatError('');
    openChatRequestedRef.current = true;
    setOpenChatRequested(true);

    const tawkApi = tawkApiRef.current;
    if (typeof tawkApi?.maximize === 'function') {
      tawkApi.hideWidget?.();
      tawkApi.maximize();
      openChatRequestedRef.current = false;
      setOpenChatRequested(false);
    } else {
      // Keep the request queued. Tawk's onLoad callback opens the chat as soon
      // as the external API becomes available.
      loadWidgetRef.current();
    }
  }, []);

  return (
    <details ref={supportDetailsRef} className="nexora-support">
      <summary
        ref={supportSummaryRef}
        className="nexora-support__trigger"
        aria-label="Contact NEXORA support options"
        aria-controls="nexora-support-panel"
      >
        <Headset size={18} aria-hidden="true" />
        <span>Contact NEXORA</span>
        <span className="nexora-support__chevron" aria-hidden="true">⌃</span>
      </summary>

      <div id="nexora-support-panel" className="nexora-support__panel">
        <p className="nexora-support__heading">How can we help you?</p>
        <ul className="nexora-support__actions">
          <li>
            <a
              className="nexora-support__action"
              href={NEXORA_OFFICIAL_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={18} aria-hidden="true" />
              <span>WhatsApp Support</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </li>
          <li>
            <button
              className="nexora-support__action"
              type="button"
              onClick={openLiveChat}
              aria-busy={openChatRequested}
              disabled={openChatRequested}
            >
              <MessagesSquare size={18} aria-hidden="true" />
              <span>{openChatRequested ? 'Connecting to Live Chat…' : 'Live Chat'}</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          </li>
          <li>
            <a
              className="nexora-support__action"
              href={NEXORA_KNOWLEDGE_BASE_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <BookOpen size={18} aria-hidden="true" />
              <span>Help Centre</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </li>
        </ul>
        {chatError && (
          <p className="nexora-support__status" role="status" aria-live="polite">
            {chatError}
          </p>
        )}
      </div>
    </details>
  );
}
