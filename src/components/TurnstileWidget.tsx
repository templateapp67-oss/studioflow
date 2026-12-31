import { useEffect, useRef } from 'react';

/**
 * Cloudflare Turnstile widget. Renders only when VITE_TURNSTILE_SITE_KEY is
 * configured (production); without it the widget is omitted and the Edge
 * Function's fail-closed verification remains the backstop (a missing secret
 * or token there rejects the lead — see submit-landing-lead/index.ts).
 * The token is single-use: callers must read it at submit time via onToken.
 */
declare global {
  interface Window { turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => string; reset: (id?: string) => void } }
}

const SITE_KEY = (import.meta.env?.VITE_TURNSTILE_SITE_KEY as string | undefined) || '';
export const turnstileConfigured = SITE_KEY.length > 0;
// A separate registration widget must not change existing lead/booking CAPTCHA.
const REGISTRATION_SITE_KEY = (import.meta.env?.VITE_NEXORA_REGISTRATION_TURNSTILE_SITE_KEY as string | undefined) || SITE_KEY;
export const registrationTurnstileConfigured = REGISTRATION_SITE_KEY.length > 0;

export function TurnstileWidget({ onToken, action }: { onToken: (token: string) => void; action?: string }) {
  const siteKey = action === 'nexora-registration' ? REGISTRATION_SITE_KEY : SITE_KEY;
  const ref = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);
  const callback = useRef(onToken);
  callback.current = onToken;

  useEffect(() => {
    if (!siteKey || !ref.current) return;
    let cancelled = false;
    const render = () => {
      if (cancelled || !window.turnstile || !ref.current) return;
      widgetId.current = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        ...(action ? { action } : {}),
        callback: (token: string) => callback.current(token),
        'expired-callback': () => callback.current(''),
        'error-callback': () => callback.current(''),
      });
    };
    // Tokens are single-use: after a submit consumes one, DemoProvider fires
    // this event so the widget resets and can issue a fresh token on retry.
    const onReset = () => { try { window.turnstile?.reset(widgetId.current); } catch { /* widget gone */ } callback.current(''); };
    window.addEventListener('nexora-turnstile-reset', onReset);
    if (window.turnstile) { render(); return () => { cancelled = true; window.removeEventListener('nexora-turnstile-reset', onReset); }; }
    const existing = document.querySelector<HTMLScriptElement>('script[data-turnstile]');
    if (existing) { existing.addEventListener('load', render); return () => { cancelled = true; existing.removeEventListener('load', render); window.removeEventListener('nexora-turnstile-reset', onReset); }; }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true; script.defer = true; script.dataset.turnstile = '1';
    script.addEventListener('load', render);
    document.head.appendChild(script);
    return () => { cancelled = true; script.removeEventListener('load', render); window.removeEventListener('nexora-turnstile-reset', onReset); };
  }, [action, siteKey]);

  if (!siteKey) return null;
  return <div ref={ref} className="np-turnstile" aria-label="Human verification" />;
}
