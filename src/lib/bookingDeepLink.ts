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
