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

/** A same-origin storefront destination; query input is never a redirect URL. */
export function customerHomePath(search: string): string {
  const sites = new URLSearchParams(search).getAll('site');
  const slug = sites.length === 1 ? sites[0].trim() : '';
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(slug)
    ? '/?site=' + encodeURIComponent(slug) : '/';
}

/** Preserve only validated navigation hints when sending an authentication link. */
export function customerBookingReturnPath(search: string): string {
  const booking = requestedBookingId(search);
  if (!booking) return '';
  const params = new URLSearchParams({tab: 'bookings', booking});
  const home = customerHomePath(search);
  if (home !== '/') params.set('site', new URLSearchParams(home.slice(2)).get('site')!);
  return '/customer-app?' + params.toString();
}
