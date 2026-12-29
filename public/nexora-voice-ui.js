/** Presentation-only adapter: uses existing public launcher; never accesses embed credentials. */
(() => {
  if (window.location.hostname.toLowerCase() !== 'nexorasalon.online' || window.location.protocol !== 'https:') return;
  // The hosted call page belongs to the existing published public voice agent.
  // Unlike the vendor script, a noreferrer cross-origin link cannot read this
  // origin's session storage, DOM, form values or authentication tokens.
  // Only the marked public homepage gets this fallback, never the owner app.
  const homeQueryKeys = new Set(['utm_source','utm_medium','utm_campaign','utm_term','utm_content','gclid','fbclid','ref','source','campaign']);
  const publicHome = () => window.location.pathname === '/'
    && [...new URLSearchParams(window.location.search).keys()].every(key => homeQueryKeys.has(key.toLowerCase()))
    && (!window.location.hash || /^#[a-z][a-z0-9_-]*$/i.test(window.location.hash))
    && Boolean(document.getElementById('public-home-title') && document.getElementById('public-main-content'))
    && !document.querySelector('meta[name="nexora-public-tenant-storefront"][content="true"]');
  const fallbackId = 'nexora-home-voice-fallback';
  const syncHomeFallback = () => {
    const existing = document.getElementById(fallbackId);
    if (!publicHome()) { existing?.remove(); return; }
    if (existing) return;
    const link = document.createElement('a');
    link.id = fallbackId;
    link.setAttribute('href', 'https://app.dograh.com/share/tbaOjhPMno7WmgaflR7Sj2OiTwmRqINh');
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener noreferrer');
    link.setAttribute('referrerpolicy', 'no-referrer');
    link.setAttribute('aria-label', 'Talk to Khushi, NEXORA AI voice assistant (opens voice call page)');
    link.textContent = '🎙 Talk to Khushi';
    document.body.appendChild(link);
  };
  if (window.location.pathname === '/' && !document.getElementById(fallbackId)) {
    syncHomeFallback();
    // Covers delayed hydration and removal of the public document content.
    if (typeof MutationObserver === 'function') {
      new MutationObserver(syncHomeFallback).observe(document.body, { childList:true, subtree:true });
    }
  }
  // The original bootstrap is the sole authority for public route/auth eligibility.
  if (!document.getElementById('dograh-widget') || document.getElementById('nexora-voice-status')) return;
  const legacyButton = document.getElementById('nexora-plan-assistant-button');
  const legacyDisclosure = document.getElementById('nexora-dograh-disclosure');
  const legacyError = document.getElementById('nexora-dograh-error');
  const bookingLink = document.getElementById('nexora-ai-book-appointment');
  let publishedSlug = '';
  if (document.querySelector('meta[name="nexora-public-tenant-storefront"][content="true"]')) {
    try {
      const data = JSON.parse(document.getElementById('nexora-published-site-data')?.textContent || '{}');
      if (typeof data.slug === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(data.slug)) publishedSlug = data.slug;
    } catch { /* missing publication never enables a booking CTA */ }
  }
  const tenant = Boolean(publishedSlug && bookingLink?.getAttribute('href') === '/customer-app?site=' + encodeURIComponent(publishedSlug) + '&voice_booking=1');
  if (tenant) {
    document.documentElement.setAttribute('data-nexora-voice-tenant', 'true');
    if (legacyDisclosure?.firstElementChild) legacyDisclosure.firstElementChild.textContent = 'Appointments are completed in the secure booking checkout, not in the voice call.';
    bookingLink.textContent = 'Book appointment';
  } else {
    legacyDisclosure?.remove();
  }
  // Keep detached legacy controls available to the existing callback closures but never visible.
  legacyButton?.remove();
  const status = document.createElement('p');
  status.id = 'nexora-voice-status';
  status.hidden = true;
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  document.body.appendChild(status);
  const clear = () => { status.hidden = true; status.textContent = ''; };
  const renderError = () => {
    const message = legacyError?.textContent || '';
    if (/microphone access blocked\/unavailable/i.test(message)) {
      status.textContent = 'To talk, allow microphone access in your browser and tap Retry. You can still explore NEXORA without voice.';
    } else if (/voice connection could not start|voice call connect/i.test(message)) {
      status.textContent = 'Voice is temporarily unavailable. Tap Retry when ready.';
    } else { clear(); return; }
    status.hidden = false;
  };
  if (typeof MutationObserver === 'function') {
    if (legacyError) new MutationObserver(renderError).observe(legacyError,{childList:true,characterData:true,subtree:true});
    if (legacyButton) new MutationObserver(() => {
      if (/कनेक्ट हो रहा है|बातचीत समाप्त करें/.test(legacyButton.textContent || '')) clear();
    }).observe(legacyButton,{childList:true,characterData:true,subtree:true});
  }
  // No provider credentials, no call start, no screen access. Context is informational only.
  // The older salon_directory fallback also receives information-only prompt rules.
  if (!tenant) {
    let attempts = 0;
    const useInformationScope = () => {
      const api = window.DograhWidget;
      if (api && typeof api.setContext === 'function') {
        api.setContext({booking_checkout_scope:'platform_information',booking_checkout_available:false});
      } else if (++attempts < 50) window.setTimeout(useInformationScope,100);
    };
    useInformationScope();
  }
})();

