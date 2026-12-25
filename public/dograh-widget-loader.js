/**
 * Loads the Nexora Salon Dograh voice widget on the canonical website only.
 * Preview hosts and local QA runs intentionally do not contact Dograh Cloud.
 */
(() => {
  const DOGRAH_WIDGET_HOST = 'nexorasalon.online';
  if (window.location.hostname.toLowerCase() !== DOGRAH_WIDGET_HOST) return;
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
