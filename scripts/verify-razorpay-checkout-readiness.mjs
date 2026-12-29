import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(path, 'utf8');
const [edge, payments, options, modal, customerFlow, phoneOtp, templates, aurelia, kesh] = await Promise.all([
  read('supabase/functions/studioflow-payments/index.ts'),
  read('src/lib/platformPayments.ts'),
  read('src/components/customer/BookingReceiptActions.tsx'),
  read('src/components/BookingModal.tsx'),
  read('src/components/customer/BookingFlow.tsx'),
  read('src/components/customer/PhoneOtp.tsx'),
  read('src/components/CustomerSalonWebsite.tsx'),
  read('src/components/aurelia/AureliaBeautyWebsite.tsx'),
  read('src/components/keshkraft/KeshKraftWebsite.tsx'),
]);

assert.ok(edge.includes("env('BOOKING_RAZORPAY_MODE')||creds.mode"), 'preserve key-derived live/test mode when no override exists');
for (const reason of ['credentials_missing', 'mode_mismatch', 'invalid_mode']) assert.ok(edge.includes(reason), 'safe server-side readiness reason exists');
assert.ok(edge.includes('onlineMessage'), 'server exposes a human-readable readiness message');
assert.ok(edge.includes('webCheckout:{online:webOnline,venue:webVenue,mode:expectedWebMode,onlineReason,onlineMessage}'), 'status GET reports the online capability');
assert.ok(edge.includes('const amount=depositPaise(booking.payload?.servicePrice);'), 'create action computes the 25% advance deposit in paise');
assert.ok(edge.includes("studioflow_register_web_advance_payment"), 'web online orders register against the 25% advance ledger RPC');
assert.ok(payments.includes('export function bookingAdvancePaise'), 'frontend shares the exact 25% advance paise helper');

assert.ok(payments.includes('export type WebCheckoutStatus'), 'frontend status response is typed');
assert.ok(payments.includes("functions.invoke('studioflow-payments', { method: 'GET' })"), 'checkout reads the server-side capability endpoint');

assert.ok(options.includes('onlineAvailable?: boolean'), 'payment radio supports server readiness');
assert.ok(options.includes('disabled={!onlineAvailable}'), 'unavailable Razorpay is visibly disabled');
assert.ok(options.includes('onlineMessage'), 'payment radio exposes the reason');

const submit = modal.indexOf('const handleFinalSubmitBooking');
const authGate = modal.indexOf('if (customerSignedIn === false)', submit);
const createBooking = modal.indexOf('onAddAppointment(newApt)', submit);
assert.ok(submit >= 0 && authGate > submit && createBooking > authGate, 'guest authentication is checked before creating a booking');
assert.ok(modal.includes("onCustomerAccount?.('signin')"), 'website payment step can open customer sign-in');
assert.ok(modal.includes('validCheckoutAmount=Number.isFinite(Number(totalPrice))&&Number(totalPrice)>0'), 'website checkout rejects non-positive or non-finite totals');
assert.ok(modal.includes('Payments are activated after this salon website is published.'), 'draft preview explains its payment gate');
assert.ok(modal.includes('gatewayChecking'), 'website checkout has a loading state');

assert.ok(customerFlow.includes('validCheckoutAmount=Number.isFinite(total)&&total>0&&advanceNow>=1'), 'customer app rejects invalid totals and advances below one rupee');
assert.ok(customerFlow.includes('className="cr-fast-payment-choice"'), 'customer app uses the simplified payment choice');
assert.ok(customerFlow.includes(">Pay at Salon</button>") && customerFlow.includes(">Pay Advance</button>"), 'customer can choose Pay at Salon or Razorpay advance');
assert.ok(customerFlow.includes('disabled={voiceAdvance||busy||!!reserved||!checkout?.venue}'), 'Pay at Salon is disabled for voice-assisted bookings or when the server does not confirm venue availability');
assert.ok(customerFlow.includes("onClick={()=>{if(!voiceAdvance)setMethod('venue')}}"), 'voice-assisted checkout cannot select Pay at Salon even through the click handler');
assert.ok(customerFlow.includes("if(!voiceAdvance&&!status.online&&status.venue)setMethod('venue');"), 'unavailable online checkout may fall back to venue only for ordinary bookings');
const customerPay = customerFlow.indexOf('async function pay()');
const voiceGuard = customerFlow.indexOf("if(voiceAdvance&&method!=='online'){setError(", customerPay);
const firstBookingWrite = customerFlow.indexOf('bookingAdapter.create(', customerPay);
assert.ok(customerPay >= 0 && voiceGuard > customerPay && firstBookingWrite > voiceGuard, 'voice-assisted checkout rejects a non-online method before any booking write');
assert.ok(customerFlow.includes("if(voiceAdvance&&method!=='online'){setError('AI-assisted bookings require the 25% online advance.');return;}"), 'voice-assisted checkout stops submission when the 25% online advance is not selected');
assert.ok(customerFlow.includes('disabled={busy||!!reserved||(!zeroCouponFree&&(!checkout?.online||!validCheckoutAmount))}'), 'Pay Advance is disabled unless Razorpay and the amount are valid');
assert.ok(customerFlow.includes('if(!session){setAuth(true);return;}'), 'guest reaches passwordless verification before any booking RPC');
assert.ok(phoneOtp.includes('supabase.auth.signInWithOtp') && phoneOtp.includes("type: 'sms'"), 'guest booking sends and verifies a Supabase SMS OTP');
assert.ok(phoneOtp.includes('shouldCreateUser: true'), 'phone OTP may create a new authenticated customer identity');

const websiteRecheck = modal.indexOf('await webCheckoutStatus()', submit);
assert.ok(websiteRecheck > authGate && websiteRecheck < createBooking, 'website rechecks server readiness before reservation');
const customerRecheck = customerFlow.indexOf('const activeCheckout=await webCheckoutStatus()');
assert.ok(customerRecheck >= 0 && customerRecheck < customerFlow.indexOf("supabase.rpc('studioflow_android_book'"), 'customer rechecks server readiness before reservation');
assert.ok(modal.includes('Retry Razorpay availability') && customerFlow.includes('Retry Razorpay availability'), 'both checkouts can refresh unavailable Razorpay');

const sharedCalls = (templates.match(/<CustomerBookingModal\b/g) || []).length;
const authCalls = (templates.match(/customerSignedIn=\{customerSignedIn\} onCustomerAccount=\{onCustomerAccount\}/g) || []).length;
assert.equal(sharedCalls, 12, 'all shared template CustomerBookingModal call sites remain present');
assert.match(templates, /const LazyBookingModal = React\.lazy\(/, 'the shared checkout implementation remains code-split until a customer opens booking');
assert.match(templates, /if \(!props\.isOpen\) return null/, 'the shared booking modal wrapper does not mount while closed');
assert.equal(authCalls, sharedCalls, 'all shared template booking modals receive auth state');
assert.ok(aurelia.includes('customerSignedIn={props.customerSignedIn} onCustomerAccount={props.onCustomerAccount}'), 'Aurelia receives customer auth state');
assert.ok(kesh.includes('customerSignedIn={props.customerSignedIn}') && kesh.includes('onCustomerAccount={props.onCustomerAccount}'), 'KeshKraft receives customer auth state');


const createStart = edge.indexOf("if(body.action==='create'){");
const createEnd = edge.indexOf("if(body.action==='verify'){", createStart);
assert.ok(createStart >= 0 && createEnd > createStart, 'booking payment create and verify actions are present');
const createAction = edge.slice(createStart, createEnd);
const existingOrderLookup = createAction.indexOf("select('*').eq('booking_id',booking.id).maybeSingle()");
const capturedOrderGuard = createAction.indexOf("if(order.status==='captured')");
const slotExpiryGuard = createAction.indexOf("booking.status!=='pending'");
assert.ok(existingOrderLookup >= 0 && capturedOrderGuard > existingOrderLookup, 'existing booking payment is inspected before a new checkout is considered');
assert.ok(capturedOrderGuard < slotExpiryGuard, 'a verified capture is recovered before an expired hold can trigger a fresh checkout');
assert.ok(createAction.includes("if(order.status!=='created')"), 'unknown/non-retryable order states fail closed');
assert.ok(createAction.includes('capturedPayments.length>1'), 'multiple captured attempts fail closed instead of silently accepting one');
assert.ok(createAction.includes("!/^pay_[A-Za-z0-9]+$/.test(captured.id)"), 'a recovered capture requires a valid Razorpay payment reference');
assert.ok(createAction.includes("provider('orders/'+encodeURIComponent(order.order_id)+'/payments')"), 'existing Razorpay orders are reconciled against provider payment attempts before retry');
assert.ok(createAction.includes("captured.currency!=='INR'||Number(captured.amount)!==Number(order.amount_paise)"), 'a captured amount/currency mismatch blocks another payment attempt');
assert.ok(createAction.includes("return respond({alreadyPaid:true})"), 'a canonical captured order returns an explicit already-paid result');
assert.ok(createAction.includes("return respond({refund_required:true,refunded:settled.refunded===true})"), 'a late capture surfaces its refund outcome instead of reopening checkout');

const attributionBlock = createAction.slice(
  createAction.indexOf('const attributeMarketplaceBooking=async()=>'),
  createAction.indexOf('if(order&&[', createAction.indexOf('const attributeMarketplaceBooking=async()=>')),
);
assert.ok(attributionBlock.includes('if(!webOnlineCheckout)return true'), 'ordinary salon checkout does not create marketplace attribution');
assert.ok(attributionBlock.includes("service.rpc('studioflow_attribute_marketplace_checkout'"), 'eligible marketplace checkout records its server-side provenance');
assert.doesNotMatch(attributionBlock, /expectedWebMode|rzp_test_|creds\.mode/, 'marketplace attribution is not restricted to Razorpay Test Mode');
assert.ok(createAction.includes('if(!await attributeMarketplaceBooking())'), 'marketplace attribution is required before Checkout is returned');

const checkoutStart = payments.indexOf('async function startBookingDepositCheckout');
const checkoutEnd = payments.indexOf('export async function reconcileBookingPayment', checkoutStart);
const checkout = payments.slice(checkoutStart, checkoutEnd);
assert.ok(checkout.includes("created?.alreadyPaid === true"), 'frontend recognizes a verified already-paid booking');
assert.ok(checkout.includes('return reconcileBookingPayment(booking.id)'), 'frontend refreshes canonical booking state instead of reopening Razorpay');
assert.ok(checkout.includes('created?.refund_required'), 'frontend surfaces late-capture refund state without offering another payment');
assert.ok(checkout.indexOf('created?.alreadyPaid === true') < checkout.indexOf('await loadRazorpay()'), 'already-paid recovery exits before loading Razorpay Checkout');

assert.ok(payments.includes("supabase.rpc('studioflow_collect_balance'"), 'the remaining balance stays on the salon collection RPC');
assert.ok(payments.includes("method: 'cash'") || payments.includes("'cash' | 'upi' | 'card'"), 'salon balance methods remain cash/UPI/card');

const recoveryGuard = createAction.indexOf("if(!creds.configured)return respond({error:'Payment status cannot be verified");
assert.ok(recoveryGuard >= 0 && recoveryGuard < createAction.indexOf("const payments=await provider"), 'missing gateway credentials fail closed before provider lookup');
assert.ok(createAction.includes('if(!Array.isArray(payments?.items))'), 'malformed provider payment lists never reopen checkout');
const reconcileStart = edge.indexOf("if(body.action==='reconcile')");
const reconcile = edge.slice(reconcileStart, edge.indexOf("return respond({error:'Unknown payment action'}", reconcileStart));
assert.ok(reconcile.includes("['refund_required','refunding','refunded','refund_failed']"), 'reconciliation preserves all refund states');
assert.ok(reconcile.includes('captures.length>1'), 'reconciliation rejects multiple captures');
assert.ok(reconcile.includes("payment.currency!=='INR'") && reconcile.includes('Number(payment.amount)!==Number(order.amount_paise)'), 'reconciliation verifies exact provider amount and currency');
assert.ok(reconcile.includes("order.status!=='created'"), 'unknown reconciliation states fail closed');
assert.ok(reconcile.includes("order.verified_at"), 'captured ledger rows require verification metadata');

console.log('PASS Razorpay checkout readiness, auth preflight, valid INR amount gates and template wiring.');
console.log('PASS Razorpay checkout readiness, auth preflight, valid INR amount gates, voice advance safeguards and template wiring.');
