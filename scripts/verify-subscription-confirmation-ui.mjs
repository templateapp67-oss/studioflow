import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const billing = await readFile(new URL('../src/components/OwnerPlanBilling.tsx', import.meta.url), 'utf8');
const pricing = await readFile(new URL('../src/components/nexora-landing/NexoraPricingLandingPage.tsx', import.meta.url), 'utf8');
const salon = await readFile(new URL('../src/components/nexora-landing/NexoraSalonLandingPage.tsx', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/components/subscriptionConfirmation.css', import.meta.url), 'utf8');

// The success state must join the authorized active billing snapshot to the
// server receipt context. URL/callback flags alone must not create success.
const receiptGate = billing.slice(billing.indexOf('const verifiedReceipt ='), billing.indexOf('const serverPaymentCancelled'));
const successGate = billing.slice(billing.indexOf('const confirmedTerm ='), billing.indexOf('// Keep the receipt keyboard-modal'));
assert.match(receiptGate, /paymentReceipt\?\.payment_id === receiptPaymentId/);
assert.match(receiptGate, /paymentReceipt\?\.plan_key === planId/);
assert.match(receiptGate, /paymentReceipt\?\.billing_period === expectedBillingPeriod/);
assert.match(successGate, /snapshot\?\.status === 'active'/);
assert.match(successGate, /verifiedReceipt\?\.plan_version === currentTerm\?\.version/);
assert.match(successGate, /currentTerm\?\.billing_period === expectedBillingPeriod/);
assert.match(billing, /This server-verified payment receipt is retained in billing history\. Current access is shown in the billing summary\./);
assert.match(billing, /Thank you for subscribing to the <strong>\{currentPlan\?\.name \?\? humanizeEntitlementId\(confirmedTerm\.plan_key\)\}<\/strong> \(\{confirmedTerm\.billing_period === 'annual' \? 'Annual' : 'Monthly'\}\) plan\. Your workspace is now active\./);

assert.match(billing, /role="dialog"[^>]*aria-modal="true"/);
assert.match(billing, /event\.key === 'Escape'/);
assert.match(billing, /event\.key !== 'Tab'/);
assert.match(billing, /subscription_payment_id/);
assert.match(billing, /Open your Salon CRM/);
assert.match(billing, /href="\/\?module=38">Open your Salon CRM/);
assert.match(billing, /Open permanent receipt/);
assert.match(billing, /Payment method/);
assert.match(billing, /Print \/ Save as PDF/);
assert.match(billing, /Share on WhatsApp/);
const shareStart = billing.indexOf('const sharePaymentReceipt = () =>');
const shareEnd = billing.indexOf('const copyShareFallback =', shareStart);
assert.ok(shareStart >= 0 && shareEnd > shareStart, 'WhatsApp summary action exists');
const shareSource = billing.slice(shareStart, shareEnd);
assert.match(shareSource, /paymentReceipt\.amount_paise/);
assert.match(shareSource, /paymentReceipt\.paid_at/);
assert.match(shareSource, /paymentReceipt\.plan_key/);
assert.match(shareSource, /sign in to your NEXORA account/);
assert.doesNotMatch(shareSource, /paymentReceipt\.(?:payment_id|order_id)|wa\.me.*payment_id/, 'share avoids provider identifiers');
assert.match(billing, /downloadDocument\('invoice'/);
assert.match(billing, /Asia\/Kolkata/);
assert.match(billing, /no automatic debit from this prepaid purchase/);
assert.match(billing, /verified recurring mandate/);
assert.match(billing, /in-app notices/);
assert.match(billing, /serverPaymentCancelled = canonicalOrderStatus === 'cancelled'/);
assert.match(billing, /serverPaymentFailed = \['failed', 'cancelled', 'expired'\]/);
assert.match(billing, /Checkout was closed before Razorpay returned a payment callback/);
assert.match(billing, /do not start another payment while it is unresolved/);
assert.match(billing, /saveSubscriptionConfirmation\(\{ planId: plan, billingInterval: interval, savedAt: Date\.now\(\) \}\)/);

// A durable receipt URL is accepted only with a validated payment reference;
// saved browser state remains a fallback but is not the sole reopening path.
assert.match(pricing, /durableReceiptLink = \/\^pay_/);
assert.match(salon, /durableReceiptLink = \/\^pay_/);
assert.match(pricing, /subscription_payment_id/);
assert.match(salon, /subscription_payment_id/);
assert.ok(pricing.includes("window.location.assign('/?module=38')"));
assert.ok(salon.includes("window.location.assign('/?module=38')"));
assert.match(css, /\.nx-receipt--dialog/);
assert.match(css, /safe-area-inset/);
assert.match(css, /:focus-visible/);
assert.match(css, /\/\* ---- Test Mode badge \(subtle, top-right, non-blocking\) ---- \*\/\s*\.nx-receipt__testmode/);
assert.match(css, /\.nx-receipt__hero\s*\{/);
assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
const receiptStart = billing.indexOf('<section className="nx-receipt nx-receipt--dialog"');
const receiptEnd = billing.indexOf('</section>', receiptStart);
assert.ok(receiptStart >= 0 && receiptEnd > receiptStart, 'Confirmation receipt markup exists');
const receipt = billing.slice(receiptStart, receiptEnd);
assert.equal([...receipt.matchAll(/Test Mode/g)].length, 1, 'Receipt shows only the compact Test Mode badge');
assert.doesNotMatch(receipt, /Test ledger|sandbox payment|Saved payment status|Payment recovery reference|canonicalPaymentStatus/);
assert.doesNotMatch(receipt, /\{receiptError\}|\{billingError\}|\{checkoutMessage\}/, 'Raw backend/debug errors are not rendered in the receipt');

console.log('Subscription confirmation UI contract checks passed (source-level; no browser/provider calls).');
