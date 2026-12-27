/**
 * Loads the Nexora Salon Dograh voice widget on the canonical website only.
 * Preview hosts and local QA runs intentionally do not contact Dograh Cloud.
 */
(() => {
  const DOGRAH_WIDGET_HOST = 'nexorasalon.online';
  if (window.location.hostname.toLowerCase() !== DOGRAH_WIDGET_HOST) return;
  if (window.location.protocol !== 'https:' || window.location.pathname !== '/' || window.location.search) return;
  const publicQueryKeys = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'ref', 'source', 'campaign']);
  const queryKeys = [...new URLSearchParams(window.location.search).keys()];
  if (window.location.protocol !== 'https:' || window.location.pathname !== '/' || queryKeys.some((key) => !publicQueryKeys.has(key.toLowerCase()))) return;
  // An auth callback fragment or stored session can cause the root router to
  // hydrate into a private workspace. Never introduce vendor JS in that case.
  if (window.location.hash && !/^#[a-z][a-z0-9_-]*$/i.test(window.location.hash)) return;
  try {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index) || '';
        if (/^(studioflow_supabase_session|sb-[a-z0-9]+-auth-token)(?:$|[.-])/i.test(key)) return;
      }
    }
  } catch {
    return; // Fail closed when browser storage is unavailable.
  }
  if (document.getElementById('dograh-widget')) return;

  const widgetScript = document.createElement('script');
  widgetScript.id = 'dograh-widget';
  widgetScript.src = 'https://app.dograh.com/embed/dograh-widget.js?token=emb_TdCPjUtp0YNpfRwoOmrFEE_0FY-uDnr6GQ4QBWOOsbU&environment=production&apiEndpoint=https://api.dograh.com';
  // Context is visitor-controlled in Dograh. Never forward URL query strings
  // or fragments, which may contain booking identifiers or temporary tokens.
  const publicPageUrl = window.location.origin + window.location.pathname;
  const todayInIndia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  widgetScript.setAttribute('data-dograh-context', JSON.stringify({
    page_url: publicPageUrl,
    today: todayInIndia
  }));
  widgetScript.async = true;
  (document.head || document.body || document.documentElement).appendChild(widgetScript);
})();
