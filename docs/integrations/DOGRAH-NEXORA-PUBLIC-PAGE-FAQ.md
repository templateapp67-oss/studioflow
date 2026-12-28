# NEXORA public website — complete page-by-page FAQ source

**Source review date:** 2026-12-28  
**Purpose:** Dograh workflow 16972 public website knowledge and retrieval.  
**Scope:** Published FAQ/answer content found in the website source code, plus the currently published dynamic FAQ rows read from the production public.faqs table. This document is an internal knowledge source, not a user-facing question menu.

## Mandatory interpretation rules

1. These questions are examples of the questions the website publishes. Visitors are never required to use these exact words. Understand any natural-language question, paraphrase, synonym, Hindi/Hinglish transliteration, typo, indirect request, multi-part question or contextual follow-up.
2. When answering a question about a page, retrieve the page's own FAQ/answer section and any relevant cross-page section. A question may map to more than one section.
3. Preserve page/source distinctions. The same question can have different wording or answers on Home, SalonOS, Pricing and the live database. Do not silently pretend those are identical.
4. If two published sources conflict, do not choose a convenient answer. Use the approved current pricing/entitlement source for plan facts, state the discrepancy if it affects the answer, and direct the visitor to the current page or written confirmation.
5. Pages identified below as having no dedicated FAQ accordion do not have published FAQ questions in the current source. Their actual page information is still included in the main NEXORA website knowledge document. Do not claim these questions are published FAQs or invent a published FAQ section.
6. The production FAQ rows below are a read-only snapshot of public.faqs where is_published = true, read on 2026-12-28. They can change independently of this repository; refresh them from the live table when the site FAQ content changes.

## Page/FAQ source inventory and coverage

| Public page | Current published FAQ/answer source | Source count |
|---|---|---:|
| / Home | 4 “Straight answers” + 10 homepage FAQs | 14 |
| /salon-os SalonOS | 15 live published public.faqs rows + 17 bundled NEXORA_LANDING_FAQS | 32 |
| /pricing Pricing | PRICING_FAQS (includes the first Growth Partner question) | 17 |
| /about About | NEXORA_ABOUT_FAQS | 5 |
| /salon-onboarding Salon Onboarding | onboardingFaqs | 5 |
| /why-nexora Why Nexora | page-local faq array | 6 |
| /growth-partner-rewards Growth Partner Rewards | GROWTH_PARTNER_FAQS, rendered in the page’s Partner Earnings section | 5 |
| /salon-growth Salon Growth | No dedicated FAQ accordion in current page source; page copy remains covered by the main knowledge document | 0 published FAQ entries |
| /partner-rewards Partner Rewards / Top Salon Jaipur Awards | No dedicated FAQ accordion in current page source; competition, registration, eligibility and report-card copy remain covered by the main knowledge document | 0 published FAQ entries |
| /privacy Privacy Notice | No dedicated FAQ accordion in current page source; all policy sections remain covered by the main knowledge document | 0 published FAQ entries |

**Total page-source FAQ/quick-answer entries represented here: 84**, counting repeated questions separately when the site publishes them on multiple pages or in separate live/static sources. This is a source inventory count, not a claim that all questions are unique.

---

## 1. Home — /

### 1.1 “Straight answers” quick-answer cards (4)

**Q: What is NEXORA SalonOS?**  
A: NEXORA SalonOS is a connected platform for creating and managing a salon’s digital presence and supported business workflows. Use the product overview as the fuller answer; do not infer features beyond the verified product and plan information.

**Q: How much does NEXORA SalonOS cost?**  
A: NEXORA SalonOS has a Free Forever option for a basic business profile, marketplace listing and limited booking enquiries. Lite, Grow, Standard and Premium have GST-inclusive monthly and yearly prices. Compare features and confirm the full charge at checkout before paying.

**Q: How long does it take to publish a salon website?**  
A: Choose a template, add your own services, prices, staff and contact details, preview the result on a phone and desktop, then publish when your details are ready. There is no coding step; website sections are configured through forms in your owner workspace.

**Q: Which salon website template should I choose?**  
A: Choose the template whose category matches your main business: haircut studio, barber shop, beauty parlour, nail studio, unisex salon, hair spa, skin clinic, makeup or bridal studio, massage and wellness, or tattoo studio. Open two or three previews, check that the sections match the services you actually sell, and start there. Every template can be customised afterwards.

### 1.2 Homepage FAQs (10)

**Q: What can I use for free?**  
A: Preview all 16 website templates across 15 business categories without signing in. Free Forever covers the basic business profile, marketplace listing and limited booking enquiries. Check Pricing for the publishing, branded website and management features included in each plan.

**Q: How many salon website templates does NEXORA include?**  
A: NEXORA includes 16 salon website templates covering 15 business categories: haircut studio, barber shop, beauty parlour, nail studio, unisex salon, men’s hair studio, hair spa, skin and aesthetic clinic, makeup studio, bridal makeup, hair colour studio, massage and wellness, tattoo and body art, lash and brow, and ayurvedic wellness. Every template can be previewed for free before you sign up.

**Q: Can I preview a template before signing up?**  
A: Yes. All 16 templates open in a full preview without an account. The preview shows the real layout, sections, sample services and pricing so you can judge the design on a phone, tablet and desktop before you create a salon account.

**Q: Do I need coding or design skills to build the website?**  
A: No. You choose a template and fill in plain forms with your salon name, services, prices, staff, timings and images. The template handles the layout, typography and mobile behaviour. Publishing, updating content and changing images never require code.

**Q: Which businesses is NEXORA SalonOS built for?**  
A: NEXORA SalonOS is built for Indian salons, spas and beauty businesses: hair and barber studios, beauty parlours, nail studios, unisex salons, bridal and makeup studios, skin and aesthetic clinics, hair spas, massage and wellness centres, tattoo studios and lash and brow bars.

**Q: What can I manage after my salon website is live?**  
A: Your owner workspace covers appointments and availability, customer records and booking history, staff profiles and schedules, services and prices, billing and payments, product inventory, gallery and customer reviews, and supported WhatsApp workflows. Website content and business records stay in one account.

**Q: How is NEXORA SalonOS priced?**  
A: Compare GST-inclusive monthly and yearly prices on the Pricing page. Yearly plans are billed in one payment. Lite is ₹7,990, Grow ₹14,990, Standard ₹24,990 and Premium ₹49,990 per year. A monthly equivalent shown on a yearly plan is separate from the actual monthly price. For current monthly charges and entitlements, retrieve the Pricing page and approved pricing source before quoting.

**Q: Is there an Android app for salon customers?**  
A: Customers can open the NEXORA Customer App in a browser to find a salon, view services and book available slots. A branded Android app is a separate offer. Confirm custom branding and app scope during a walkthrough.

**Q: How does Nexora help my salon get found online?**  
A: A published salon website gives customers a shareable page with your services, location, hours, reviews and booking options. Keep that information consistent with your Google Business Profile. For local SEO audits, profile updates or marketing consulting, ask Nexora about the service and scope before purchasing.

**Q: Can NEXORA SalonOS work for more than one salon branch?**  
A: NEXORA SalonOS includes branch management for salons that operate several locations, with branch-level staff schedules and bookings. Availability depends on your plan and setup, so confirm the exact branch configuration for your business during onboarding.

---

## 2. SalonOS product landing page — /salon-os

This page uses both its bundled fallback FAQ source and the live public.faqs rows. Keep the two subsections separate because their wording and some commercial statements differ.

### 2.1 Bundled NEXORA_LANDING_FAQS (17)

**Q: What is Nexora SalonOS?**  
A: Nexora SalonOS is a connected platform for beauty and wellness businesses. It brings a published salon website together with owner-side tools for services, staff, customers, appointments, billing, campaigns and business reporting, so a salon can run from one workspace instead of several disconnected tools.

**Q: Which types of businesses can use it?**  
A: Nexora SalonOS is designed for salons and beauty parlours, barbershops, spas and wellness centres, nail studios, tattoo studios, skin and beauty clinics, and multi-location salon businesses. You choose the business type and template when you set up your workspace.

**Q: How can I get started?**  
A: Create a Nexora account from the Get Started button on this page, add your salon details, then configure your services, staff and business settings. Publishing your salon website and sharing its booking link is part of the same workspace.

**Q: What features are included in each plan?**  
A: Only plan inclusions that have been explicitly confirmed are marked in the comparison table. Standard explicitly includes WhatsApp API, attendance and advanced salon management. Other feature-by-plan assignments are still under commercial review, and the table marks them as pending rather than guessing. Displayed monthly and yearly prices include GST.

**Q: How are NEXORA plans billed?**  
A: NEXORA offers monthly and yearly subscription billing. The plan cards above show the GST-inclusive monthly rates, one-payment yearly prices, yearly savings and monthly equivalents. The monthly-equivalent amount on a yearly plan is a comparison only, not its separate monthly billing rate. Subscription plans have 0% Nexora booking commission. Plan selection preserves your plan and billing interval; payment continues through Razorpay Checkout after you proceed.

**Q: Can I pay monthly, cancel or request a refund?**  
A: Monthly and yearly plan choices both continue through the secure Razorpay Checkout flow, where payment availability is checked when checkout starts. Yearly subscriptions are billed in one payment. NEXORA has not published final cancellation, renewal, expiry or refund terms for a paid subscription here; obtain written terms before paying.

**Q: Can I change my subscription plan?**  
A: Subscription plan changes are not handled by a configured billing workflow at the moment. Please confirm plan-change terms with Nexora before you purchase, and choose the plan that matches how you run your salon today.

**Q: Can I manage multiple staff members?**  
A: Yes. The workspace includes staff profiles, staff access, scheduling and staff management tools. The number of staff seats included in each subscription tier has not been configured, so confirm the limit that applies to you before you subscribe.

**Q: Does Nexora support online bookings?**  
A: Customers can choose services and an available time, provide booking details and submit an appointment through a published salon website. The owner workspace manages the booking, and the status is confirmed only after the server-side booking/payment flow returns a confirmed result. Template previews do not create real bookings or payments.

**Q: Can I manage products and billing?**  
A: The application includes owner-side point-of-sale billing, service billing, payment tracking, invoices and expense records, plus a product catalogue with inventory tracking and stock alerts. Which of these are included in each plan is still being confirmed.

**Q: Does Nexora support salon marketing?**  
A: Yes. The Marketing campaigns module builds promotion creatives from your services, offer, promo code and booking link, and exports them for the formats used on social channels. Customer communication, recall and loyalty tools are also part of the workspace. WhatsApp API is confirmed for the Standard plan only.

**Q: Can I use Nexora on mobile and desktop?**  
A: Yes. Nexora runs in the browser and works on phones, tablets and desktops, and the salon websites you publish are responsive. For the day-to-day counter work, a larger screen is easier to use, but nothing is locked to a desktop.

**Q: Where is my business data stored?**  
A: Your workspace data is stored in the Supabase project configured for Nexora, and salon media is stored in Supabase storage. Nexora has not published a specific storage region, so please ask if a data-residency requirement applies to your business.

**Q: How is my data protected?**  
A: Workspace access is tied to your Nexora account, the application supports role-based access for staff, and database policies restrict what each signed-in user can read or change. Nexora does not publish security certifications on this page, so please request the current documentation if a formal assurance is needed.

**Q: How does WhatsApp work with Nexora?**  
A: Click-to-Chat prepares a message for the salon WhatsApp contact and opens WhatsApp so a person can review and send it. Campaign preparation includes marketing opt-in and Do Not Contact checks with opt-out instructions. Business Platform/API bulk sending depends on deployed sender infrastructure, live provider credentials, approved templates and consent; this page does not promise automatic message delivery.

**Q: Are third-party integrations included?**  
A: No third-party integration is included with a Nexora plan today. Add-on capabilities such as WhatsApp API, advanced marketing automation, extra staff seats, extra branches, advanced inventory, advanced analytics, premium website customisation and priority support exist as options, but their rates are not configured and are confirmed directly with Nexora.

**Q: How can I contact support?**  
A: Use the support channel already provided inside your Nexora account. If you are still deciding, the Request a Product Walkthrough form sends an enquiry through the configured server-side demo integration. Nexora has not published a support phone number or support email on this page.

### 2.2 Live published public.faqs snapshot (15)

Source: Supabase production project, public.faqs, is_published = true, ordered by sort_order, read-only snapshot on 2026-12-28.

**Q: What is Nexora SalonOS?**  
A: Nexora SalonOS is a connected platform for beauty and wellness businesses. It brings a published salon website together with owner-side tools for services, staff, customers, appointments, billing, campaigns and business reporting, so a salon can run from one workspace instead of several disconnected tools.

**Q: Which types of businesses can use it?**  
A: Nexora SalonOS is designed for salons and beauty parlours, barbershops, spas and wellness centres, nail studios, tattoo studios, skin and beauty clinics, and multi-location salon businesses. You choose the business type and template when you set up your workspace.

**Q: How can I get started?**  
A: Create a Nexora account from the Get Started button on this page, add your salon details, then configure your services, staff and business settings. Publishing your salon website and sharing its booking link is part of the same workspace.

**Q: What features are included in each plan?**  
A: Only plan inclusions that have been explicitly confirmed are marked in the comparison table. Standard explicitly includes WhatsApp API, attendance and advanced salon management. Other feature-by-plan assignments are still under commercial review, and the table marks them as pending rather than guessing. Displayed annual prices include GST.

**Q: Can I change my subscription plan?**  
A: Subscription plan changes are not handled by a configured billing workflow at the moment. Please confirm plan-change terms with Nexora before you purchase, and choose the plan that matches how you run your salon today.

**Q: Can I manage multiple staff members?**  
A: Yes. The workspace includes staff profiles, staff access, scheduling and staff management tools. The number of staff seats included in each subscription tier has not been configured, so confirm the limit that applies to you before you subscribe.

**Q: Does Nexora support online bookings?**  
A: Yes. Customers can request appointments through your published salon website, and the owner side includes appointment and booking management tools. Plan availability for online booking is still being confirmed, so check the comparison table before you purchase.

**Q: Can I manage products and billing?**  
A: The application includes owner-side point-of-sale billing, service billing, payment tracking, invoices and expense records, plus a product catalogue with inventory tracking and stock alerts. Which of these are included in each plan is still being confirmed.

**Q: Does Nexora support salon marketing?**  
A: Yes. The Marketing campaigns module builds promotion creatives from your services, offer, promo code and booking link, and exports them for the formats used on social channels. Customer communication, recall and loyalty tools are also part of the workspace. WhatsApp API is confirmed for the Standard plan only.

**Q: Can I use Nexora on mobile and desktop?**  
A: Yes. Nexora runs in the browser and works on phones, tablets and desktops, and the salon websites you publish are responsive. For the day-to-day counter work, a larger screen is easier to use, but nothing is locked to a desktop.

**Q: Where is my business data stored?**  
A: Your workspace data is stored in the Supabase project configured for Nexora, and salon media is stored in Supabase storage. Nexora has not published a specific storage region, so please ask if a data-residency requirement applies to your business.

**Q: How is my data protected?**  
A: Workspace access is tied to your Nexora account, the application supports role-based access for staff, and database policies restrict what each signed-in user can read or change. Nexora does not publish security certifications on this page, so please request the current documentation if a formal assurance is needed.

**Q: Are WhatsApp API features included?**  
A: WhatsApp API is confirmed as included in the Standard plan. The other tiers are still under review. API credentials, message template approval and delivery setup are separate platform configuration, and any messaging charged by your provider applies on top of your Nexora plan.

**Q: Are third-party integrations included?**  
A: No third-party integration is included with a Nexora plan today. Add-on capabilities such as WhatsApp API, advanced marketing automation, extra staff seats, extra branches, advanced inventory, advanced analytics, premium website customisation and priority support exist as options, but their rates are not configured and are confirmed directly with Nexora.

**Q: How can I contact support?**  
A: Use the support channel already provided inside your Nexora account. If you are still deciding, the Book a Demo form on this page sends your request through the configured server-side demo integration, and the team can also walk you through plan details. Nexora has not published a support phone number or support email on this page.

**Source-conflict handling for SalonOS:** The live table and bundled fallback copy are both preserved above because the page model appends the reviewed bundled FAQs to its published database FAQs. Where an answer differs (for example, whether only annual or both monthly/yearly prices are shown, or how online-booking plan availability is described), do not guess or silently collapse the difference. Retrieve the current /pricing data and approved entitlement matrix for current billing/plan facts; disclose unresolved source conflict and direct to the visible page/checkout when needed.

---

## 3. Pricing — /pricing

Source: src/lib/nexoraPricing.ts, PRICING_FAQS (17 entries). The first item reuses the first GROWTH_PARTNER_FAQS entry.

**Q: Does a Nexora Growth Partner earn commission for registering a salon or for completed bookings?**  
A: Registering a salon earns no commission. A completed booking by itself earns no commission if payment is unpaid or unsettled. Under the Growth Partner model, any eligible share is based on the Nexora commission actually earned from genuine, verified and settled collections attributed to the referred salon, after refunds and reversals.

**Q: What is Nexora SalonOS?**  
A: Nexora SalonOS is a connected platform for creating a salon website and managing supported salon workflows such as services, staff and appointments. Available features can vary by workspace configuration.

**Q: Which plan is right for my salon?**  
A: Lite is positioned for independent professionals, Grow for small salons with steady bookings, Standard for growing businesses and Premium for established or higher-traffic operations. The comparison table lists the approved feature entitlements for each plan. Include Free Forever when explaining all available options.

**Q: Can I switch plans later?**  
A: Plan changes are not currently handled by a configured subscription workflow. Please confirm plan-change terms with Nexora before purchasing.

**Q: Is there a monthly billing option?**  
A: Yes. Monthly subscription billing is available alongside yearly billing. Select Monthly or Yearly to see the GST-inclusive amount and continue to Razorpay Checkout; payment availability is checked when checkout starts. Yearly monthly-equivalent figures are not monthly instalment rates.

**Q: How does annual billing work?**  
A: Yearly plans are billed in one payment and include GST. The plan cards show the current yearly totals, Monthly × 12 comparison, savings and monthly equivalent. A yearly monthly-equivalent figure is not the separate monthly billing rate. Subscription plans have 0% Nexora booking commission.

**Q: Can I cancel or request a refund?**  
A: Choosing a plan opens Razorpay Checkout, but you are not charged until you authorize and complete payment. Contact Nexora for the applicable cancellation, renewal and refund terms before paying.

**Q: Is WhatsApp API included?**  
A: The approved plan entitlements include the official WhatsApp Business API from the Standard plan onward, at no separate add-on charge. Lite and Grow do not include it. API credentials, delivery setup and subscription checkout are separate platform configuration and are not activated by this pricing page.

**Q: Which plans include a branded website?**  
A: Lite, Grow, Standard and Premium include the no-code website builder and 16 salon template choices. Custom domain connection starts with Grow.

**Q: Can customers book appointments online?**  
A: Yes. Online booking, booking availability and owner-side booking management are included in every plan, Lite through Premium.

**Q: Can I manage multiple staff members?**  
A: Team seats include the salon owner. See the Staff Limit row to compare capacity and the Multi-Staff Services row to compare service assignment tools. Do not invent the contradictory Lite staff-seat number; retrieve the comparison table and disclose any unresolved conflict.

**Q: Does Nexora support salon billing and POS?**  
A: Yes. Owner-side POS billing, service billing, invoices, payment tracking and day-level sales reports are included in every plan. Expense management and revenue reporting start from Grow.

**Q: Is inventory management available?**  
A: Inventory tracking, stock management, low-stock alerts and product sales are included from the Grow plan onward. Inventory reports start from Standard. Lite does not include inventory management.

**Q: Can I collect payments through my own salon QR code?**  
A: Salon QR payment collection is included in every plan, and it stays separate from Nexora subscription payments. QR collection is not a subscription payment method.

**Q: What happens after I select a plan?**  
A: If you are not signed in, your selected plan and billing interval are saved through sign-in. Signed-in salon owners continue to secure Razorpay Checkout, where the selected monthly or yearly total is shown before payment.

**Q: Can I contact support?**  
A: Support service levels are not configured yet, so no plan currently promises Priority or Premium Support. Please use the support channel already provided to your Nexora account.

**Q: Are there additional charges?**  
A: The annual plan prices displayed on this page include GST. Add-on rates and any optional setup or third-party charges are not configured here; ask NEXORA for a written total before making a separate purchase.

---

## 4. About Rogentara / NEXORA — /about

Source: src/lib/nexoraAboutFaqs.ts, rendered by NexoraAboutContent (5 entries).

**Q: Can I browse free salon website templates?**  
A: Yes. All 16 salon website template demos can be previewed for free without signing in. You can explore the layouts from this page and review publishing options on the SalonOS Pricing page.

**Q: Can I download the templates for free?**  
A: These are live demos for the NEXORA website builder. Check the Pricing page for access and publishing terms, or ask App Creator about the separate Android Studio source code offer.

**Q: What does the Android salon app include?**  
A: The ready-made Android app provides service categories, service details, straightforward navigation, and an appointment booking interface. Confirm the exact workflow, integrations, and deliverables in your demo.

**Q: Can I change the branding or add features?**  
A: Yes. Discuss app name, logo, colours, service categories, contact information, screens, and custom workflows with App Creator. Website and admin panel development can also be scoped separately.

**Q: How do I choose between SalonOS and the Android app?**  
A: SalonOS suits businesses that want a website builder and management tools. The Android app is a separate offer for teams that want a branded mobile booking experience. Contact the team for a walkthrough of either option.

---

## 5. Salon onboarding — /salon-onboarding

Source: onboardingFaqs in src/components/nexora-landing/NexoraEcosystemPage.tsx (5 entries).

**Q: Can I create a website for my beauty parlour or salon?**  
A: Yes. Choose a salon category and a suitable NEXORA website template, then add your salon details, services, images and contact information.

**Q: Can I use this for a barber shop or nail studio?**  
A: Yes. NEXORA includes different salon business categories and website templates, including hair salons, barber shops, beauty parlours, nail studios and other supported salon types.

**Q: Can I add my own salon photos and logo?**  
A: Yes. Add your own brand details and suitable photos while setting up your salon website. Use images you own or have permission to publish.

**Q: Will customers be able to book appointments online?**  
A: Booking options depend on your account setup, staff schedules, services and enabled features. Review the booking flow before publishing your website.

**Q: Can I preview my website before it goes live?**  
A: Yes. Review your website design and content, check the desktop and mobile layouts, and make changes before you publish and share it.

---

## 6. Why NEXORA — /why-nexora

Source: page-local faq array in src/components/nexora-landing/NexoraWhyPage.tsx (6 entries).

**Q: What does 0% Nexora booking commission mean?**  
A: Lite, Grow, Standard and Premium charge zero Nexora booking commission. Subscription costs and any applicable payment-provider charges still apply.

**Q: When does the Marketplace Partner fee apply?**  
A: The proposed fee applies to eligible service value on Marketplace Partner bookings after verified capture and completed service. The application is subject to onboarding and settlement approval.

**Q: What happens when a subscription expires?**  
A: When no paid or trial term is active, the workspace uses Free Forever. Expiry changes access to paid tools. Website and customer records are retained. Paid access follows a verified renewal.

**Q: Does expiry automatically switch my salon to Marketplace Partner?**  
A: Marketplace Partner requires recorded consent, eligibility, KYC and a valid settlement configuration. Free Forever is the default fallback. Bookings attributed to a paid plan keep their original commission terms.

**Q: Is a Standard trial available?**  
A: Eligible workspaces can check availability for the 14-day Standard trial on the pricing page. Trial activation does not require card details.

**Q: How are annual savings calculated?**  
A: We compare the yearly payment with 12 payments at the current monthly price for the same plan.

---

## 7. Growth Partner Rewards — /growth-partner-rewards

Source: src/lib/nexoraGrowthPartnerFaqs.ts, rendered in the PartnerEarnings section as “Growth Partner FAQs” (5 entries).

**Q: Does a Nexora Growth Partner earn commission for registering a salon or for completed bookings?**  
A: Registering a salon earns no commission. A completed booking by itself earns no commission if payment is unpaid or unsettled. Under the Growth Partner model, any eligible share is based on the Nexora commission actually earned from genuine, verified and settled collections attributed to the referred salon, after refunds and reversals.

**Q: How does the 15-day activation bonus work?**  
A: The advertised one-time bonus is 10% of Nexora’s eligible commission during the salon’s qualifying 15-day period. A Growth Partner milestone requires 15 consecutive qualifying days, with at least ₹1,000 in genuine settled QR collections after refunds and at least ₹100 cleared Nexora commission per day. The salon must be verified, KYC-approved and QR-active. Bonus eligibility and payment depend on the approved written offer.

**Q: What are the recurring Growth Share rates and the payout cycle?**  
A: The advertised Growth Share is calculated on eligible Nexora commission: Months 1–6: 10%, Months 7–12: 5%, and after month 12: 2%. The material describes a 7-day payout cycle. Cash Growth Share is not enabled through this website. Confirm your rates, start date, eligibility and payout terms in writing before joining.

**Q: Is the Growth Partner share 10% of the salon’s total sales?**  
A: No. The advertised Growth Partner percentage applies to the eligible commission Nexora receives. For example, ₹15,000 of qualifying settled QR collections at a 10% Nexora rate yields ₹1,500 Nexora commission. A 10% activation bonus on that amount is ₹150 under the advertised model.

**Q: How do milestone rewards differ from commission?**  
A: Milestone rewards are separate non-cash benefits based on verified qualifying salons, the published reward levels and claim approval. Check the reward journey on this page for the current levels. Distributor offers, district exclusivity and dashboard earnings previews do not establish payout terms for Growth Partners.

---

## 8. Public pages with no dedicated FAQ accordion in the current source

The following routes are part of the public website, but the inspected source has no separate question/answer FAQ accordion for them. The AI still needs to answer questions about their real page content from the main website knowledge document. The agent must not say these questions are published FAQs or invent a published FAQ list.

### 8.1 Salon Growth — /salon-growth

Current page content describes:
- Customer growth, retention, customer recall and supported follow-up opportunities.
- Digital salon presence and service information.
- Customer discovery and salon profile experiences.
- Business insights and supported reporting.
- Results depend on the salon, configuration and customer consent.
- No Google ranking, customer count, revenue uplift or automated return is guaranteed.
- AI growth/ranking features are demonstrations or planned unless explicitly released.

### 8.2 Partner Rewards / NEXORA Top Salon Jaipur Awards — /partner-rewards

Current page content covers:
- A shared fixed 90-calendar-day competition window and one city-wide start/end date, configured by NEXORA.
- Registration, owner sign-in, NEXORA verification and a Competition ID.
- Public salon directory is opt-in; approved competitors still see participant name, Competition ID, rank, score and verified performance metrics.
- The report card counts captured NEXORA gateway payments linked to completed appointments within the exact 90-day period, unique paying customers and genuine reviews from completed visits.
- Failed, cancelled, refunded or chargeback payments, duplicate customer accounts, unverified reviews and activity outside the window do not count.
- Reward requirements shown on the page include successful payments, verified gateway collections, unique paying customers, verified reviews and a minimum average rating. All conditions are mandatory.
- Admin-configured dates and open/closed registration status determine whether a visitor can apply. Never promise that registration is open or that a reward is approved unless the live page/account confirms it.
- The public profile directory is distinct from member-only competitor reporting.

### 8.3 Privacy Notice — /privacy

Current page content covers:
- Demo request data collected: name, email, salon/business name; optional phone and city; page path, request time, notice version and campaign marker when present.
- Website chat is provided by Tawk.to; WhatsApp messages/contact details are handled by WhatsApp and the connected support inbox provider. Never request passwords, OTPs, card details or secrets in public chat.
- Partner Rewards registration is separate from a demo request. It stores salon name, Jaipur area, address, category, description and profile visibility choices; approved competitor sharing includes salon name, Competition ID, position, score and verified metrics. Public profile listing is opt-in.
- Demo request data is used to answer the enquiry and plan a conversation; the page says no marketing newsletter is sent from the form and details are not sold or handed to a third-party advertising network.
- Demo requests are stored in a private NEXORA Supabase lead register. If an approved CRM integration is connected, the stored request is forwarded server-side; a forwarding failure does not replace or lose the private register entry.
- Demo requests are kept for 180 days and then deleted. Earlier deletion can be requested; an authorised manager processes it and records the deletion in an audit trail.
- Spam protection stores a salted hash of the connection address for 10 minutes; the raw address is not written to the lead register.
- Visitors can request a copy, correction or deletion by using the demo request form and describing the request.
- Privacy notice version changes when the notice changes; the version applying to a demo request is stored with it.
- For Tawk.to and WhatsApp provider processing, provide their published privacy/legal pages. Do not make legal conclusions or guarantees beyond the text.

---

## 9. Exact source mapping and refresh rules

| Page / section | Repository source |
|---|---|
| Home “Straight answers” and homepage FAQs | src/lib/nexoraHomeContent.ts |
| SalonOS bundled FAQ fallback | src/lib/nexoraLandingContent.ts (NEXORA_LANDING_FAQS) |
| SalonOS live FAQ | Production Supabase public.faqs (is_published = true); snapshot dated 2026-12-28 |
| Pricing FAQs | src/lib/nexoraPricing.ts (PRICING_FAQS) |
| About FAQs | src/lib/nexoraAboutFaqs.ts and src/components/nexora-landing/NexoraAboutContent.tsx |
| Salon onboarding FAQs | src/components/nexora-landing/NexoraEcosystemPage.tsx (onboardingFaqs) |
| Why NEXORA FAQs | src/components/nexora-landing/NexoraWhyPage.tsx (faq) |
| Growth Partner FAQs | src/lib/nexoraGrowthPartnerFaqs.ts, rendered by src/components/nexora-landing/growth-rewards/PartnerEarnings.tsx |
| Public route map | src/AppRouter.tsx |

Rebuild and reprocess the Dograh knowledge document whenever any listed source changes, when a FAQ is added/removed/edited, or when public.faqs / landing_sections publishes a different FAQ set. Do not refresh this production database content by writing rows from this document; the database is a read-only source here.

## 10. Completeness limits

- All page FAQ/quick-answer arrays inspected in the current source are represented above.
- The current database FAQ snapshot contains 15 published rows and is explicitly kept separate from the bundled fallback.
- The code renders a 5-question Growth Partner FAQ block on /growth-partner-rewards.
- /salon-growth, /partner-rewards and /privacy currently have no dedicated FAQ accordion. Their actual page content is documented above; no fictional published FAQ list has been added.
- A finite FAQ corpus does not restrict user wording. Visitors may ask any question naturally; this source supplements, not replaces, the full website page/product knowledge and open-ended semantic intent rules.
