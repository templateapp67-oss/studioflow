import {
  ENTRY_PLANS,
  FREE_FOREVER_SUMMARY,
  FREE_FOREVER_LIMITATIONS_SUMMARY,
  FEATURE_PLAN_ENTITLEMENTS,
  MARKETPLACE_COMMISSION_MODEL,
  PRICING_PLANS,
  SUBSCRIPTION_COMMISSION_BPS,
  TRIAL_POLICY,
} from "./nexoraPricing";
import { NEXORA_PUBLIC_ORIGIN } from "./publicSeo";
import { nexoraFaqPageSchema, type NexoraFaqEntry } from "./nexoraStructuredData";
import { NEXORA_STAFF_SEAT_LIMITS } from "./nexoraComparisonMatrix";
import { NEXORA_ANDROID_APP_OFFERS, NEXORA_ANDROID_APP_OFFER_DISCLOSURE } from "./nexoraAppOffers";
import { CUSTOMER_APP_AVAILABILITY } from "./customerApp";
import { GROWTH_PARTNER_QUALIFICATION_RULES, GROWTH_PARTNER_SHARE_RATES } from "./nexoraGrowthPartnerFaqs";

export const NEXORA_WEBSITE_FAQ_ROUTE = "/faq";

export const NEXORA_WEBSITE_FAQ_SEO = {
  title: "NEXORA FAQs | Free Plan, Pricing, Booking & Beauty Business Modules",
  description:
    "Answers about NEXORA Free Forever, the 14-day Standard Trial, SalonOS pricing, AI Voice Booking, WhatsApp OTP, salon websites, customer apps and partner programmes.",
  canonicalPath: NEXORA_WEBSITE_FAQ_ROUTE,
  themeColor: "#312347",
} as const;

export interface NexoraWebsiteFaqItem extends NexoraFaqEntry {
  id: string;
}

export interface NexoraWebsiteFaqCategory {
  id: string;
  title: string;
  description: string;
  questions: NexoraWebsiteFaqItem[];
  relatedLinks?: Array<{ label: string; href: string }>;
}

const includedPlans = (featureId: string): string[] =>
  PRICING_PLANS
    .filter((plan) => FEATURE_PLAN_ENTITLEMENTS[featureId]?.[plan.id] === "included")
    .map((plan) => plan.name);

const planNames = (featureId: string): string =>
  includedPlans(featureId).join(", ") || "No paid plan is currently marked as including this feature";

const directCommissionPercent = SUBSCRIPTION_COMMISSION_BPS / 100;
const marketplaceCommissionPercent = MARKETPLACE_COMMISSION_MODEL.commissionBps / 100;
const marketplaceSalonPercent = 100 - marketplaceCommissionPercent;
const freePlan = ENTRY_PLANS[0];
const inventoryPlans = planNames("inventory");
const whatsappApiPlans = planNames("whatsapp-api");
const androidAppPrice = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const readyAndroidAppPrice = androidAppPrice.format(NEXORA_ANDROID_APP_OFFERS[0].pricePaise / 100);
const androidSourceCodePrice = androidAppPrice.format(NEXORA_ANDROID_APP_OFFERS[1].pricePaise / 100);
const growthShareSchedule = GROWTH_PARTNER_SHARE_RATES.map(([period, rate]) => period + ": " + rate).join(", ");

export const NEXORA_WEBSITE_FAQ_CATEGORIES: NexoraWebsiteFaqCategory[] = [
  {
    id: "free-forever-trial",
    title: "Free Forever and Trial",
    description: "Understand the permanent free option, the time-limited Standard Trial and the separate salon website offer.",
    relatedLinks: [
      { label: "Free Forever and trial plans", href: "/pricing#entry-free" },
      { label: "Compare paid plans", href: "/pricing#comparison" },
      { label: "Explore website templates", href: "/salon-onboarding#templates" },
    ],
    questions: [
      {
        id: "free-forever",
        question: "What is NEXORA Free Forever?",
        answer: "NEXORA Free Forever is an ongoing ₹" + (freePlan.fixedPricePaise / 100) + " plan. " + FREE_FOREVER_SUMMARY + " " + FREE_FOREVER_LIMITATIONS_SUMMARY + " It is separate from the one-time 14-day Standard Trial and the 16-template free salon website offer.",
      },
      {
        id: "free-features",
        question: "What features are included in Free Forever?",
        answer: FREE_FOREVER_SUMMARY + " " + FREE_FOREVER_LIMITATIONS_SUMMARY,
      },
      {
        id: "free-vs-trial",
        question: "What is the difference between Free Forever and the 14-Day Standard Trial?",
        answer: "Free Forever is the ongoing ₹0 entry option. The one-time Standard Trial gives eligible, approved workspaces Standard-plan access for " + TRIAL_POLICY.days + " days. Standard plan limits apply, including up to " + NEXORA_STAFF_SEAT_LIMITS.standard + " active seats with the salon owner counted. The free salon website is a separate offer again.",
      },
      {
        id: "trial-included",
        question: "What is included in the 14-Day Standard Trial?",
        answer: "The one-time trial provides " + TRIAL_POLICY.days + " days of Standard-plan access for an eligible workspace. The published Standard team limit is up to " + NEXORA_STAFF_SEAT_LIMITS.standard + " active seats including the owner; other feature inclusions follow the Standard column in the plan comparison. WhatsApp/provider setup and third-party usage charges may still apply.",
      },
      {
        id: "trial-card",
        question: "Do I need a credit card to start the trial?",
        answer: TRIAL_POLICY.requiresCard ? "The current trial configuration requires a payment method. Review the displayed terms before continuing." : "No. The current trial policy is configured without a credit or debit card requirement.",
      },
      {
        id: "trial-auto-charge",
        question: "Will NEXORA automatically charge me after the trial?",
        answer: TRIAL_POLICY.autoCharge ? "The current trial configuration allows an automatic paid charge where the displayed terms apply. Read the terms carefully before activating the trial." : "No automatic paid charge is configured for the current 14-day Standard Trial. You can continue with Free Forever or choose a paid plan through the normal plan-selection and payment flow.",
      },
      {
        id: "trial-ends",
        question: "What happens when my trial ends?",
        answer: "The Standard trial term ends after 14 days. When there is no active paid or trial term, the current entitlement resolver falls back to Free Forever. You can keep using the Free Forever entitlements or separately select a paid plan and complete its checkout. No paid subscription is created or charged automatically when the trial expires.",
      },
      {
        id: "trial-free-after",
        question: "Can I continue with Free Forever after the trial?",
        answer: "Yes. The current subscription policy resolves an owner with no active paid or trial term to Free Forever. After the Standard trial expires, Free entitlements apply unless you separately choose and pay for a paid subscription.",
      },
      {
        id: "website-not-free-plan",
        question: "Is the free salon website the same as the Free Forever software plan?",
        answer: "No. The free salon website offer concerns a salon website and its publishing conditions. Free Forever concerns the software entry plan. Previewing a template is not the same as publishing a website, and neither offer should be treated as proof that a custom domain or every SalonOS feature is included.",
      },
    ],
  },
  {
    id: "ai-voice-booking",
    title: "AI Voice Booking",
    description: "How voice assistance fits into the normal appointment workflow.",
    relatedLinks: [
      { label: "AI Voice Booking", href: "/salon-os#ai-voice-booking" },
      { label: "Open Customer App", href: "/customer-app" },
    ],
    questions: [
      {
        id: "voice-book",
        question: "Can customers book appointments using their voice?",
        answer: "Yes. NEXORA provides an AI Voice Assistant that can help customers through the connected appointment-booking workflow. Customers can also use the normal online booking experience.",
      },
      {
        id: "voice-how",
        question: "How does AI Voice Booking work?",
        answer: "The assistant guides the customer through the supported steps and collects the salon, service and appointment details required by the connected workflow. It can check booking options where that connected workflow supports availability checks. Required verification must be completed before a booking can be confirmed.",
      },
      {
        id: "voice-slots",
        question: "Can the AI assistant check available appointment slots?",
        answer: "It can check available options where the connected booking workflow provides that information. The assistant must not invent a slot, price, service duration or opening hour. Use the normal booking screen when you need to review the options directly.",
      },
      {
        id: "voice-confirm",
        question: "When is a booking officially confirmed?",
        answer: "A booking is confirmed only after the connected booking system successfully creates the appointment and returns its result. A voice conversation, a submitted request or a pending payment is not by itself proof that an appointment has been confirmed.",
      },
      {
        id: "voice-fails",
        question: "What happens if a booking request fails?",
        answer: "The assistant should state clearly that the booking was not confirmed and should not invent an alternative slot. The customer can try the normal online booking route or contact the salon using its published contact details.",
      },
      {
        id: "voice-normal",
        question: "Can customers book without using the AI assistant?",
        answer: "Yes. Customers can use the normal online booking route through a published salon website or the NEXORA Customer Web App. Voice booking is an additional supported route, not a requirement.",
      },
    ],
  },
  {
    id: "whatsapp-otp-security",
    title: "WhatsApp OTP and Security",
    description: "Where to enter the code and how to protect it.",
    relatedLinks: [
      { label: "AI Voice Booking and verification", href: "/salon-os#ai-voice-booking" },
      { label: "Privacy notice", href: "/privacy" },
    ],
    questions: [
      {
        id: "otp-meaning",
        question: "What is WhatsApp OTP verification?",
        answer: "WhatsApp OTP verification is a customer-verification step used in the booking journey where that workflow is enabled. The customer receives a one-time code through the configured official WhatsApp verification flow.",
      },
      {
        id: "otp-where",
        question: "Where should customers enter their OTP?",
        answer: "Enter the OTP only in the official NEXORA verification interface shown during the customer journey. Do not enter it into a public chat, a message to a salon employee or an unrelated form.",
      },
      {
        id: "otp-voice",
        question: "Should customers tell their OTP to the AI assistant?",
        answer: "No. Never speak or send your OTP to the AI Voice Assistant, a salon employee or another person. Keep the code private and enter it only on the official verification screen.",
      },
      {
        id: "otp-not-received",
        question: "What happens if an OTP is not received?",
        answer: "Use only the resend or fallback instructions actually displayed by the official verification screen. Delivery timing, expiry, retry limits and fallback availability depend on the configured workflow and are not stated here. If the screen provides no working option, contact NEXORA support.",
      },
      {
        id: "otp-required",
        question: "Can a booking be confirmed without successful required verification?",
        answer: "No. When the booking flow requires OTP verification, the customer must complete that step before the booking can be treated as confirmed. An incomplete verification step must not be represented as a successful booking.",
      },
    ],
  },
  {
    id: "salon-website-templates",
    title: "Salon Website and Templates",
    description: "Template preview, customisation, publishing and domain conditions.",
    relatedLinks: [
      { label: "Browse all website templates", href: "/salon-onboarding#templates" },
      { label: "Compare website plan features", href: "/pricing#comparison" },
    ],
    questions: [
      {
        id: "templates-preview",
        question: "Are all 16 templates available to preview?",
        answer: "Yes. The dedicated Salon Website Templates page presents all 16 NEXORA website templates across 15 categories for free preview. Visitors can open the live demos before creating an account; previewing a design does not publish a salon website.",
      },
      {
        id: "templates-categories",
        question: "How are 16 templates organised across 15 categories?",
        answer: "The 15 categories are Haircut Studio, Barber Shop, Beauty Parlour, Nail Studio, Unisex Salon, Men’s Hair Studio, Hair Spa & Hair Care, Skin & Aesthetic Clinic, Makeup Studio, Bridal Makeup, Hair Colour Studio, Massage & Wellness, Tattoo & Body Art, Lash & Brow, and Ayurvedic Wellness. Beauty Parlour has two template variants, making 16 templates in total.",
      },
      {
        id: "templates-coding",
        question: "Do I need coding skills to create my salon website?",
        answer: "No coding is required for the supported template customisation flow. Choose a template and use the owner workspace's available fields to add your salon information. Review the result before publishing.",
      },
      {
        id: "templates-branding",
        question: "Can I customise my salon branding?",
        answer: "The website editor supports salon-specific content such as the business name, branding, services, prices, images and contact information where the relevant fields are available. The exact controls depend on the selected template and editor version.",
      },
      {
        id: "custom-domain",
        question: "Which plan supports a custom domain?",
        answer: "Custom Domain Connection is included from Grow onward in the published comparison. Domain registration, renewal, DNS configuration and external setup/provider charges are separate; confirm the full cost before connecting a domain. A free template preview does not mean a domain itself is included.",
      },
      {
        id: "template-publish",
        question: "Is template preview the same as website publishing?",
        answer: "No. Preview lets you inspect a live demo; customisation adds your salon name, branding, services, prices, images and contact details in the supported editor; publishing makes your configured website available to visitors under the offer's eligibility and publishing conditions. Template previews are not downloadable source-code packs and do not transfer source-code ownership. Custom-domain connection is listed from Grow onward; domain registration, renewal, DNS and external setup charges are separate.",
      },
    ],
  },
  {
    id: "salonos-pricing",
    title: "SalonOS and Pricing",
    description: "Compare plans, billing labels and plan-dependent features.",
    relatedLinks: [
      { label: "Compare SalonOS plans", href: "/pricing#comparison" },
      { label: "Explore SalonOS features", href: "/salon-os#features" },
    ],
    questions: [
      {
        id: "plan-features",
        question: "What is included in Lite, Grow, Standard and Premium?",
        answer: "The four paid tiers are Lite, Grow, Standard and Premium. Their approved feature-by-plan entitlements are shown in the Pricing comparison table, including AI Offer Creator and AI Poster Creator (limited in Grow; included in Standard and Premium) and AI Business Assistant (included in Standard; advanced in Premium). AI Voice Booking has no approved plan-by-plan entitlement row; confirm its availability for your workspace. Do not infer access merely because a feature exists somewhere in the product.",
      },
      {
        id: "gst",
        question: "Are prices inclusive of GST?",
        answer: "The published NEXORA monthly and yearly subscription prices are displayed as GST-inclusive amounts. Check the selected billing interval and the total shown at checkout before authorising payment.",
      },
      {
        id: "monthly-yearly",
        question: "What is the difference between monthly and yearly billing?",
        answer: "Monthly billing is charged at the displayed monthly price. Yearly billing is a single annual payment. The monthly equivalent shown for an annual plan is the annual total divided by 12; it is not a monthly instalment.",
      },
      {
        id: "staff-seats",
        question: "How many staff seats are included in each plan?",
        answer: "The approved team limits include the salon owner as one seat: Free Forever " + NEXORA_STAFF_SEAT_LIMITS.free + ", Lite " + NEXORA_STAFF_SEAT_LIMITS.lite + ", Grow " + NEXORA_STAFF_SEAT_LIMITS.grow + ", Standard " + NEXORA_STAFF_SEAT_LIMITS.standard + " and Premium " + NEXORA_STAFF_SEAT_LIMITS.premium + ". Additional-seat add-on pricing is not configured.",
      },
      {
        id: "inventory-plans",
        question: "Which plans support inventory management?",
        answer: "The current approved entitlement matrix marks Inventory Tracking as included in: " + inventoryPlans + ". Review the Pricing comparison for the exact inventory tools available in each tier.",
      },
      {
        id: "whatsapp-api-plans",
        question: "Which plans support WhatsApp Business API?",
        answer: "The current approved entitlement matrix marks WhatsApp Business API as included in: " + whatsappApiPlans + ". This is plan eligibility, not a promise that provider setup, message charges or every automation workflow is free.",
      },
      {
        id: "whatsapp-charges",
        question: "Are WhatsApp provider and message charges included?",
        answer: "No blanket promise is made that provider onboarding, message templates, Meta charges or message usage are free. WhatsApp Business API access is subject to provider configuration and any applicable provider or message charges. Confirm the complete cost for your use case before setup.",
      },
      {
        id: "direct-commission",
        question: "Does NEXORA charge commission on direct bookings?",
        answer: "No. Direct bookings under paid SalonOS subscription plans carry " + directCommissionPercent + "% NEXORA booking commission, subject to the current subscription terms. The planned " + marketplaceCommissionPercent + "% NEXORA / " + marketplaceSalonPercent + "% salon split applies only to eligible Marketplace Partner bookings if that programme opens; it does not apply to every booking or B2B product orders.",
      },
      {
        id: "multiple-branches",
        question: "Can I manage multiple branches?",
        answer: "The approved feature matrix includes Multi-Branch Management with Premium. Standard add-on availability and exact branch limits are not configured, so do not assume Standard access or a purchasable branch add-on until NEXORA confirms the terms in writing.",
      },
      {
        id: "cancel-renew-refund",
        question: "How do cancellation, renewal and refund terms work?",
        answer: "Final paid-subscription cancellation, renewal and refund terms are not published in the current public policy set. Ask NEXORA for the applicable written terms before paying. Do not assume a refund, renewal date or cancellation method that is not shown in your account or agreement.",
      },
    ],
  },
  {
    id: "customer-web-app-white-label",
    title: "Customer App and White-Label Apps",
    description: "The customer booking experience is different from a salon website, owner dashboard and branded Android app.",
    relatedLinks: [
      { label: "Open Customer Web App", href: "/customer-app" },
      { label: "Android salon app offer", href: "/about#android-salon-booking-app" },
    ],
    questions: [
      {
        id: "customer-web-app",
        question: "What is the NEXORA Customer Web App?",
        answer: "The NEXORA Customer Web App is a shared customer-facing web experience for discovering published salons, viewing salon services and using each salon's available appointment-booking flow. It is separate from a salon's public branded website and the salon owner's management dashboard. " + CUSTOMER_APP_AVAILABILITY + ". The app is not described as a Play Store download or APK offer.",
      },
      {
        id: "customer-discover-book",
        question: "Can customers discover salons and book appointments?",
        answer: "Yes. Customers can discover salons that are published and available in the Customer Web App, view their services and submit an appointment through the booking options enabled by the salon. Availability depends on the salon's setup and booking configuration.",
      },
      {
        id: "android-included",
        question: "Is a branded Android app included in SalonOS?",
        answer: "A salon-branded Android app is a separate offer and is not included in a SalonOS subscription by default. The current About page lists the ready-made Android app enquiry price as " + readyAndroidAppPrice + "; confirm the deliverables, branding, licensing, app-store deployment, maintenance and support in the written offer.",
      },
      {
        id: "web-vs-white-label",
        question: "What is the difference between the Customer Web App and a white-label Android app?",
        answer: "The Customer Web App is NEXORA's shared web/PWA experience for customers. A white-label Android app is a separately scoped branded product for a salon. The Android Studio source-code enquiry offer is listed separately at " + androidSourceCodePrice + " and is a developer project, not the shared Customer Web App. App ownership, source-code licence, store publishing, maintenance and support depend on the written offer.",
      },
      {
        id: "custom-app-branding",
        question: "Can I customise my app branding?",
        answer: "Branding and customisation are part of the separate app offer. Discuss the app name, logo, colours, screens, service categories and any additional workflows. " + NEXORA_ANDROID_APP_OFFER_DISCLOSURE,
      },
    ],
  },
  {
    id: "business-ecosystem",
    title: "Business Ecosystem",
    description: "Explore the B2B Beauty Marketplace, Salon Job Portal and Growth Partner Network as separate modules.",
    relatedLinks: [
      { label: "B2B Beauty Marketplace", href: "/b2b-beauty-marketplace" },
      { label: "Salon Job Portal", href: "/salon-job-portal" },
      { label: "Growth Partner Network", href: "/growth-partner-network" },
      { label: "Growth Partner reward journey", href: "/growth-partner-rewards#partner-earnings" },
    ],
    questions: [
      {
        id: "b2b-marketplace",
        question: "What is the NEXORA B2B Beauty Marketplace?",
        answer: "The NEXORA B2B Beauty Marketplace is a separate business-to-business module for discovering beauty products and business supplies. It is not the same programme as Marketplace Partner appointment bookings or their commission terms.",
      },
      {
        id: "b2b-how",
        question: "How can a salon use the B2B Marketplace?",
        answer: "Open the B2B Marketplace and follow the product discovery, enquiry or ordering actions actually displayed for the selected listing. Payment, delivery, returns and dispute conditions can differ by listing and are not promised here unless the marketplace publishes them.",
      },
      {
        id: "job-portal",
        question: "What is the NEXORA Salon Job Portal?",
        answer: "The NEXORA Salon Job Portal is a separate module connecting salon employers with beauty and wellness professionals exploring work opportunities. It is not a recruitment guarantee.",
      },
      {
        id: "job-find-talent",
        question: "Can salon owners find beauty professionals through the Job Portal?",
        answer: "Salon owners can use the employer options presented by the portal to explore its supported job-listing and candidate-contact workflow. Professionals should use the candidate options shown there to review opportunities and apply. A listing or application does not guarantee a hire or job placement.",
      },
      {
        id: "growth-partner-network",
        question: "What is the Growth Partner Network?",
        answer: "The NEXORA Growth Partner Network is a referral and eligible reward programme for people who want to introduce salon businesses. Partner identity, region, account/KYC requirements and current enrolment availability are controlled by the external partner portal and current written offer; this FAQ does not confirm that sign-up is open. Rewards depend on attribution, verified salon status, genuine settled collections and the current programme conditions. It is separate from the B2B Beauty Marketplace and from the Marketplace Partner appointment-booking programme.",
      },
      {
        id: "growth-partner-register",
        question: "Does a partner earn money just for registering a salon?",
        answer: "No. Registering a salon alone does not create an earning entitlement. Eligible rewards relate to genuine, verified and settled collections that are correctly attributed to a referred salon, after applicable refunds and reversals.",
      },
      {
        id: "growth-partner-qualify",
        question: "What are the qualifying conditions for partner rewards?",
        answer: "The published programme material describes a qualifying salon as verified, KYC-approved and QR-active, with at least ₹" + GROWTH_PARTNER_QUALIFICATION_RULES.minDailySettledQrRupees.toLocaleString("en-IN") + " in genuine settled QR collections after refunds and at least ₹" + GROWTH_PARTNER_QUALIFICATION_RULES.minDailyClearedNexoraCommissionRupees + " in cleared NEXORA commission on each of " + GROWTH_PARTNER_QUALIFICATION_RULES.consecutiveQualifyingDays + " consecutive qualifying days. Programme material describes a claim-review window on days " + GROWTH_PARTNER_QUALIFICATION_RULES.claimReviewWindowStartDay + "–" + GROWTH_PARTNER_QUALIFICATION_RULES.claimReviewWindowEndDay + "; that is not a guaranteed payout date. " + GROWTH_PARTNER_QUALIFICATION_RULES.activationBonusPercent + "% activation bonus and Growth Share (" + growthShareSchedule + ") are based on eligible NEXORA commission, not salon sales. The programme material describes a " + GROWTH_PARTNER_QUALIFICATION_RULES.describedPayoutCycleDays + "-day payout cycle; cash Growth Share is not enabled through this website. Tax/TDS and final claims require current written terms and approval.",
      },
      {
        id: "marketplace-partner-open",
        question: "Is the Marketplace Partner commission programme open?",
        answer: MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured
          ? "Marketplace Partner enrollment is currently shown as available only through its published eligibility and signup flow. Read the current terms before joining."
          : "No. Marketplace Partner enrollment is currently marked Coming Soon. The planned model is " + marketplaceCommissionPercent + "% NEXORA commission and " + marketplaceSalonPercent + "% salon share on eligible Marketplace Partner bookings, before applicable fees, taxes and adjustments. This does not apply to every salon booking, and it does not mean the separate B2B Beauty Marketplace is closed.",
      },
    ],
  },
  {
    id: "payments-privacy-support",
    title: "Payments, Privacy and Support",
    description: "Payment status, personal information and ways to contact NEXORA.",
    relatedLinks: [
      { label: "Pricing and payment options", href: "/pricing" },
      { label: "Privacy notice", href: "/privacy" },
    ],
    questions: [
      {
        id: "razorpay-deposits",
        question: "How do Razorpay advance deposits work?",
        answer: "An advance deposit may be requested when the salon's booking and payment configuration requires it. Review the amount and payment instructions shown in the official booking checkout. A salon booking deposit is separate from payment for a NEXORA SalonOS subscription.",
      },
      {
        id: "payment-pending",
        question: "What happens if a payment is pending or fails?",
        answer: "A pending or failed payment is not a successful payment. Check the status returned by the booking or payment flow and follow the instructions shown there. Do not treat a pending request as a paid appointment or assume a booking is confirmed before the booking system returns a successful result.",
      },
      {
        id: "customer-information",
        question: "How does NEXORA handle customer information?",
        answer: "The published Privacy Notice explains the details collected for demo requests and Partner Rewards entries, plus the stated purposes and retention for those records. It does not describe every customer booking and workspace data flow in detail. Read the notice and contact NEXORA support if you need specific information about booking records, access, retention or deletion.",
      },
      {
        id: "contact-support",
        question: "How can I contact NEXORA support?",
        answer: "Use the NEXORA Help Centre or the official WhatsApp support link published in the website footer. Do not send passwords, OTPs, payment credentials or other sensitive information through public chat.",
      },
      {
        id: "cancellation-refund-policy",
        question: "Where can I find cancellation, renewal and refund terms?",
        answer: "The current website marks paid-subscription cancellation, renewal and refund terms as not yet published. Ask NEXORA for the applicable written policy before purchasing. Do not rely on an assumed refund or cancellation promise.",
      },
    ],
  },
];

export const NEXORA_WEBSITE_FAQ_ENTRIES: NexoraWebsiteFaqItem[] =
  NEXORA_WEBSITE_FAQ_CATEGORIES.flatMap((category) => category.questions);

export const NEXORA_WEBSITE_FAQ_COUNT = NEXORA_WEBSITE_FAQ_ENTRIES.length;

export const NEXORA_WEBSITE_FAQ_SCHEMA = nexoraFaqPageSchema(
  NEXORA_PUBLIC_ORIGIN,
  NEXORA_WEBSITE_FAQ_ROUTE,
  NEXORA_WEBSITE_FAQ_ENTRIES,
);
