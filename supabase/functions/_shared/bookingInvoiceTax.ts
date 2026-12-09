export type BookingInvoiceSupplyKind = 'intra_state' | 'inter_state';

/**
 * Booking totals are treated as GST-inclusive. Tax-exclusive collection is
 * intentionally not supported until the booking checkout/collection ledger
 * can collect the tax component as part of the verified amount.
 */
export function calculateBookingInvoiceGst(
  grossPaise: number,
  supplyKind: BookingInvoiceSupplyKind,
  rateBps: number,
) {
  if (!Number.isSafeInteger(grossPaise) || grossPaise <= 0) {
    throw new RangeError('grossPaise must be a positive safe integer');
  }
  if (supplyKind !== 'intra_state' && supplyKind !== 'inter_state') {
    throw new TypeError('invalid supply kind');
  }
  if (!Number.isSafeInteger(rateBps) || rateBps <= 0 || rateBps > 10000) {
    throw new RangeError('rateBps must be between 1 and 10000');
  }

  const gross = BigInt(grossPaise);
  const basis = 10000n + BigInt(rateBps);
  const taxable = (gross * 10000n + basis / 2n) / basis;
  const tax = gross - taxable;
  const taxablePaise = Number(taxable);
  const taxPaise = Number(tax);
  const cgstPaise = supplyKind === 'intra_state' ? Math.floor(taxPaise / 2) : 0;
  const sgstPaise = supplyKind === 'intra_state' ? taxPaise - cgstPaise : 0;
  const igstPaise = supplyKind === 'inter_state' ? taxPaise : 0;

  return {
    grossPaise,
    taxablePaise,
    taxPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    rateBps,
    supplyKind,
  };
}

export function rupeesToPaise(value: unknown): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new RangeError('invalid rupee amount');
  const paise = Math.round((amount + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(paise)) throw new RangeError('rupee amount is too large');
  return paise;
}

export function formatBookingPaise(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) throw new RangeError('invalid paise');
  return (paise / 100).toFixed(2);
}
