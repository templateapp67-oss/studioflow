import { pathToFileURL } from 'node:url';

const idPatterns = {
  settlementId: /^setl_[a-zA-Z0-9]+$/,
  transferId: /^trf_[a-zA-Z0-9]+$/,
  paymentId: /^pay_[a-zA-Z0-9]+$/,
  linkedAccountId: /^acc_[a-zA-Z0-9]+$/,
};

export async function reconcileMarketplaceRoute(expected, credentials, request = fetch) {
  for (const [key, pattern] of Object.entries(idPatterns)) {
    if (typeof expected[key] !== 'string' || !pattern.test(expected[key])) throw new Error(`Invalid ${key}`);
  }
  const { amountPaise, reversedPaise, transferId, paymentId, linkedAccountId, settlementId } = expected;
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 ||
      !Number.isSafeInteger(reversedPaise) || reversedPaise < 0 || reversedPaise >= amountPaise) {
    throw new Error('Invalid transfer or reversal amount for a settled transfer');
  }
  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(credentials.keyId ?? '') || !credentials.keySecret) {
    throw new Error('Razorpay Route credentials are unavailable');
  }
  const url = new URL('https://api.razorpay.com/v1/transfers');
  url.searchParams.set('recipient_settlement_id', settlementId);
  const response = await request(url, {
    headers: { Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64')}` },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Razorpay returned HTTP ${response.status}`);
  const collection = await response.json();
  if (collection?.entity !== 'collection' || !Array.isArray(collection.items)) {
    throw new Error('Unexpected Razorpay Route response');
  }
  const matches = collection.items.filter(item => item?.id === transferId);
  const [transfer] = matches;
  const expectedStatus = reversedPaise > 0 ? 'partially_reversed' : 'processed';
  const status = transfer?.transfer_status ?? transfer?.status;
  if (matches.length !== 1 || transfer.entity !== 'transfer' ||
      transfer.source !== paymentId || transfer.recipient !== linkedAccountId ||
      transfer.currency !== 'INR' || transfer.amount !== amountPaise ||
      transfer.amount_reversed !== reversedPaise || transfer.recipient_settlement_id !== settlementId ||
      transfer.settlement_status !== 'settled' || transfer.on_hold !== false ||
      status !== expectedStatus || (transfer.status !== undefined && transfer.status !== status)) {
    throw new Error('Route settlement does not match the expected payment, recipient, amount and reversal');
  }
  return { transferId, settlementId, amountPaise, reversedPaise };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [settlementId, transferId, paymentId, linkedAccountId, amount, reversed] = process.argv.slice(2);
  try {
    const result = await reconcileMarketplaceRoute(
      { settlementId, transferId, paymentId, linkedAccountId, amountPaise: Number(amount), reversedPaise: Number(reversed) },
      { keyId: process.env.RAZORPAY_KEY_ID, keySecret: process.env.RAZORPAY_KEY_SECRET },
    );
    console.log(JSON.stringify(result));
  } catch (error) {
    // Avoid logging request/response bodies, API keys or provider exceptions.
    console.error(error instanceof Error ? error.message : 'Route verification failed');
    process.exitCode = 1;
  }
}
