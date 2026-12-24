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
  widgetScript.setAttribute('data-dograh-context', JSON.stringify({
    page_url: window.location.href,
    today: new Date().toISOString().slice(0, 10)
  }));
  widgetScript.async = true;
  (document.head || document.body || document.documentElement).appendChild(widgetScript);
})();
