/** Booking links are navigation hints, never authentication or lookup credentials. */
export function requestedBookingId(search: string): string {
  const params = new URLSearchParams(search);
  if (params.get('tab') !== 'bookings' || params.get('demo') === '1') return '';
  const ids = params.getAll('booking');
  return ids.length === 1 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ids[0])
    ? ids[0].toLowerCase() : '';
}

/** Resolve only against the signed-in customer's already-authorized records. */
export function resolveOwnedBooking<T extends {id: string; payload?: {demo?: boolean}}>(
  bookings: readonly T[], id: string, signedIn: boolean,
): T | undefined {
  if (!signedIn || !id) return undefined;
  return bookings.find(booking => booking.id.toLowerCase() === id && !booking.payload?.demo);
}

/** Return to a same-origin storefront, never an arbitrary URL from the query. */
export function customerHomePath(search: string): string {
  const sites = new URLSearchParams(search).getAll('site');
  const slug = sites.length === 1 ? sites[0].trim() : '';
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(slug)
    ? '/?site=' + encodeURIComponent(slug) : '/';
}

/** Retain only validated navigation hints for authentication redirects. */
export function customerBookingReturnPath(search: string): string {
  const booking = requestedBookingId(search);
  if (!booking) return '';
  const params = new URLSearchParams({tab: 'bookings', booking});
  const home = customerHomePath(search);
  if (home !== '/') params.set('site', new URLSearchParams(home.slice(2)).get('site')!);
  return '/customer-app?' + params.toString();
}

/** Build a same-origin password recovery callback for a validated booking. */
export function customerBookingRecoveryPath(path: string): string {
  let url: URL;
  try { url = new URL(path, 'https://nexora.invalid'); } catch { return ''; }
  if (url.origin !== 'https://nexora.invalid' || url.pathname !== '/customer-app') return '';
  const target = customerBookingReturnPath(url.search);
  if (!target) return '';
  return target + '&role=customer&recovery=1';
}

/** A navigation-only flag. It never authorizes a booking or bypasses sign-in. */
export function isVoiceBookingEntry(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.getAll('voice_booking').length === 1 && params.get('voice_booking') === '1'
    && !params.has('demo') && !params.has('booking');
}

export function requestedVoiceBookingSlug(search: string): string {
  if (!isVoiceBookingEntry(search)) return '';
  const sites = new URLSearchParams(search).getAll('site');
  return sites.length === 1 && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(sites[0]) ? sites[0] : '';
}
