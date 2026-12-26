/** A missing quote is not a free service. */
export function lowestKnownPrice(services: ReadonlyArray<{ price: number | null }>): number | null {
  const prices = services.flatMap(({price}) => typeof price === 'number' && Number.isFinite(price) ? [price] : []);
  return prices.length ? Math.min(...prices) : null;
}
