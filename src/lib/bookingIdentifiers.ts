export type BookingIdentifierFields = {
  bookingReference?: string;
  slotPassCode?: string;
};

type BookingRow = Record<string, unknown> & {
  payload?: unknown;
  booking_reference?: unknown;
  slot_pass_code?: unknown;
  bookingReference?: unknown;
  slotPassCode?: unknown;
};

const nonEmptyString = (...values: unknown[]): string | undefined => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
};

/**
 * Normalize identifier fields from database rows and legacy RPC payloads.
 * Missing fields remain undefined so historical bookings stay compatible.
 */
export function normalizeBookingIdentifiers<T extends object>(input: T): T & BookingIdentifierFields {
  const safeInput = input && typeof input === 'object' ? input : {};
  const row = safeInput as T & BookingRow;
  const payload = row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
    ? row.payload as Record<string, unknown>
    : undefined;
  const bookingReference = nonEmptyString(
    row.bookingReference,
    row.booking_reference,
    payload?.bookingReference,
    payload?.booking_reference,
  );
  const slotPassCode = nonEmptyString(
    row.slotPassCode,
    row.slot_pass_code,
    payload?.slotPassCode,
    payload?.slot_pass_code,
  );
  return ({
    ...row,
    ...(bookingReference ? { bookingReference } : {}),
    ...(slotPassCode ? { slotPassCode } : {}),
    ...(payload ? {
      payload: {
        ...payload,
        ...(bookingReference ? { bookingReference } : {}),
        ...(slotPassCode ? { slotPassCode } : {}),
      },
    } : {}),
  } as unknown as T & BookingIdentifierFields);
}
