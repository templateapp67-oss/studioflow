# Salon WhatsApp Hub

This branch is for review. It does not activate a provider, send a campaign or change production. Use an isolated project and test recipients first.

## Owner setup

Open Business tools → WhatsApp. Choose Prepare templates, then enable only the tools you need. The existing WhatsApp booking assistant remains available by default. A switch controls the corresponding hub function, not external connections, settled payments, previously submitted ads, or campaigns already accepted upstream.

- Broadcasts accepts 500 contacts per import and one CSV row per customer. Use names and Indian mobile numbers. Optional headings are gender (Female or Male), vip (yes/no), last_visit, birthday, anniversary (YYYY-MM-DD) and points. Import only a list with documented consent for every recipient. Gold and platinum CRM members map to VIP. Reimport replaces optional fields. STOP suppresses future queued sends. START reopens service chat only. Marketing requires fresh consent and a reviewed reset of the stopped flag.
- Choose Cloud or AiSensy for template dispatch. Only the currently mapped approved offers appear. Inactive means at least 30 days since a known visit. Scheduling uses Indian time. Delivery reports distinguish accepted from delivered. Never automatically replay ambiguous sends.
- Confirmation and reminders use the booking date and time in India. The existing WhatsApp advance receipt takes precedence for WhatsApp bookings. Completed bookings need an HTTPS invoiceUrl in their payload for bill sharing. Enter a review URL. Rebooking sends after 30 days unless superseded by a confirmed visit.
- BOOK, PRICES and AVAILABILITY use the existing service and slot checks. Set LOCATION to a map URL and add exact FAQ keywords. This is a deterministic flow bot. HELP, HUMAN, RESCHEDULE and CANCEL hand off to staff with the inbox enabled. Staff verify the request and use the original appointment controls. No automatic cancellation or refund. POINTS reads the last import.
- Grant access only to a verified reception user ID. Access covers all chats in the salon. Assignment indicates ownership of work, not private visibility. Remove access when a team member leaves. Private notes never go to the customer. The inbox starts with new messages after setup.
- Existing booking advances continue through studioflow-payments. The hub mirrors ledger changes. A new full bill creates a separate order, never a second booking capture. Confirm outstanding balance first. Use one method per bill. Before retrying a timeout, check Razorpay and WhatsApp for an existing order or message.
- Ad drafts need a centre latitude and longitude. Confirm locality, radius and daily budget in Meta. The API creates only paused campaigns, ad sets and ads. If preparation fails, reconcile partial objects before retrying. The inbox counts recent conversations with referral identifiers, not conversions or revenue.
- Coupons must exist in the salon's own offer system. The worker sends wishes at 09:00 and one daily count at 08:00 IST to an opted-in team number. The summary includes no customer details.

## Release checklist

1. Keep SQL pending until the owner reviews the migration. In a disposable Supabase project apply the existing chain and the new migration. Run the project SQL checks and `node scripts/fixtures/salon-wa-hub.mjs` from the repository root. Test two unrelated tenants and an invited receptionist. Deploy salon-wa-hub and nexora-whatsapp-webhook together after the schema is ready. Do not overwrite the existing payment webhook.
2. Configure Edge secrets only. WA_HUB_TENANTS is a JSON object keyed by salon owner UUID. Allow only server-managed mappings. Cloud needs numberId and token matching the verified connected number. AiSensy needs aisensy (API campaign key) and callback (a separate adapter signing secret). Orders need razorId and razorSecret. Native checkout also needs paymentConfiguration linked to Razorpay, and merchant with verified country_of_origin, importer_name and importer_address. Ads need adToken, account (numeric ID), page and imageHash. Keep billing, phone and ad accounts matched to their tenant. Use separate sandbox credentials. Do not put secrets in the browser.
3. Use an independent WA_ORDER_WEBHOOK_SECRET for order callbacks. Configure the Razorpay payment link webhook at `/functions/v1/salon-wa-hub/orders` for payment_link.paid, payment_link.cancelled, payment_link.expired and payment.failed. This route verifies the raw payload signature. Failed events need the link or wa_order notes. Native order payment events use the signed Meta webhook and server lookup. Reconcile missing references with provider records.
4. The existing Cloud webhook handles inbound chats, opt-outs and delivery updates. AiSensy is an outbound campaign adapter, not a replacement for the Cloud inbox. Require an authenticated partner adapter before enabling AiSensy. For status updates it must POST to `/functions/v1/salon-wa-hub/aisensy` with owner, id (provider message ID), status (delivered/read/failed) and timestamp (Unix milliseconds), signed using the tenant callback secret as raw-body SHA-256 HMAC hex in x-hub-signature. Do not forward unsigned callbacks. Require a verified opt-out feed before using a separate sender. Confirm message ID support against the contracted response.
5. Templates seeded by the first settings save are examples only. Submit the Hindi and English bodies to the provider. Only after matching approval set provider_name, provider, locale and approved for that salon and code via a trusted administrator. Set the exact language code from approval. A change of provider requires remapping. Verify each placeholder in a sandbox. No chargeable calls should be made without consent.
6. Enable Supabase Cron, pg_net and Vault. Store the Edge base URL including /functions/v1, without a trailing slash, under wa_hub_base. Set a random WA_HUB_WORKER secret at least 32 characters long and store the same value under wa_hub_worker in Vault. Install the job only when ready to deliver.

```sql
select cron.schedule('salon-wa-minute', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='wa_hub_base') || '/salon-wa-hub/worker',
    headers := jsonb_build_object('Content-Type','application/json','Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='wa_hub_worker')),
    body := '{}'::jsonb, timeout_milliseconds := 55000
  );
$job$);
```

The worker claims 20 jobs per invocation. A batch of 500 may take 25 minutes. Monitor backlog, provider limits, blocked messages and rows in sending or check. Messages over one hour late are blocked. Investigate ambiguous delivery before manually requeuing. Stop dispatch with `select cron.unschedule('salon-wa-minute');`. Disable switches, preserve billing records and roll back application code before considering schema removal.

## Sandbox acceptance

Verify a STOP before send, failed signature, duplicate payment callback, wrong amount, cancelled appointment, staff revocation, missing credentials and webhook retry. Confirm that the booking screen refreshes only from the existing verified ledger. Test native order lookup, receipts, ad account permissions, billing and opt-outs with provider sandboxes before launch.

