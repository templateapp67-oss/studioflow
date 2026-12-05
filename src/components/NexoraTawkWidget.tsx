import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Headset, MessageCircle, MessagesSquare } from 'lucide-react';
import { NEXORA_OFFICIAL_WHATSAPP_URL } from '../lib/whatsappContact';
import { NEXORA_KNOWLEDGE_BASE_URL } from '../lib/nexoraSupport';
import './nexoraTawkWidget.css';

export const NEXORA_TAWK_WIDGET_URL =
  'https://embed.tawk.to/6af928650ca0f03c41f84ba9/1k7ekbjg3';
const NEXORA_TAWK_WIDGET_SCRIPT_ID = 'nexora-tawk-widget-script';

export interface NexoraTawkSalonContext {
  /** The published salon website slug used by the multi-tenant booking API. */
  slug: string;
  name: string;
  businessType: string;
  city?: string;
  whatsapp?: string;
}

type TawkWidgetApi = {
  onBeforeLoad?: () => void;
  onLoad?: () => void;
  onChatMaximized?: () => void;
  setChatInputMessage?: (message: string, callback?: (error?: unknown) => void) => void;
  __nexoraPrefilledSalonSlug?: string;
  isChatOngoing?: () => boolean;
  showWidget?: () => void;
  hideWidget?: () => void;
  setAttributes?: (
    attributes: Record<string, string>,
    callback?: (error?: unknown) => void,
  ) => void;
};
type TawkWidgetWindow = Window & { Tawk_API?: TawkWidgetApi; Tawk_LoadStart?: Date };

function getVisitorAttributes(
  salon: NexoraTawkSalonContext | undefined,
): Record<string, string> {
  if (!salon?.slug?.trim()) {
    return {
      'nexora-platform': 'NEXORA',
      'salon-context': 'nexora-public-site',
      'salon-slug': 'not-applicable',
    };
  }

  const attributes: Record<string, string> = {
    'nexora-platform': 'NEXORA',
    'salon-context': 'published-salon-site',
    'salon-slug': salon.slug.trim().slice(0, 80),
    'salon-name': (salon.name || 'Salon').trim().slice(0, 120),
    'salon-category': (salon.businessType || 'salon').trim().slice(0, 80),
    'salon-website': `${window.location.origin}${window.location.pathname}`.slice(0, 240),
  };
  const city = salon.city?.trim();
  if (city) attributes['salon-city'] = city.slice(0, 80);
  const whatsappDigits = (salon.whatsapp || '').replace(/\D/g, '');
  if (whatsappDigits.length >= 8 && whatsappDigits.length <= 15) {
    attributes['salon-whatsapp'] = `+${whatsappDigits}`;
  }
  return attributes;
}

/**
 * Shared NEXORA Tawk property widget.
 * On published salon sites it tags each visitor chat with the tenant slug and
 * public business details so the AI agent can call the multi-tenant API for
 * the correct salon. On NEXORA marketing pages it explicitly clears the
 * tenant context by marking the visit as a NEXORA public-site conversation.
 */
export function NexoraTawkWidget({
  salonContext,
}: {
  salonContext?: NexoraTawkSalonContext;
} = {}) {
  const salonSlug = salonContext?.slug?.trim() || '';
  const salonName = salonContext?.name || '';
  const businessType = salonContext?.businessType || '';
  const city = salonContext?.city || '';
  const whatsapp = salonContext?.whatsapp || '';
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
  const supportSummaryRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const tawkWindow = window as TawkWidgetWindow;
    const tawkApi = tawkWindow.Tawk_API ?? {};
    tawkWindow.Tawk_API = tawkApi;
    let pageIsActive = true;

    const applyVisitorContext = () => {
      if (!pageIsActive) return;
      tawkApi.setAttributes?.(
        getVisitorAttributes(salonSlug
          ? { slug: salonSlug, name: salonName, businessType, city, whatsapp }
          : undefined),
        () => undefined,
      );
    };

    tawkApi.customStyle = { visibility: {
      desktop: { position: 'bl', xOffset: '16px', yOffset: '16px' },
      mobile: { position: 'bl', xOffset: '12px', yOffset: '12px' },
    }};
    tawkApi.onChatMaximized = () => {
      if (!pageIsActive || !tawkApi.setChatInputMessage) return;
      if (salonSlug) {
        if (tawkApi.__nexoraPrefilledSalonSlug === salonSlug && tawkApi.isChatOngoing?.() === true) return;
        const message = [
          `Hi, I am visiting ${salonName || 'this salon'}.`,
          `NEXORA salon slug: ${salonSlug}.`,
          city ? `Salon city: ${city}.` : '',
          "Please help me with this salon's services, prices, specialists and appointment availability.",
        ].filter(Boolean).join(' ');
        tawkApi.setChatInputMessage(message, (error) => {
          if (!error) tawkApi.__nexoraPrefilledSalonSlug = salonSlug;
        });
      } else if (tawkApi.__nexoraPrefilledSalonSlug) {
        const message = "Hi, I am visiting the NEXORA platform website, not a salon booking page. Please help me with NEXORA platform information.";
        tawkApi.setChatInputMessage(message, (error) => {
          if (!error) tawkApi.__nexoraPrefilledSalonSlug = '';
        });
      }
    };
    tawkApi.onLoad = () => {
      applyVisitorContext();
      if (pageIsActive) tawkApi.showWidget?.();
      else tawkApi.hideWidget?.();
    };

    const existingScript = document.getElementById(NEXORA_TAWK_WIDGET_SCRIPT_ID);
    if (existingScript) {
      applyVisitorContext();
      tawkApi.showWidget?.();
    } else {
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

    return () => {
      pageIsActive = false;
      tawkApi.hideWidget?.();
    };
  }, [salonSlug, salonName, businessType, city, whatsapp]);

  return null;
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
