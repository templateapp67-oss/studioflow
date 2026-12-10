export type BookingIdentifierFields = {
  bookingReference?: string;
  slotPassCode?: string;
  slotRevision?: number;
};

type BookingRow = Record<string, unknown> & {
  payload?: unknown;
  booking_reference?: unknown;
  slot_pass_code?: unknown;
  bookingReference?: unknown;
  slotPassCode?: unknown;
  slotRevision?: unknown;
  slot_revision?: unknown;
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
  const rawRevision = row.slotRevision ?? row.slot_revision ?? payload?.slotRevision;
  const slotRevision = Number.isInteger(Number(rawRevision)) && Number(rawRevision) > 0 ? Number(rawRevision) : undefined;
  return ({
    ...row,
    ...(bookingReference ? { bookingReference } : {}),
    ...(slotPassCode ? { slotPassCode } : {}),
    ...(slotRevision ? { slotRevision } : {}),
    ...(payload ? {
      payload: {
        ...payload,
        ...(bookingReference ? { bookingReference } : {}),
        ...(slotPassCode ? { slotPassCode } : {}),
      },
    } : {}),
  } as unknown as T & BookingIdentifierFields);
}
