export type GstSupplyKind = 'intra_state' | 'inter_state';

export type GstInclusiveBreakdown = {
  grossPaise: number;
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  rateBps: number;
  supplyKind: GstSupplyKind;
};

/**
 * Derives GST from a GST-inclusive integer-paise amount.
 *
 * The caller must determine place of supply and applicable tax rate from
 * verified supplier/buyer tax facts. This function deliberately does not
 * choose SAC, supplier GSTIN, supplier state, or place-of-supply rules.
 */
export function calculateGstInclusive(
  grossPaise: number,
  supplyKind: GstSupplyKind,
  rateBps = 1800,
): GstInclusiveBreakdown {
  if (!Number.isSafeInteger(grossPaise) || grossPaise <= 0) {
    throw new RangeError('grossPaise must be a positive safe integer');
  }
  if (supplyKind !== 'intra_state' && supplyKind !== 'inter_state') {
    throw new TypeError('supplyKind must be intra_state or inter_state');
  }
  if (!Number.isSafeInteger(rateBps) || rateBps < 0 || rateBps > 10000) {
    throw new RangeError('rateBps must be an integer from 0 through 10000');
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
