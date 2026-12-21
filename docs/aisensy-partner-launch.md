# NEXORA SalonOS WhatsApp partner launch

The owner WhatsApp panel shows a readiness guide. A separate sign-in link can be enabled after provisioning. This change does not create AiSensy accounts, provision DNS, synchronise contacts, implement SSO, send messages or replace the existing Meta integration.

## Request a written quote

Open [AiSensy Partnerships](https://aisensy.com/partner) and choose White-Labelled WhatsApp Solution, then Request Callback. Select Whitelabel Partnership. Enter actual NEXORA customer and employee counts. Keep contact details out of Git.

Suggested remarks

> NEXORA SalonOS is a salon website builder and management platform in India. We want to resell WhatsApp under our brand with separate salon accounts and numbers. Please quote white label and dashboard API integration separately in INR. Include setup, GST, recurring minimums, per-salon and agent costs, credits and message rates, chatbot charges, volume tiers, lock-in, refunds, onboarding time, support and exit terms. Please confirm branded login, SSL, SSO, API access, webhook signing, number migration, Meta requirements, data export and a pilot demo.

Confirm which features remove vendor branding and which retain it. Ask who owns each WhatsApp Business Account, who invoices salons, who handles opt-outs and how to port numbers out. Review data processing and deletion terms before uploading any customer records.

## Provision and verify

1. After approval, provision a branded login with the NEXORA logo, support contact and agreed plans. Use isolated test salon accounts. Verify one account cannot see the other salon's chats, campaigns or billing.
2. Check that whatsapp.nexorasalon.online is unused, including wildcard salon routing and existing slug assignments. Reserve the slug before delegation. Use only records issued by the partner for that exact host. Leave apex, www and wildcard records untouched. Verify TLS and branded login before enabling the link.
3. Confirm number eligibility with the provider. Do not disconnect a production number for testing. Use an approved template and a consenting test recipient. Verify delivery, opt-out, failed delivery and billing. Confirm existing booking messages are unaffected.
4. Set VITE_NEXORA_WHATSAPP_PORTAL to exactly https://whatsapp.nexorasalon.online in a preview build, without trailing slash. Rebuild. Check the owner WhatsApp panel on mobile and desktop. Confirm that the new tab requires a separate login and receives no salon identifiers. Enable in production only after pilot sign-off. Unset and rebuild to hide the link.
5. For native sending, obtain the contracted API specification first. Keep secrets server-side. Authorise each salon separately, verify webhook signatures, deduplicate retries, respect consent and opt-outs, and keep promotional sends under manual control. Use a single sender per booking event.

## Pricing worksheet

Monthly cost before tax = fixed fees + salon subscriptions + add-ons + delivered message charges, subject to the agreed minimum. Confirm how included credits offset charges. Use the partner rate card for resale pricing. Public rates at [AiSensy updates](https://news.aisensy.com/) may differ from the contract.
