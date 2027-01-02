# NEXORA Website Enhancement — Complete Product Requirements Document (PRD)

**Project:** NEXORA SalonOS — Website Content, Product Clarity & FAQ Enhancement  
**Website:** https://nexorasalon.online  
**Document type:** Product Requirements Document (PRD)  
**Status:** Ready for implementation planning  
**Delivery approach:** Section-by-section implementation with QA and approval gates  
**Primary market:** India, with an international expansion-ready brand presentation

---

## 1. Executive Summary

NEXORA's website must explain the complete beauty-business ecosystem in a clear, consistent and customer-friendly way. Visitors should be able to understand what NEXORA offers, what is included in each plan, how the Free Forever offer differs from the 14-Day Standard Trial, how AI Voice Booking and WhatsApp OTP work, and how the wider business modules fit together.

This PRD defines the website content, page structure, UX requirements, FAQ topics, acceptance criteria, QA requirements and release sequence needed to improve the public website without disrupting existing working product functionality.

The work is primarily a **website information, content, navigation and UX enhancement**. It is not authorisation to change production billing, booking logic, payment processing, authentication, commission calculations, databases or AI-agent workflows.

### 1.1 Primary objectives

1. Make NEXORA's product positioning clear: a complete beauty-business ecosystem, with SalonOS as its core salon-management product.
2. Explain Free Forever and the 14-Day Standard Trial as two separate offers.
3. Clearly introduce AI Voice Booking and WhatsApp OTP verification, including security limitations.
4. Explain all four paid plans and their plan-specific entitlements accurately.
5. Make the 16 salon website templates across 15 categories easy to discover and understand.
6. Explain the Customer Web App and separate white-label/Android app offers without confusing them.
7. Give the B2B Beauty Marketplace, Salon Job Portal and Growth Partner Network clear visibility.
8. Explain direct-booking commission and Marketplace Partner commission as separate models.
9. Consolidate fragmented FAQs and remove conflicting statements across pages.
10. Improve navigation, SEO, conversion paths, mobile usability and measurement.

### 1.2 Intended outcomes

A salon owner visiting the website should be able to answer these questions without contacting sales:

- What is NEXORA and which parts of my salon business can it help manage?
- What do I get free, and what can I test for 14 days?
- What happens when the trial ends?
- What is included in Lite, Grow, Standard and Premium?
- Can customers book online or by speaking to an AI voice assistant?
- How does WhatsApp OTP verification work, and how should customers protect their OTP?
- What is the difference between the salon website, Customer Web App and branded Android app?
- What are the B2B Marketplace, Job Portal and Growth Partner Network?
- Does NEXORA charge commission on every booking?

---

## 2. Product and Business Context

### 2.1 Product positioning

**Recommended positioning:** NEXORA is a complete beauty-business ecosystem. NEXORA SalonOS is the core salon-management product, supported by customer-facing booking, website, marketplace, talent and partner modules.

The website must not position NEXORA as only a salon appointment calendar or only a salon website builder.

### 2.2 Confirmed NEXORA offers and modules

The website content should cover the following modules, using the actual product capabilities and current availability:

| Module | What the website should explain |
|---|---|
| NEXORA SalonOS | Salon operations, appointments, customers, staff, POS/billing and other plan-dependent management features |
| Free Salon Website | Free salon website offer with 16 templates across 15 categories; clarify eligibility and publishing conditions |
| Customer Web App | Customer-facing salon discovery/booking experience; distinguish it from the salon-owner dashboard |
| AI Voice Booking | Customers can use voice to get help with appointment booking through the connected booking workflow |
| WhatsApp OTP | Customer verification through the official OTP interface where the workflow is enabled |
| White-Label Website/App Offers | Separately explain branding, customisation, domains, app deliverables, pricing and eligibility |
| B2B Beauty Marketplace | Operational B2B beauty products/supplies marketplace; explain only the ordering/enquiry workflows that currently work |
| Salon Job Portal | Operational portal connecting salon employers and beauty professionals; explain actual listing and application workflows |
| Growth Partner Network | Partner referral and eligible reward programme; registration alone must not be represented as an earning event |
| AI Tools | AI Offer Creator, AI Poster Creator, AI Business Assistant and AI Voice Booking, with actual plan availability clearly stated |

### 2.3 Important distinctions that must be preserved

1. **Free Forever software plan** and **Free Salon Website** are not the same offer.
2. **Free Forever** and the **14-Day Standard Trial** are separate offers with different terms.
3. **Customer Web App** and a separately purchased/branded Android app are different products.
4. The **B2B Beauty Marketplace** being operational does not mean the **Marketplace Partner commission programme** is open.
5. **0% direct-booking commission on paid subscriptions** and the **10% Marketplace Partner booking model** apply to different booking models.
6. WhatsApp Click-to-Chat, automated messaging and WhatsApp Business API messaging must not be described as the same capability.
7. A feature being available in the overall product does not mean it is included in every subscription plan.

---

## 3. Scope

### 3.1 In scope

- Homepage content and positioning improvements.
- Navigation and information architecture improvements.
- Dedicated or expanded AI Voice Booking content.
- WhatsApp OTP explanation and safety messaging.
- Free Forever and 14-Day Trial explanation.
- SalonOS feature overview and plan entitlement clarity.
- Pricing page content corrections and plan comparison clarity.
- Website template and publishing explanations.
- Customer Web App and white-label offer differentiation.
- B2B Beauty Marketplace page/content.
- Salon Job Portal page/content.
- Growth Partner programme page/content.
- Direct booking versus Marketplace Partner commission explanation.
- Consolidated FAQ page and cross-page FAQ consistency.
- Privacy, security, payment, refund and support information links.
- SEO metadata, internal linking and structured data for visible content.
- Analytics event definitions for page and CTA interactions.
- Responsive design, accessibility basics, functional testing and regression testing.

### 3.2 Out of scope — no changes without separate approval

- Production database schema, data or migrations.
- Subscription billing, renewal, cancellation or trial-engine logic.
- Pricing calculations or payment gateway/Razorpay logic.
- Booking creation, slot availability or booking confirmation backend logic.
- WhatsApp OTP authentication implementation, delivery provider or OTP policy changes.
- AI Voice Assistant/Dograh workflow, prompts, tools or credentials.
- Growth Partner reward calculation or payout logic.
- Marketplace Partner commission activation or settlement logic.
- B2B marketplace purchasing, seller payment, delivery or refund functionality.
- Job Portal application or recruitment backend logic.
- SalonOS dashboard redesign or Customer App redesign.
- Removal of existing pages, templates, integrations or routes.
- New paid analytics, CRM, chatbot or marketing services without approval.

---

## 4. Audience and User Journeys

### 4.1 Primary audience

- Salon owners
- Beauty parlours
- Barber shops
- Unisex salons
- Nail, hair, skin, makeup and wellness studios
- Spa and aesthetic businesses

### 4.2 Secondary audience

- Salon customers
- Beauty professionals/job seekers
- B2B beauty product buyers and suppliers
- Growth Partners

### 4.3 Key user journeys

| User | Journey | Desired outcome |
|---|---|---|
| New salon owner | Homepage → Free Forever/Trial → Signup | Understand the offer and start the correct flow |
| Plan evaluator | Homepage → SalonOS → Pricing → Compare plans | Select a suitable plan with clear entitlements |
| Salon owner needing a website | Templates → Preview → Publishing/domain details | Understand what is free and what needs a paid plan or separate offer |
| Salon customer | Customer App/Booking → Service and slot selection → Verification → Confirmation | Complete a booking and understand its actual status |
| Customer using voice | AI Voice Booking → Details → Slot check → OTP if required → Booking result | Receive truthful booking status; no false confirmation |
| Beauty buyer | B2B Marketplace → Product discovery → Actual enquiry/order flow | Understand how to use the marketplace |
| Employer/job seeker | Job Portal → Employer or candidate journey | Understand actual listing/application flow |
| Prospective partner | Growth Partner → Eligibility and terms → Registration | Understand attribution and reward conditions |

---

## 5. Global Content, UX and Engineering Rules

### 5.1 Content rules

- Use plain, direct English for the primary website copy.
- Use Hindi/Hinglish support content where useful and where it can be maintained accurately.
- Answer the customer's question directly before adding conditions or detail.
- Explain important limitations close to the relevant claim, not only in legal footnotes.
- Use “available”, “included”, “supported”, “add-on”, “setup required” and “coming soon” precisely.
- Do not use “free”, “unlimited”, “automatic”, “guaranteed”, “AI-powered” or “included in all plans” unless the exact statement is verified.
- Do not claim market leadership, guaranteed growth, guaranteed bookings, guaranteed jobs or guaranteed partner income without evidence.
- Do not claim a feature is unique to NEXORA merely because competitor websites do not mention it.

### 5.2 Reusable source of truth

Create or use a single approved content/configuration source for:

- Plan names and prices.
- Monthly and annual billing labels.
- GST display treatment.
- Plan entitlements and staff limits.
- Trial duration and trial restrictions.
- Free Forever entitlements.
- Custom domain eligibility.
- WhatsApp Business API eligibility and setup/usage charges.
- Marketplace Partner programme status and commission terms.
- Growth Partner qualifying and reward terms.
- White-label and Android app deliverables and prices.

Avoid duplicating manually maintained claims across the homepage, pricing page, SalonOS page and FAQs. Shared data or a controlled content module should be used where technically appropriate.

### 5.3 Existing site preservation

- Preserve working page routes and URLs wherever possible.
- Preserve existing signup, login, booking, checkout and dashboard flows.
- Do not replace functional components solely for visual consistency.
- Keep existing template previews and working app links.
- Add redirects only when a route change is necessary and approved.
- Verify external module URLs before publishing or changing their labels.

### 5.4 Responsive and accessibility rules

- Support desktop, tablet and mobile layouts.
- Avoid horizontal scrolling on common mobile widths.
- Maintain readable font sizes, spacing and contrast.
- Buttons and links must be keyboard accessible.
- Interactive FAQ controls must expose appropriate accessible labels and state.
- Images need useful alt text; decorative images should not create noisy screen-reader output.
- Do not communicate availability or status using colour alone.

---

# 6. Section-by-Section Functional and Content Requirements

## SECTION 01 — Homepage Hero and Overall Positioning

**Priority:** P0 / Critical  
**Page:** Homepage  
**Type:** Content and UX enhancement

### Problem

The homepage needs to show the wider NEXORA beauty-business ecosystem, while explaining that SalonOS is the core salon-management product. AI Voice Booking, Free Forever and the 14-Day Standard Trial must also be easy to discover.

### Requirements

1. Use a clear headline that describes the beauty-business ecosystem.
2. Explain SalonOS as the core salon-management product.
3. Introduce appointment management, salon website, customer booking and plan-dependent operations.
4. Show AI Voice Booking as a product capability, without overstating what the assistant can do.
5. Show Free Forever and the 14-Day Standard Trial as separate offers.
6. Add links to the Customer App, B2B Marketplace, Salon Job Portal and Growth Partner Network.
7. Preserve the existing 16-template showcase and relevant product visuals.
8. Provide clear primary and secondary CTAs.

### Suggested copy

**Headline:** Run Your Beauty Business. Build Your Brand. Grow with NEXORA.

**Supporting copy:** One connected beauty-business ecosystem for salons, spas, beauty professionals and customers. Manage appointments, customers, staff and billing with NEXORA SalonOS. Give customers an online booking experience and, through supported workflows, AI-powered voice appointment booking with WhatsApp OTP verification.

**Offer labels:** Free Forever | 14-Day Standard Trial | 16 Website Templates

**Primary CTA:** Start Free  
**Secondary CTA:** Explore NEXORA

### Acceptance criteria

- [ ] Headline identifies the broader NEXORA value proposition.
- [ ] SalonOS is identified as the core salon-management product.
- [ ] Free Forever and 14-Day Trial are visually and verbally distinct.
- [ ] AI Voice Booking is discoverable.
- [ ] Ecosystem module links lead to the correct pages.
- [ ] Primary CTA opens the correct registration flow.
- [ ] Secondary CTA opens a valid ecosystem/product overview.
- [ ] Existing homepage components and working links remain functional.
- [ ] Mobile layout does not hide or truncate the primary CTA.

---

## SECTION 02 — Free Forever and 14-Day Standard Trial

**Priority:** P0 / Critical  
**Pages:** Homepage, Pricing, SalonOS and FAQ  
**Type:** Content consistency and conversion UX

### Problem

Customers may confuse the Free Forever software plan with the 14-Day Standard Trial or the free salon website offer. The distinction must be consistent on every page.

### Required content model

#### A. Free Forever

Explain the actual Free Forever entitlements, including the basic business profile and marketplace listing. Add any additional entitlement only after checking the current plan configuration.

#### B. 14-Day Standard Trial

Explain the trial as a separate, time-limited offer:

- Duration: 14 days.
- Trial tier: Standard.
- Trial price: ₹0.
- Credit/debit card: not required, according to the approved current offer.
- Automatic paid charge: not intended; website statement must match actual subscription behaviour.
- Usage limits: apply; explain the actual limits where relevant.
- End of trial: customer can continue with Free Forever or choose a paid plan, according to the actual workflow.

#### C. Free Salon Website

Explain separately that NEXORA offers a free salon website with 16 template choices across 15 categories, subject to the actual website publishing and plan conditions. Do not imply that this offer is the same as Free Forever software.

### Suggested layout

**Card 1 — Free Forever**

- ₹0
- Basic business profile and marketplace listing.
- Any other entitlements only from the approved Free plan matrix.
- CTA: Continue Free.

**Card 2 — 14-Day Standard Trial**

- ₹0 for 14 days.
- Standard trial access subject to usage limits.
- No credit card required, if the live workflow still supports this.
- No automatic paid charge, if verified against the subscription system.
- CTA: Start 14-Day Trial.

**Separate note — Free Salon Website**

- Free website offer.
- 16 templates across 15 categories.
- Explain publishing, domain and customisation conditions separately.

### Required FAQs

1. What is NEXORA Free Forever?
2. What is included in Free Forever?
3. What is the difference between Free Forever and the 14-Day Standard Trial?
4. What can I test during the 14-day trial?
5. Do I need a credit card to start the trial?
6. Will NEXORA automatically charge me after the trial?
7. What happens when the trial ends?
8. Can I continue using Free Forever after the trial?
9. Is the free salon website the same as the Free Forever software plan?

### Acceptance criteria

- [ ] Free Forever, Standard Trial and Free Salon Website are separately explained.
- [ ] The 14-day duration is visible wherever the trial is promoted.
- [ ] Trial usage limits are not hidden or omitted where they materially affect use.
- [ ] No-card and no-automatic-charge statements match the actual workflow.
- [ ] Trial expiry behaviour is accurate.
- [ ] Every page uses consistent wording.
- [ ] No page incorrectly says NEXORA does not provide a free trial.
- [ ] CTAs open the correct flow.

---

## SECTION 03 — AI Voice Appointment Booking

**Priority:** P0 / Critical  
**Pages:** Homepage, AI Voice Booking detail section/page and FAQ  
**Type:** New content section/page

### Problem

AI Voice Booking is a product capability but is not clearly explained on the public website. Customers need to understand what the assistant can do and when a booking is actually confirmed.

### Requirements

Explain:

- Customers can speak to the AI Voice Assistant for booking assistance.
- The assistant collects the details required by the connected booking workflow.
- The connected workflow checks available booking options where supported.
- Required customer verification must be completed.
- The connected booking system must successfully create the appointment before the assistant says the appointment is confirmed.
- Customers can use the normal online booking route as an alternative.

### Suggested copy

**Headline:** Book Your Salon Appointment with Your Voice

**Copy:** Customers can speak naturally to the NEXORA AI Voice Assistant to get help with salon appointment booking. The assistant guides the customer through the supported booking steps and checks the connected booking workflow. An appointment is confirmed only after the booking system successfully creates it.

### Suggested customer journey

1. Start a conversation with the AI Voice Assistant.
2. Share the requested salon, service and appointment details.
3. The assistant checks the connected booking workflow for available options.
4. Complete any required customer verification.
5. The customer receives the actual booking result.

### Required failure and safety states

| Situation | Required behaviour |
|---|---|
| Requested slot unavailable | Explain that the slot is unavailable and offer only verified alternatives |
| Booking request fails | Clearly state that the booking was not confirmed |
| Required verification incomplete | Do not confirm the booking |
| Booking system unavailable | Explain that confirmation cannot currently be completed |
| Payment pending | Do not say the payment is successful |
| Booking succeeds | Confirm only the booking details returned by the booking system |
| Unverified price or hours | Do not invent or confidently confirm them |

### Acceptance criteria

- [ ] AI Voice Booking is visible from the homepage.
- [ ] A dedicated page or well-defined detail section is available.
- [ ] The customer journey reflects the real implementation.
- [ ] The assistant does not claim a booking is confirmed before backend success.
- [ ] The assistant does not invent prices, opening hours or availability.
- [ ] Failure and pending states are explained honestly.
- [ ] Normal online booking remains available and functional.
- [ ] No unsupported claim is made about languages, booking types or integrations.

---

## SECTION 04 — WhatsApp OTP and Customer Verification

**Priority:** P0 / Critical  
**Pages:** AI Voice Booking, Customer Booking/Help content and FAQ  
**Type:** New content and safety explanation

### Problem

The website must explain the WhatsApp OTP customer-verification process and make it clear that customers must never speak their OTP to the voice assistant.

### Suggested copy

**Headline:** Secure Customer Verification with WhatsApp OTP

**Copy:** NEXORA supports WhatsApp OTP verification in the customer booking journey where the verification workflow is enabled. Customers enter their OTP through the official verification interface to complete the required verification step.

**Safety notice:** Your OTP is private. Never share your OTP with a voice assistant, salon employee or another person. Enter it only on the official verification screen.

### Requirements

- Explain when OTP verification is required, according to the real flow.
- Show where customers enter the OTP.
- Explain resend, expiry and retry behaviour only after checking actual system settings.
- Explain the real fallback route if WhatsApp OTP is not delivered.
- Do not display or speak OTP values through the AI assistant.
- Do not expose OTPs in public logs, analytics, screenshots or customer-facing AI responses.
- Do not imply OTP alone guarantees complete account security.

### Acceptance criteria

- [ ] OTP explanation appears near the Voice Booking explanation.
- [ ] FAQ explains where the OTP must be entered.
- [ ] Customer is explicitly told not to speak the OTP to the AI assistant.
- [ ] OTP is entered only through the official verification interface.
- [ ] No unverified expiry, delivery-time or encryption statement is published.
- [ ] Failed required verification does not result in a confirmed booking.
- [ ] Support/fallback guidance matches the actual product flow.

---

## SECTION 05 — SalonOS Feature Overview

**Priority:** P1 / High  
**Page:** Existing SalonOS/Platform page  
**Type:** Existing page enhancement

### Problem

SalonOS capabilities are spread across product and pricing content. A clear feature overview should explain each functional area and its plan dependency.

### Required feature groups

| Feature group | Website explanation |
|---|---|
| Website Builder | Templates, salon branding, services, pricing, staff profiles, photos and contact information |
| Appointment Management | Online appointment booking, availability and booking management |
| Walk-in Queue | Walk-in management and queue visibility, where supported by plan/configuration |
| Customer CRM | Customer profiles, contact records and booking history, according to plan |
| Staff Management | Staff profiles, roles, schedules and plan-based staff-seat limits |
| POS and Billing | Service billing, invoices, payment tracking and sales records |
| Deposits | Razorpay advance deposits and payment status, subject to setup and actual configuration |
| Inventory | Stock tracking, low-stock alerts and product sales according to plan |
| WhatsApp | Distinguish Click-to-Chat, automated messages and official WhatsApp Business API |
| Reports | Sales, expense and inventory reports according to plan |
| Branches | Branch management and setup/plan conditions |
| AI Tools | AI Offer Creator, AI Poster Creator, AI Business Assistant and AI Voice Booking, with plan eligibility |

### Feature card requirements

Each feature card must contain:

1. Feature name.
2. Plain-language description.
3. Who benefits from the feature.
4. Plan eligibility or required setup.
5. Link to the relevant detailed page, FAQ or pricing row.

### Acceptance criteria

- [ ] Features are grouped by business task.
- [ ] Plan restrictions are visible.
- [ ] No feature is described as available on every plan unless verified.
- [ ] All feature links work.
- [ ] Third-party integration/setup requirements are visible.
- [ ] SalonOS page does not contradict the Pricing page.

---

## SECTION 06 — Pricing and Plan Comparison

**Priority:** P0 / Critical  
**Page:** Existing `/pricing` page  
**Type:** Existing page correction and enhancement

### Known annual price reference

The latest known annual prices are:

| Plan | Annual price (GST inclusive) | Approximate monthly equivalent* |
|---|---:|---:|
| Lite | ₹7,990 | ₹666 |
| Grow | ₹14,990 | ₹1,249 |
| Standard | ₹24,990 | ₹2,083 |
| Premium | ₹49,990 | ₹4,166 |

*Monthly equivalent is calculated by dividing the annual price by 12. It is not a monthly instalment. The live pricing page also has monthly billing options; those must be displayed separately and taken from the current approved pricing configuration.*

### Required comparison rows

- Monthly billing price.
- Annual billing price.
- GST treatment.
- Staff-seat limits, including owner.
- Website builder and template access.
- Custom domain eligibility.
- Online booking.
- POS and billing.
- Inventory tracking.
- Inventory reports.
- WhatsApp Business API eligibility.
- AI tools and AI Voice Booking eligibility.
- Multi-branch availability.
- Support/onboarding, only where confirmed.

### Known plan details requiring consistency

- Staff seats including owner: Lite 4, Grow 8, Standard 15, Premium unlimited (must be checked against the current entitlement source before publishing).
- Inventory tracking/stock and low-stock capabilities start at Grow (verify the live plan matrix).
- Inventory reports are available from Standard (verify the live plan matrix).
- WhatsApp Business API is included from Standard onward, subject to provider configuration and applicable message/provider charges.
- Custom domain eligibility starts with Grow (verify current policy and any setup charges).
- Multi-branch management may depend on plan or separate add-on/setup.
- Do not promise priority support unless the support entitlement is actually configured.

### Required explanations

- Annual monthly-equivalent is not the monthly payment amount.
- Clearly label monthly versus yearly billing.
- Clearly state whether GST is included or excluded.
- Explain staff seats and whether owner counts as a seat.
- Explain add-on, provider configuration and message charges.
- Explain that white-label Android apps are separate offers unless the plan matrix explicitly says otherwise.
- Explain cancellation, renewal and refund policy only after the approved policy is supplied.

### Acceptance criteria

- [ ] Monthly and yearly prices are visually distinct.
- [ ] Annual monthly-equivalent is clearly labelled as an equivalent, not an instalment.
- [ ] Prices and GST treatment match the approved current pricing source.
- [ ] Staff limits match plan configuration.
- [ ] Inventory and WhatsApp entitlements match the source of truth.
- [ ] AI feature availability is not overstated.
- [ ] Custom domain and multi-branch conditions are clear.
- [ ] No contradictory plan entitlement remains on other pages.

---

## SECTION 07 — Free Salon Website and 16 Templates

**Priority:** P1 / High  
**Page:** Existing website templates/builder section  
**Type:** Existing page enhancement

### Problem

The website displays the templates, but the difference between preview, customisation, publishing, domain and separate white-label products should be clear.

### Required content

- Explain the free salon website offer.
- Show 16 templates across 15 categories.
- Explain how to select and preview a template.
- Explain customisation of salon name, branding, services, prices, images and contact details.
- Explain website publishing eligibility and any restrictions.
- Explain custom-domain eligibility separately.
- Explain that website template preview, publishing and source-code ownership are not the same thing.

### Template categories

1. Haircut Studio
2. Barber Shop
3. Beauty Parlour
4. Nail Studio
5. Unisex Salon
6. Men’s Hair Studio
7. Hair Spa & Hair Care
8. Skin & Aesthetic Clinic
9. Makeup Studio
10. Bridal Makeup
11. Hair Colour Studio
12. Massage & Wellness
13. Tattoo & Body Art
14. Lash & Brow
15. Ayurvedic Wellness

There are 16 templates across these 15 categories, with two Beauty Parlour template variants. The published names and category labels must match the actual template catalogue.

### Acceptance criteria

- [ ] All 16 templates are visible and accessible.
- [ ] All 15 categories are named correctly.
- [ ] Preview, customisation and publishing are described separately.
- [ ] Custom-domain eligibility matches the current plan rules.
- [ ] No claim of source-code ownership/download is made unless the offer includes it.
- [ ] Template links work on mobile and desktop.

---

## SECTION 08 — Customer Web App and White-Label/Android App Offers

**Priority:** P1 / High  
**Pages:** Customer App, About, pricing and relevant product pages  
**Type:** Content clarification

### Problem

The Customer Web App, salon website, ready-made branded Android app and Android Studio source-code offer must not be confused with one another.

### Required product distinctions

| Product | Required explanation |
|---|---|
| NEXORA Customer Web App | Customer-facing discovery and booking experience; not the salon owner dashboard |
| Salon Website | Public branded website for the salon |
| Ready-made Android App | Separate branded app offer; explain deliverables, eligibility, pricing and deployment scope |
| Android Studio Source Code | Separate developer/source-code offer; explain exactly what is delivered |
| White-Label App | Explain branding, customisation, deployment, licensing, maintenance and support scope |

### Acceptance criteria

- [ ] Customer Web App is clearly distinguished from the salon dashboard.
- [ ] Web app and Android app have separate descriptions.
- [ ] Separate app pricing is not mixed into SalonOS subscription pricing.
- [ ] Licensing, customisation and support claims are approved.
- [ ] Each CTA links to the correct offer or enquiry flow.

---

## SECTION 09 — B2B Beauty Marketplace

**Priority:** P1 / High  
**Page:** Dedicated B2B Marketplace page or existing landing page enhancement  
**Type:** Dedicated ecosystem content

### Purpose

Explain the operational B2B Beauty Marketplace as a distinct NEXORA ecosystem module.

### Required content

- Marketplace purpose and intended users.
- Buyer and supplier use cases.
- Product/category discovery.
- Actual product enquiry or ordering process.
- Seller onboarding requirements, if supported.
- Payment, delivery, returns and dispute policies, only where supported and documented.
- Customer/supplier support route.
- Clear link to the operational marketplace.

### Suggested copy

**Headline:** Discover Beauty Products and Business Supplies in One Marketplace.

**Copy:** Explore the NEXORA B2B Beauty Marketplace to discover beauty products and business-supply opportunities. View available products and use the enquiry or ordering options provided on the marketplace.

### Acceptance criteria

- [ ] Page links to the operational B2B Marketplace.
- [ ] Buyers and sellers can understand the supported workflow.
- [ ] No unsupported claim about verified suppliers, nationwide delivery, lowest prices or marketplace scale.
- [ ] Payment and delivery statements reflect current marketplace operations.
- [ ] Marketplace Partner commission is explained separately from marketplace product purchasing.

---

## SECTION 10 — Salon Job Portal

**Priority:** P1 / High  
**Page:** Dedicated Salon Job Portal page or landing page enhancement  
**Type:** Dedicated ecosystem content

### Purpose

Explain the operational connection between salon employers and beauty professionals.

### Required content

- Employer journey.
- Job-seeker journey.
- Job listing workflow.
- Candidate profile and skill information, where supported.
- Application workflow.
- Employer-candidate contact process.
- Listing, registration and verification conditions.
- Privacy and applicant-data handling.
- Link to the operational Salon Job Portal.

### Suggested copy

**Headline:** Find Beauty Talent. Discover Salon Opportunities.

**Copy:** The NEXORA Salon Job Portal connects salon businesses looking for professionals with people exploring opportunities in the beauty and wellness industry.

### Acceptance criteria

- [ ] Employer and job-seeker journeys are separate and clear.
- [ ] Listing and application workflows are explained accurately.
- [ ] No guaranteed placement or job claim is made.
- [ ] Portal link works.
- [ ] Privacy and application data handling are explained.

---

## SECTION 11 — Growth Partner Network

**Priority:** P1 / High  
**Page:** Existing Growth Partner page enhancement  
**Type:** Programme explanation and trust content

### Required content

1. Who can join the programme.
2. How salon referral attribution works.
3. Why salon registration alone does not create an earning entitlement.
4. Eligible settled collection rules.
5. Refund and reversal adjustments.
6. Qualifying daily activity and consecutive-day conditions.
7. Reward/claim processing timeline.
8. Applicable tax/TDS treatment, if confirmed by the programme terms.
9. Claim submission and support process.
10. Programme availability and current terms.

### Known programme rules to verify against the current signed terms before publication

- Registration alone does not qualify for partner commission.
- Rewards relate to genuine, verified and settled collections attributed to the referred salon.
- The known qualifying condition includes at least ₹1,000 eligible settled QR volume after refunds per qualifying day for 15 consecutive qualifying days.
- Claim processing is described as days 16–30.
- Refunds, reversals and adjustments must be accounted for.

### Suggested copy

**Headline:** Grow with NEXORA. Build a Beauty Business Network.

**Copy:** The NEXORA Growth Partner Network enables eligible partners to refer salons and participate in the approved reward programme. Rewards depend on verified referral attribution, qualifying settled collections and the applicable programme conditions.

### Acceptance criteria

- [ ] Registration and qualifying revenue are clearly distinguished.
- [ ] Reward rules match the current approved programme terms.
- [ ] No guaranteed income or guaranteed payout claim is made.
- [ ] Examples are mathematically correct and include applicable caveats.
- [ ] Claim timing and conditions are understandable.
- [ ] Terms and support links are accessible.

---

## SECTION 12 — Direct Booking Commission vs Marketplace Partner Commission

**Priority:** P0 / Critical  
**Pages:** Pricing, Marketplace Partner content and FAQ  
**Type:** Commercial clarity

### Problem

Customers may assume that the 10% Marketplace Partner commission applies to every salon booking. It must be distinguished from the paid SalonOS subscription model.

### Required explanation

#### Paid SalonOS subscription — direct bookings

**0% NEXORA booking commission** on direct bookings under paid subscription plans, subject to the current subscription terms.

#### Marketplace Partner booking model

The stated model is:

- 10% NEXORA commission on eligible Marketplace Partner bookings.
- 90% salon share before applicable fees, taxes and adjustments.
- Applies only to the defined eligible Marketplace Partner booking flow.
- Programme enrollment is currently described as Coming Soon; maintain that status until the programme is actually open.

### Required warning

The B2B Beauty Marketplace being operational does not mean that Marketplace Partner booking commission enrollment is open.

### Acceptance criteria

- [ ] Direct subscription bookings clearly show 0% NEXORA commission.
- [ ] Marketplace Partner bookings clearly show the 10%/90% model.
- [ ] Eligibility and settlement conditions are explained.
- [ ] Coming Soon status is visible while enrollment is unavailable.
- [ ] No page implies that all bookings attract 10% commission.
- [ ] All commission examples are reviewed for mathematical accuracy and fee/tax caveats.

---

## SECTION 13 — Consolidated FAQ System

**Priority:** P0 / Critical  
**Page:** New `/faq` page, plus contextual FAQ snippets on relevant pages  
**Type:** New feature/content page

### Functional requirements

- Searchable FAQ questions.
- Expand/collapse answers.
- Category navigation or filters.
- Internal links to Pricing, SalonOS, Customer App and ecosystem pages.
- Mobile-friendly layout.
- Keyboard-accessible controls.
- FAQ structured data only for questions and answers visible on the page.
- No contradictory duplicated answers across pages.

### FAQ categories and questions

#### A. Free Forever and Trial

1. What is NEXORA Free Forever?
2. What features are included in Free Forever?
3. What is the difference between Free Forever and the 14-Day Standard Trial?
4. What is included in the 14-Day Standard Trial?
5. Do I need a credit card to start the trial?
6. Will NEXORA automatically charge me after the trial?
7. What happens when my trial ends?
8. Can I continue with Free Forever after the trial?
9. Is the free salon website the same as the Free Forever software plan?

#### B. AI Voice Booking

10. Can customers book appointments using their voice?
11. How does AI Voice Booking work?
12. Can the AI assistant check available appointment slots?
13. When is a booking officially confirmed?
14. What happens if a booking request fails?
15. Can customers book without using the AI assistant?

#### C. WhatsApp OTP and Security

16. What is WhatsApp OTP verification?
17. Where should customers enter their OTP?
18. Should customers tell their OTP to the AI assistant?
19. What happens if an OTP is not received?
20. Can a booking be confirmed without successful required verification?

#### D. Salon Website and Templates

21. Are all 16 templates available to preview?
22. How are 16 templates organised across 15 categories?
23. Do I need coding skills to create my salon website?
24. Can I customise my salon branding?
25. Which plan supports a custom domain?
26. Is template preview the same as website publishing?

#### E. SalonOS and Pricing

27. What is included in Lite, Grow, Standard and Premium?
28. Are prices inclusive of GST?
29. What is the difference between monthly and yearly billing?
30. How many staff seats are included in each plan?
31. Which plans support inventory management?
32. Which plans support WhatsApp Business API?
33. Are WhatsApp provider and message charges included?
34. Does NEXORA charge commission on direct bookings?
35. Can I manage multiple branches?
36. How do cancellation, renewal and refund terms work?

#### F. Customer App and White-Label Apps

37. What is the NEXORA Customer Web App?
38. Can customers discover salons and book appointments?
39. Is a branded Android app included in SalonOS?
40. What is the difference between the Customer Web App and a white-label Android app?
41. Can I customise my app branding?

#### G. Business Ecosystem

42. What is the NEXORA B2B Beauty Marketplace?
43. How can a salon use the B2B Marketplace?
44. What is the NEXORA Salon Job Portal?
45. Can salon owners find beauty professionals through the Job Portal?
46. What is the Growth Partner Network?
47. Does a partner earn money just for registering a salon?
48. What are the qualifying conditions for partner rewards?
49. Is the Marketplace Partner commission programme open?

#### H. Payments, Privacy and Support

50. How do Razorpay advance deposits work?
51. What happens if a payment is pending or fails?
52. How does NEXORA handle customer information?
53. How can I contact NEXORA support?
54. Where can I find cancellation, renewal and refund terms?

### FAQ answer-writing rules

- Answer the question directly in the first sentence.
- State conditions and limitations immediately after the answer.
- Link to the relevant feature or pricing page.
- Do not say “all features included” if plans differ.
- Do not use speculative or aspirational product behaviour as a factual answer.
- Keep language understandable to a salon owner.
- Ensure each answer matches current product behaviour and approved commercial policy.

### Acceptance criteria

- [ ] All eight FAQ categories are present.
- [ ] Search returns relevant visible questions.
- [ ] Questions expand and collapse correctly.
- [ ] Keyboard and screen-reader accessibility is reasonable.
- [ ] All internal links work.
- [ ] FAQ schema matches visible FAQ content.
- [ ] No contradictory answer remains on homepage, pricing or SalonOS pages.

---

## SECTION 14 — Privacy, Security and Trust

**Priority:** P1 / High  
**Pages:** Privacy, AI Voice Booking, FAQ, Terms and support pages  
**Type:** Trust and policy clarity

### Required topics

| Topic | Required explanation |
|---|---|
| Customer verification | WhatsApp OTP process and customer responsibility |
| Booking confirmation | Confirmation only after successful booking-system response |
| Customer data | What information is collected and why, based on actual privacy policy |
| Staff permissions | Role-based access, only where supported |
| Payments | Payment status and payment verification behaviour |
| AI limitations | No invented prices, hours, availability or booking confirmations |
| Privacy | Clear link to privacy policy and data handling explanation |
| Terms | Terms of service and subscription/trial conditions |
| Refunds | Approved cancellation and refund policy |
| Support | Genuine support channel and business contact details |

### Claims requiring evidence before publication

Do not publish technical claims such as end-to-end encryption, specific data residency, retention periods, certifications, penetration-test status or regulatory compliance unless verified by the relevant engineering/security owner and supported by current documentation.

### Acceptance criteria

- [ ] Privacy and Terms pages are accessible.
- [ ] OTP and AI safety explanations are available near the relevant features.
- [ ] Payment and booking states are not conflated.
- [ ] Security claims have an internal evidence owner.
- [ ] Support contact details are real and monitored.
- [ ] Refund/cancellation wording matches the approved policy.

---

## SECTION 15 — Contact, Support and Conversion Paths

**Priority:** P1 / High  
**Pages:** Global navigation/footer and contextual CTAs  
**Type:** Conversion UX

### Required CTA mapping

| Visitor intent | CTA |
|---|---|
| New salon owner | Start Free |
| Wants to test Standard | Start 14-Day Trial |
| Comparing plans | Compare Plans |
| Wants product detail | Explore SalonOS |
| Interested in voice booking | Explore AI Voice Booking |
| Wants a salon website | Explore Templates |
| Wants to book as a customer | Open Customer App |
| Wants beauty products | Open B2B Marketplace |
| Looking for salon staff | Open Salon Job Portal |
| Wants to become a partner | Explore Growth Partner |
| Needs help | Contact NEXORA |

### Requirements

- Every CTA must lead to the correct destination.
- No button may lead to a blank, unavailable or irrelevant page.
- Demo request must not imply automatic paid-plan activation.
- Forms must show clear success and failure messages.
- Existing WhatsApp support links should be retained only if they are operational.
- Avoid excessive CTAs competing within the same section.

### Acceptance criteria

- [ ] All CTAs have valid destinations.
- [ ] Forms show submission status.
- [ ] Contact channels are verified.
- [ ] Primary action is visually clear on desktop and mobile.
- [ ] No inactive or placeholder CTA is shown as operational.

---

## SECTION 16 — SEO and Search Visibility

**Priority:** P1 / High  
**Pages:** All public marketing pages  
**Type:** Technical and content SEO

### Suggested page/topic mapping

| Page | Main search topic |
|---|---|
| Homepage | Salon software India / beauty business ecosystem |
| SalonOS | Salon management software |
| AI Voice Booking | AI salon appointment booking |
| Pricing | Salon software pricing India |
| Templates | Salon website templates |
| Customer App | Salon appointment booking app |
| B2B Marketplace | Beauty products wholesale marketplace |
| Salon Job Portal | Salon jobs and beauty professionals |
| Growth Partner | Beauty business referral partner |

### Technical requirements

- One descriptive H1 per page.
- Logical H2/H3 hierarchy.
- Unique title and meta description.
- Canonical URLs.
- Preserve existing robots rules and sitemap behaviour.
- Descriptive image alt text.
- Internal links between relevant pages.
- Breadcrumbs on deeper pages where appropriate.
- FAQ structured data only for visible FAQs.
- No duplicate pages for content already present.
- No keyword stuffing or unsupported ranking claims.

### Acceptance criteria

- [ ] Existing indexed routes remain accessible.
- [ ] New pages are included in the sitemap where appropriate.
- [ ] Titles and descriptions are unique and accurate.
- [ ] Canonical tags are correct.
- [ ] No accidental `noindex` on public marketing pages.
- [ ] Structured data matches visible page content.
- [ ] Existing SEO routes are not removed without approval.

---

## SECTION 17 — Analytics and Conversion Measurement

**Priority:** P2 / Medium  
**Pages:** Public marketing site  
**Type:** Measurement

### Events to consider

- `homepage_cta_click`
- `free_forever_click`
- `trial_start_click`
- `pricing_plan_view`
- `pricing_plan_select`
- `template_preview_open`
- `customer_app_open`
- `voice_booking_page_view`
- `marketplace_open`
- `job_portal_open`
- `growth_partner_open`
- `faq_search`
- `faq_question_expand`
- `contact_form_submit`

### Measurement rules

- Reuse the existing analytics system if available.
- Do not introduce a new paid analytics service without approval.
- Do not send OTPs, passwords, payment credentials or private booking details into analytics.
- Distinguish CTA clicks from successful registrations and actual trial activations.
- Use anonymous or appropriately minimised event properties.
- Document event names and intended meaning.

### Acceptance criteria

- [ ] Events use consistent names.
- [ ] CTA clicks can be measured.
- [ ] Successful signup and trial activation are separate events, if existing instrumentation supports them.
- [ ] Sensitive customer data is not captured.
- [ ] Existing analytics functionality is not broken.

---

# 7. Recommended Navigation and Information Architecture

The following is the proposed structure. Existing working routes should be preserved and reused where possible rather than recreated unnecessarily.

```text
NEXORA
├── Home
├── Platform
│   ├── SalonOS
│   ├── AI Voice Booking
│   ├── Customer App
│   └── Website Builder
├── Explore
│   ├── Website Templates
│   ├── B2B Beauty Marketplace
│   ├── Salon Job Portal
│   └── Growth Partner Network
├── Plans
│   ├── Free Forever
│   ├── 14-Day Standard Trial
│   ├── Pricing
│   └── Compare Plans
└── Support
    ├── FAQs
    ├── Contact / Help
    ├── Privacy Policy
    ├── Terms and Conditions
    └── Cancellation / Refund Policy
```

### Navigation requirements

- Avoid overcrowding the primary navigation.
- Use dropdowns or grouped links where appropriate.
- Keep Start Free and Compare Plans easy to find.
- Keep Customer App access visible to customer-facing visitors.
- Ensure all new navigation items work on mobile.

---

# 8. Implementation and Release Sequence

Implement the PRD in controlled releases. Complete, test and approve each section or small group of related sections before moving forward.

## Phase 1 — Conversion and critical information

1. Section 01 — Homepage positioning.
2. Section 02 — Free Forever and 14-Day Trial.
3. Section 03 — AI Voice Booking.
4. Section 04 — WhatsApp OTP.
5. Section 06 — Pricing consistency.
6. Section 12 — Commission clarity.
7. Section 13 — Consolidated FAQ.

**Release goal:** Customers can understand the product, free offers, trial, AI booking, verification, prices and commission model.

## Phase 2 — Product and ecosystem information

1. Section 05 — SalonOS feature overview.
2. Section 07 — Website templates.
3. Section 08 — Customer App and white-label offers.
4. Section 09 — B2B Beauty Marketplace.
5. Section 10 — Salon Job Portal.
6. Section 11 — Growth Partner Network.

**Release goal:** Customers can understand the individual product modules and how they relate to NEXORA.

## Phase 3 — Trust, discoverability and measurement

1. Section 14 — Privacy, Security and Trust.
2. Section 15 — Contact, Support and CTAs.
3. Section 16 — SEO.
4. Section 17 — Analytics.

**Release goal:** Improve trust, search visibility, contact pathways and measurement without compromising customer privacy.

---

# 9. Mandatory QA and Release Approval Gates

Every section must pass the relevant checks before it is considered complete.

| Test area | Expected result |
|---|---|
| Desktop layout | Correct layout, readable content and working controls |
| Mobile layout | No overflow, broken cards or hidden CTAs |
| Tablet layout | Sections reflow appropriately |
| Navigation | Links open the correct pages |
| Pricing | Prices, GST labels and entitlements match approved data |
| Free Trial | Correct trial flow; no unexpected charge or misleading statement |
| AI Booking | No false booking confirmation |
| OTP | OTP is not requested verbally; official interface is explained |
| Customer App | Existing booking journey still works |
| Forms | Clear success and error states |
| SEO | Correct metadata, canonical and sitemap behaviour |
| Accessibility | Keyboard controls and readable contrast |
| Regression | Existing login, booking, payment and dashboard flows remain unaffected |
| Production | Deployment is made only after the agreed approval gate |

### Release rule

**Section implemented → QA passed → screenshots/test evidence reviewed → approval received → next section.**

Do not merge or deploy a production change before the agreed approval. A content-only PR must still be tested for route, navigation, responsive and regression impact.

---

# 10. Final Definition of Done

The website enhancement is complete only when all applicable items below are verified.

- [ ] Homepage explains the complete NEXORA ecosystem.
- [ ] SalonOS is clearly positioned as the core salon-management product.
- [ ] Free Forever and the 14-Day Standard Trial are separately explained.
- [ ] Free Salon Website is separately explained.
- [ ] AI Voice Booking information is visible and accurate.
- [ ] WhatsApp OTP instructions and safety notice are clear.
- [ ] Booking confirmation is described accurately.
- [ ] SalonOS feature entitlements match approved plan data.
- [ ] All four plans have consistent pricing and billing labels.
- [ ] 16 templates across 15 categories are explained accurately.
- [ ] Customer Web App and Android/white-label offers are differentiated.
- [ ] B2B Beauty Marketplace is clearly explained and linked.
- [ ] Salon Job Portal is clearly explained and linked.
- [ ] Growth Partner rules are accurately explained.
- [ ] 0% direct subscription booking commission and 10% Marketplace Partner model are differentiated.
- [ ] Marketplace Partner programme availability is correctly labelled.
- [ ] New FAQ page contains all approved categories and answers.
- [ ] Privacy, security, refund and support information is accessible.
- [ ] CTAs and internal links work.
- [ ] Mobile, tablet and desktop QA pass.
- [ ] SEO and structured data checks pass.
- [ ] Analytics does not capture sensitive customer data.
- [ ] Regression tests pass.
- [ ] Production deployment is approved and verified.

---

# 11. Implementation Checklist by Section

Use this checklist to track section-level completion. Mark a section complete only after its acceptance criteria and QA evidence have been reviewed.

| Section | Description | Priority | Status |
|---|---|---|---|
| 01 | Homepage hero and positioning | P0 | Not started |
| 02 | Free Forever and 14-Day Trial | P0 | Not started |
| 03 | AI Voice Booking | P0 | Not started |
| 04 | WhatsApp OTP and verification | P0 | Not started |
| 05 | SalonOS feature overview | P1 | Not started |
| 06 | Pricing and plan comparison | P0 | Not started |
| 07 | Free Salon Website and 16 templates | P1 | Not started |
| 08 | Customer Web App and white-label apps | P1 | Not started |
| 09 | B2B Beauty Marketplace | P1 | Not started |
| 10 | Salon Job Portal | P1 | Not started |
| 11 | Growth Partner Network | P1 | Not started |
| 12 | Booking commission clarity | P0 | Not started |
| 13 | Consolidated FAQ | P0 | Not started |
| 14 | Privacy, security and trust | P1 | Not started |
| 15 | Contact, support and CTAs | P1 | Not started |
| 16 | SEO and search visibility | P1 | Not started |
| 17 | Analytics and conversion measurement | P2 | Not started |

---

# 12. Open Verification Items Before Publishing

The following items must be checked against the current production product, approved business terms or source-of-truth configuration before the final copy is published. This prevents the website from making claims that are not supported by current product behaviour.

1. Confirm the current Free Forever feature/entitlement list.
2. Confirm the exact 14-Day Standard Trial limits and trial-end behaviour.
3. Confirm that no credit card is required and no automatic paid charge can occur under the current trial flow.
4. Confirm AI Voice Booking's currently supported languages, booking types and exact booking workflow.
5. Confirm where WhatsApp OTP is required, OTP expiry/resend rules and fallback behaviour.
6. Confirm all four plans' current monthly and annual prices and GST labels.
7. Confirm staff-seat limits and whether the owner is counted.
8. Confirm inventory, reports, WhatsApp API, custom domain and multi-branch plan eligibility.
9. Confirm the current white-label/Android app offers, prices, deliverables and licensing terms.
10. Confirm B2B Marketplace buyer/seller operations, payments, delivery, returns and support workflows.
11. Confirm Salon Job Portal employer and job-seeker workflows.
12. Confirm the latest Growth Partner qualifying conditions, claim timeline, tax wording and payout process.
13. Confirm whether Marketplace Partner enrollment remains Coming Soon and the exact eligible booking definition.
14. Confirm the approved cancellation, renewal and refund policies.
15. Confirm the operational support contact channels.
16. Confirm the current analytics platform and privacy-safe event implementation.

No unresolved verification item should be turned into a definite marketing claim.

---

# 13. Reference Links

Use these pages as the starting point when implementing and checking the existing website. Preserve working routes unless a change is explicitly approved.

- NEXORA Homepage: https://nexorasalon.online/
- Pricing: https://nexorasalon.online/pricing
- About: https://nexorasalon.online/about
- Why NEXORA: https://nexorasalon.online/why-nexora
- Customer App: https://nexorasalon.online/customer-app
- Growth Partner Network: https://nexora-beauty-network.templateapp67.chatgpt.site
- B2B Beauty Marketplace: https://beauty-shop-2.vercel.app
- Salon Job Portal: https://nexora-salon-job-portal.templateapp67.chatgpt.site

---

## Document Control

**Document:** NEXORA Website Enhancement — Complete PRD  
**File:** `NEXORA_Website_Enhancement_PRD.md`  
**Purpose:** Section-by-section implementation specification for website content, UX, FAQs, SEO and measurement.  
**Implementation status:** Not implemented by this document.  
**Approval requirement:** Product/business owner approval is required before production deployment and before publishing any item listed under Open Verification Items.