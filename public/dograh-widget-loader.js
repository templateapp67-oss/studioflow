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

  // Use only the published SSR projection, never drafts, browser storage, or
  // customer records. Dograh's page context is a display hint, not trusted
  // authorization or live price/availability evidence.
  const clean = (value, max = 100) => typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const list = value => Array.isArray(value) ? value : [];
  const byteSize = value => new TextEncoder().encode(value).length;
  const packRows = (rows, limit = 1350) => {
    const chunks = [];
    let current = [];
    for (const row of rows) {
      if (byteSize(JSON.stringify([row])) > limit) continue;
      if (byteSize(JSON.stringify([...current, row])) > limit) {
        chunks.push(JSON.stringify(current));
        current = [];
      }
      current.push(row);
    }
    if (current.length) chunks.push(JSON.stringify(current));
    return chunks;
  };
  const salonContext = (site, slug) => {
    const profile = record(site.profile);
    const isClinic = profile.businessType === 'skincare_clinic';
    const branchRows = list(profile.branches).filter(branch => branch && branch.isActive === true);
    const branches = new Map(branchRows.map(branch => [branch.id, clean(branch.name, 70)]));
    let hidden = [];
    try { hidden = list(JSON.parse(profile.sectionHeadings?.clinicHiddenServices || '[]')); } catch { /* invalid setting */ }
    const services = [...list(site.services), ...(isClinic ? list(profile.clinicEnquiryServices) : [])];
    const seen = new Set();
    const rows = [];
    for (const service of services) {
      if (!service || !clean(service.name) || service.mensHidden === true || service.clinicDemoData === true || hidden.includes(service.id) || seen.has(service.id)) continue;
      if (isClinic && !(service.clinicServiceApproved === true && service.clinicPublicationStatus === 'published')) continue;
      seen.add(service.id);
      const verifiedClinicFee = !isClinic || (service.clinicFeeStatus === 'verified' && service.clinicPriceVerified === true);
      const price = verifiedClinicFee && typeof service.price === 'number' && Number.isFinite(service.price) && service.price >= 0 ? service.price : null;
      const locations = list(service.branchIds);
      const row = [clean(service.name), price, service.showDuration !== false && Number.isFinite(service.durationMinutes) && service.durationMinutes > 0 ? service.durationMinutes : null];
      if (locations.length) row.push(locations.map(id => branches.get(id) || 'check branch in checkout').slice(0, 5).join(', '));
      rows.push(row);
    }
    const hourlyRows = branchRows.slice(0, 12).map(branch => [
      clean(branch.name, 70), clean(branch.address, 120), clean(branch.city, 50),
      list(branch.operatingHours).filter(day => day && day.enabled === true && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(day.fromTime) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(day.toTime)).map(day => [clean(day.day, 12), day.fromTime, day.toTime])
    ]);
    const hours = ['workingHoursMonFri', 'workingHoursTue', 'workingHoursSat', 'workingHoursSun']
      .map(key => [key, clean(profile[key], 80)]).filter(row => row[1]);
    // The public snapshot may be stale or incomplete. Never invent hours or
    // assert open-now, availability, discounts, or confirmed prices from it.
    const publicPhone = value => {
      const text = clean(value, 32);
      return /^\+?[0-9 ().-]+$/.test(text) && text.replace(/\D/g, '').length >= 10 && text.replace(/\D/g, '').length <= 15 ? text : '';
    };
    const details = {name: clean(profile.businessName, 100), category: clean(profile.businessType, 40),
      address: clean(profile.address, 160), city: clean(profile.city, 70), listed_hours: hours, phone: publicPhone(profile.phone), whatsapp: publicPhone(profile.whatsapp)};
    const serviceChunks = packRows(rows);
    const branchChunks = packRows(hourlyRows);
    const team = list(site.stylists).filter(person => person && person.isTemplateSeed !== true && person.status !== 'Inactive' && (!person.accessRole || person.accessRole === 'Service Provider (Assigned)') && clean(person.name))
      .map(person => [clean(person.name, 70), clean(person.role, 70)]);
    const teamChunks = packRows(team, 850);
    const result = {
      salon_slug: slug,
      salon_display_name: details.name || 'this salon',
      salon_details: JSON.stringify(details),
      salon_services_1: serviceChunks[0] || '[]',
      salon_services_2: serviceChunks[1] || '[]',
      salon_services_3: serviceChunks[2] || '[]',
      salon_branches: branchChunks[0] || '[]',
      salon_team: teamChunks[0] || '[]',
      salon_list_partial: serviceChunks.length > 3 || rows.length < services.length || branchChunks.length > 1 || branchRows.length > 12 || teamChunks.length > 1
    };
    // Leave room for the scope/date/page URL and JSON escaping within Dograh's 8 KB limit.
    for (const key of ['salon_services_3', 'salon_team', 'salon_services_2', 'salon_branches', 'salon_services_1']) {
      if (byteSize(JSON.stringify(result)) <= 6500) break;
      result[key] = '[]';
      result.salon_list_partial = true;
    }
    return result;
  };

  // The SSR payload is emitted only after a published salon lookup. Never derive a salon from caller input or an arbitrary URL query.
  let bookingSlug = '';
  let tenantContext = {};
  if (isPublishedTenant) {
    try {
      const published = JSON.parse(document.getElementById('nexora-published-site-data')?.textContent || '{}');
      if (typeof published.slug === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(published.slug)) {
        bookingSlug = published.slug;
        tenantContext = salonContext(record(published.site), bookingSlug);
      }
    } catch { /* a missing/invalid published payload must not select a salon */ }
  }
  // Fixed same-origin customer booking destination: no external URL, identity, or booking ID from the voice provider.
  const bookingPath = bookingSlug
    ? '/customer-app?site=' + encodeURIComponent(bookingSlug) + '&voice_booking=1'
    : '/customer-app?tab=explore&voice_booking=1';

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
  disclosureText.textContent = 'AI voice assistant can guide you to book. Select a verified service and live time slot, enter your details securely, and pay a 25% advance in the booking checkout. Confirmation follows verified payment.';
  const bookLink = document.createElement('a');
  bookLink.id = 'nexora-ai-book-appointment';
  bookLink.setAttribute('href', bookingPath);
  bookLink.textContent = bookingSlug ? 'Book appointment · 25% advance' : 'Find a salon & book';
  bookLink.style.cssText = 'display:block;margin-top:8px;padding:8px 10px;text-align:center;border-radius:8px;background:#171717;color:#fff;font-weight:600;text-decoration:none';
  const errorText = document.createElement('p');
  errorText.id = 'nexora-dograh-error';
  errorText.setAttribute('role', 'status');
  errorText.setAttribute('aria-live', 'polite');
  errorText.style.cssText = 'display:none;margin:7px 0 0;color:#9f1239;font-weight:600';
  disclosure.appendChild(disclosureText);
  disclosure.appendChild(bookLink);
  disclosure.appendChild(errorText);

  const showError = (message) => {
    errorText.textContent = message;
    errorText.style.display = 'block';
  };
  const planButton = document.createElement('button');
  planButton.id = 'nexora-plan-assistant-button';
  planButton.type = 'button';
  const assistantLabel = bookingSlug ? 'सैलून AI रिसेप्शनिस्ट से बात करें' : 'प्लान जानें — AI से बात करें';
  planButton.textContent = assistantLabel;
  planButton.setAttribute('aria-label', bookingSlug ? 'Salon AI receptionist se baat karein' : 'Nexora SalonOS plans ke baare mein AI assistant se baat karein');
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

  const bookingEnabled = Boolean(bookingSlug || (!isPublishedTenant && normalizedPath === '/'));
  let currentCallStatus = 'idle';
  const updateBookingAction = status => {
    if (bookingEnabled && status === 'connected') disclosure.setAttribute('data-voice-booking-active', 'true');
    else disclosure.removeAttribute('data-voice-booking-active');
  };
  const registerWidgetCallbacks = () => {
    const api = window.DograhWidget;
    if (!api) return false;
    planButton.disabled = false;
    if (typeof api.onStatusChange === 'function') {
      api.onStatusChange((status) => {
        currentCallStatus = status;
        updateBookingAction(status);
        if (status === 'connected') {
          errorText.textContent = '';
          errorText.style.display = 'none';
        }
        planButton.textContent = status === 'connected' ? 'बातचीत समाप्त करें'
          : status === 'connecting' ? 'कनेक्ट हो रहा है…'
          : status === 'failed' ? 'फिर से बात करें'
          : assistantLabel;
      });
    }
    if (typeof api.onCallEnd === 'function') api.onCallEnd(() => updateBookingAction('idle'));
    if (typeof api.onError === 'function') {
      api.onError((error) => {
        updateBookingAction('failed');
        const detail = String(error && error.message || '').toLowerCase();
        if (/permission|microphone|mic|notallowed|getusermedia|audio input|device/.test(detail)) {
          showError('Microphone access blocked/unavailable. Chrome Site Settings → Microphone ko Allow karein, phir Retry karein. / Allow microphone access in browser settings, then retry.');
        } else {
          showError('Voice connection could not start. Please check your connection and tap Retry. / Voice call connect nahi hui; connection check karke Retry karein.');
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
    today: todayInIndia,
    booking_checkout_available: bookingEnabled,
    booking_checkout_scope: bookingSlug ? 'published_salon' : bookingEnabled ? 'salon_directory' : 'platform_information',
    ...tenantContext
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
