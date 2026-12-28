/**
 * Loads the published Nexora Salon AI Receptionist widget on public Nexora
 * landing/storefront documents only. Dograh owns the generated embed token and
 * widget UI; this bootstrap adds a truthful disclosure and recoverable errors.
 */
(() => {
  const DOGRAH_WIDGET_HOST = 'nexorasalon.online';
  if (window.location.hostname.toLowerCase() !== DOGRAH_WIDGET_HOST) return;
  if (window.location.protocol !== 'https:') return;

  const isPublishedTenant = Boolean(document.querySelector(
    'meta[name="nexora-public-tenant-storefront"][content="true"]'
  ));
  const publicMarketingPaths = new Set([
    '/',
    '/pricing',
    '/salon-os',
    '/about',
    '/salon-onboarding',
    '/salon-growth',
    '/partner-rewards',
    '/growth-partner-rewards',
    '/privacy'
  ]);
  const normalizedPath = window.location.pathname.replace(/\/+$/, '') || '/';
  const isPublicMarketingPage = publicMarketingPaths.has(normalizedPath);
  if (!isPublicMarketingPage && !isPublishedTenant) return;

  const publicQueryKeys = new Set([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'gclid', 'fbclid', 'ref', 'source', 'campaign'
  ]);
  const queryKeys = [...new URLSearchParams(window.location.search).keys()];
  if (queryKeys.some((key) => !publicQueryKeys.has(key.toLowerCase())
    && !(isPublishedTenant && ['site', 's', 'subdomain'].includes(key.toLowerCase())))) return;

  // Never inject vendor code into an authenticated/app session or auth callback.
  if (window.location.hash && !/^#[a-z][a-z0-9_-]*$/i.test(window.location.hash)) return;
  try {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index) || '';
        if (/^(studioflow_supabase_session|sb-[a-z0-9]+-auth-token)(?:$|[.-])/i.test(key)) return;
      }
    }
  } catch {
    return;
  }
  if (document.getElementById('dograh-widget')) return;

  const disclosure = document.createElement('aside');
  disclosure.id = 'nexora-dograh-disclosure';
  disclosure.setAttribute('role', 'note');
  disclosure.setAttribute('aria-label', 'AI voice assistant information');
  disclosure.style.cssText = [
    'position:fixed',
    'right:16px',
    'bottom:82px',
    'z-index:2147483000',
    'width:min(290px,calc(100vw - 32px))',
    'box-sizing:border-box',
    'padding:10px 12px',
    'border:1px solid #e5e7eb',
    'border-radius:12px',
    'background:#ffffff',
    'color:#374151',
    'box-shadow:0 4px 18px rgba(15,23,42,.10)',
    'font:12px/1.45 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    'text-align:left',
    'color-scheme:light'
  ].join(';');
  const disclosureText = document.createElement('p');
  disclosureText.style.cssText = 'margin:0';
  disclosureText.textContent = 'AI voice assistant only. It cannot book or store appointments, or confirm unverified prices or hours. For confirmed bookings, use the salon’s officially published contact channels.';
  const errorText = document.createElement('p');
  errorText.id = 'nexora-dograh-error';
  errorText.setAttribute('role', 'status');
  errorText.setAttribute('aria-live', 'polite');
  errorText.style.cssText = 'display:none;margin:7px 0 0;color:#9f1239;font-weight:600';
  disclosure.appendChild(disclosureText);
  disclosure.appendChild(errorText);

  const showError = (message) => {
    errorText.textContent = message;
    errorText.style.display = 'block';
  };
  const planButton = document.createElement('button');
  planButton.id = 'nexora-plan-assistant-button';
  planButton.type = 'button';
  planButton.textContent = 'प्लान जानें — AI से बात करें';
  planButton.setAttribute('aria-label', 'Nexora SalonOS plans ke baare mein AI assistant se baat karein');
  planButton.disabled = true;
  planButton.style.cssText = [
    'position:fixed',
    'left:16px',
    'bottom:18px',
    'z-index:2147483001',
    'max-width:calc(100vw - 32px)',
    'padding:13px 18px',
    'border:0',
    'border-radius:999px',
    'background:#171717',
    'color:#ffffff',
    'box-shadow:0 6px 22px rgba(0,0,0,.22)',
    'font:600 14px/1.3 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    'cursor:pointer'
  ].join(';');

  let currentCallStatus = 'idle';
  const registerWidgetCallbacks = () => {
    const api = window.DograhWidget;
    if (!api) return false;
    planButton.disabled = false;
    if (typeof api.onStatusChange === 'function') {
      api.onStatusChange((status) => {
        currentCallStatus = status;
        planButton.textContent = status === 'connected' ? 'बातचीत समाप्त करें'
          : status === 'connecting' ? 'कनेक्ट हो रहा है…'
          : status === 'failed' ? 'फिर से बात करें'
          : 'प्लान जानें — AI से बात करें';
      });
    }
    if (typeof api.onError === 'function') {
      api.onError((error) => {
        const detail = String(error && error.message || '').toLowerCase();
        if (/permission|microphone|mic|notallowed|getusermedia|audio input|device/.test(detail)) {
          showError('Microphone access blocked/unavailable. Chrome Site Settings → Microphone ko Allow karein, phir Retry karein. / Allow microphone access in browser settings, then retry.');
        } else {
          showError('Voice connection could not start. Please check your connection and tap Retry. / Voice call connect nahi hui; connection check karke Retry karein.');
        }
      });
    }
    if (typeof api.onStatusChange === 'function') {
      api.onStatusChange((status) => {
        if (status === 'connected') {
          errorText.textContent = '';
          errorText.style.display = 'none';
        }
      });
    }
    return true;
  };

  const widgetScript = document.createElement('script');
  widgetScript.id = 'dograh-widget';
  // Existing dashboard-generated Configure Widget URL/token is preserved.
  widgetScript.src = 'https://app.dograh.com/embed/dograh-widget.js?token=emb_TdCPjUtp0YNpfRwoOmrFEE_0FY-uDnr6GQ4QBWOOsbU&environment=production&apiEndpoint=https://api.dograh.com';
  const publicPageUrl = window.location.origin + window.location.pathname;
  const todayInIndia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  widgetScript.setAttribute('data-dograh-context', JSON.stringify({
    page_url: publicPageUrl,
    today: todayInIndia
  }));
  widgetScript.async = true;
  widgetScript.addEventListener('load', () => {
    if (registerWidgetCallbacks()) return;
    let attempts = 0;
    const retry = () => {
      if (registerWidgetCallbacks() || ++attempts >= 30) return;
      window.setTimeout(retry, 100);
    };
    window.setTimeout(retry, 100);
  });
  widgetScript.addEventListener('error', () => {
    showError('Voice assistant could not load. Please refresh the page and try again. / Voice assistant load nahi hua; page refresh karke dobara try karein.');
    planButton.disabled = true;
  });
  planButton.addEventListener('click', () => {
    const api = window.DograhWidget;
    if (!api) {
      showError('Assistant abhi load ho raha hai. Kripya kuch seconds baad dobara try karein.');
      return;
    }
    try {
      if (currentCallStatus === 'connected' || currentCallStatus === 'connecting') {
        if (typeof api.end !== 'function') {
          showError('Voice session end nahi ho paaya. Floating assistant widget ka End control use karein.');
          return;
        }
        api.end();
        return;
      }
      if (typeof api.start !== 'function') {
        showError('Voice assistant start nahi ho paaya. Floating assistant button se retry karein.');
        return;
      }
      api.start();
    } catch {
      showError('Voice assistant start nahi ho paaya. Microphone permission aur internet connection check karein.');
    }
  });
  (document.head || document.body || document.documentElement).appendChild(widgetScript);
  (document.body || document.documentElement).appendChild(disclosure);
  (document.body || document.documentElement).appendChild(planButton);
})();
