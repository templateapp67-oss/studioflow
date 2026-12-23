# WhatsApp plans and credit billing

PR #374 has merged; production history records the WhatsApp Hub migration 20261221130000 as applied. The billing migration 20261221183000 remains pending owner review. No production deployment or paid provider operation has been performed.

The plan matrix is seeded in integer paise. The existing StudioFlow commercial workspace term and verified live Razorpay INR capture form the subscription source of truth. The entitlement view requires the active monthly plan version to have the exact listed price. Review the existing Razorpay catalog and tax treatment before activation; do not alter a paid term or silently change its price. Annual/trial terms are excluded from this monthly matrix. The owner counts as one agent seat. Seat limits cannot be bypassed with wallet credit. Premium staff branch access is scoped to ads mapped to that active branch; unassigned chats require an unscoped team agent. Staff must first be active salon team members.

The database serializes wallet and quota reservations per tenant. Included consumption and overage debit are separate fields. A failed confirmed delivery releases the reservation once. Unknown outcomes stay reserved for review. Do not blindly retry them. An approved template must be mapped to the correct provider and message category before sending. Marketing and utility overage rates default to unavailable until an authorized administrator records the negotiated cost and markup. The keyword assistant counts replies against AI quota; this does not add an LLM.

## Configuration

- Use the existing approved Razorpay subscription capture/lifecycle handlers. Confirm plan IDs, amount, currency, interval and paid term before launch. Do not deploy a second subscription webhook.
- For wallet top-ups, set WA_BILLING_RAZORPAY_KEY_ID, WA_BILLING_RAZORPAY_KEY_SECRET and WA_BILLING_WEBHOOK_SECRET (platform merchant only). Register /functions/v1/salon-wa-hub/billing-webhook for payment_link.paid. It verifies signature and live captured payment before crediting a uniquely identified top-up. Never enable it against a test key in production. Handle refunds/chargebacks manually by freezing the wallet until verified reconciliation. Do not credit a screenshot or browser callback.
- WA_BILLING_ADMIN_IDS is a comma-separated allowlist of verified admin user UUIDs. Only those users can change base rates and markup. No owner can write balance or usage directly.
- Auto-top-up switch remains disabled because there is no live mandate verification or recurring charge adapter. The SQL claim function is a staging primitive, not a deployed charging job. A verified consent, max debit and pre-debit flow must be integrated and tested before activation.
- AiSensy campaign API returns submitted_message_id on acceptance. Configure the signed callback adapter already documented in docs/whatsapp-hub.md. Raw partner webhook payload/signature and opt-out mapping require confirmation from AiSensy. Confirm minimum central balance, costs, agent seats, tax and credit treatment in the written partner quote. Public docs: https://aisensy.com/partner and https://wiki.aisensy.com/en/articles/11501889-api-reference-docs. Meta template examples are not approvals. Confirm approval and category for each locale, each WABA, and each campaign before enabling.
- Verify the complete paid-plan flow, a duplicate webhook, wrong amount, paused/suspended provider account, insufficient wallet, quota exhaustion, opt-out and branch-scoped staff in an isolated provider sandbox. No live payment or ad activation should be used for tests.

Run node scripts/fixtures/whatsapp-billing.mjs for local SQL checks.

## End-to-end review evidence and boundaries

- Latest effective workspace term is selected before checking expiry, capture, refund, price or monthly interval; a replacement cannot resurrect any previous quota.
- A top-up is credited only after a signed event, independently retrieved paid link, membership of the captured payment in that exact link, matching amount/currency, and zero refund. SQL makes duplicate credit impossible. The UI retains the same request key across retries, shows recent top-up status, and never automatically retries an uncertain creation.
- Delivery updates are recorded even if a signed callback arrives before the worker saves the provider message ID. Unknown acceptance is marked for reconciliation, not replayed.
- Run `node scripts/verify-whatsapp-billing-runtime.mjs` for mocked actual-handler checks and `node scripts/fixtures/whatsapp-billing.mjs` for database checks. Both are offline and do not establish provider readiness.
- Release remains blocked pending review of the exact pending billing migration checksum, independent staging/provider validation, partner pricing, approved templates/callback contract and any separately approved AutoPay mandate. Actual refunds and chargebacks still require manual reconciliation and wallet freeze. Do not send a live WhatsApp message or charge any customer for validation.
