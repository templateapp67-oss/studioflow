import { ArrowDown, ArrowRight, CalendarDays, Globe, Layers3, MessageCircle, Package, Smartphone, Users, Building2, BrainCircuit, Bot, Code2, ShieldCheck, Target, Lightbulb, TrendingUp } from 'lucide-react';
import { buildWhatsAppClickToChatUrl, NEXORA_OFFICIAL_WHATSAPP_NUMBER } from '../../lib/whatsappContact';
import { NEXORA_ABOUT_FAQS } from '../../lib/nexoraAboutFaqs';
import { NEXORA_BRAND_RELATIONSHIP, ROGENTARA_COMPANY_INTRO, ROGENTARA_COMPANY_NAME, ROGENTARA_FOUNDER_MESSAGE, ROGENTARA_FOUNDER_NAME, ROGENTARA_FOUNDER_TITLE, ROGENTARA_GLOBAL_POSITIONING, ROGENTARA_PRODUCTS, ROGENTARA_SHORT_DESCRIPTION } from '../../lib/companyIdentity';
import { RogentaraSocialLinks } from './sections/RogentaraSocialLinks';
import { CUSTOMER_APP_PUBLIC_PATH } from '../../lib/customerApp';
import { CUSTOMER_APP_AVAILABILITY } from '../../lib/customerApp';
import { trackNexoraMarketingEvent } from '../../lib/nexoraFunnelTracking';

const pageWidth = 'mx-auto max-w-7xl px-5 sm:px-8';
const primaryButton = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#312347] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#53336d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6d4590]';
const subtleButton = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#d9cce1] bg-white px-5 py-3 text-sm font-bold text-[#312347] transition hover:bg-[#f6eff9] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6d4590]';
const appSalesEmail = 'bestsinger11@gmail.com';

const sections = [
  ['rogentara', 'About Rogentara'], ['who-we-serve', 'Who We Serve'], ['nexora-ecosystem', 'NEXORA Ecosystem'], ['product-portfolio', 'Our Products'], ['capabilities', 'Our Capabilities'],
  ['approach', 'Our Approach'], ['mission-vision', 'Mission & Vision'], ['founder-message', 'Founder’s Message'],
  ['salonos', 'NEXORA SalonOS'], ['android-salon-booking-app', 'Android App'], ['about-faq', 'FAQs'],
] as const;

const rogentaraCapabilities = [
  { icon: Building2, title: 'Enterprise software', text: 'Scalable platforms that unify operations, customers and data.' },
  { icon: BrainCircuit, title: 'Artificial intelligence', text: 'Applied AI that turns information into insight and supports better decisions.' },
  { icon: Bot, title: 'AI agents and automation', text: 'Intelligent workflows that reduce repetitive manual effort and operating costs.' },
  { icon: Code2, title: 'Product engineering', text: 'End-to-end design, development, integration and long-term support.' },
] as const;
const rogentaraApproach = [
  { icon: ShieldCheck, title: 'Technology', text: 'Modern, secure and cloud-ready architecture, with reliability and performance in mind.' },
  { icon: Target, title: 'Enterprise', text: 'Solutions shaped around real operational needs and measurable outcomes.' },
  { icon: Lightbulb, title: 'Innovation', text: 'Continuous research and thoughtful iteration as tools and customer needs evolve.' },
  { icon: TrendingUp, title: 'Growth', text: 'Long-term partnerships focused on sustainable client success.' },
] as const;

const capabilities = [
  { icon: Globe, title: 'Salon website builder', text: 'Create a branded salon website with your business details, services, staff profiles and contact information. Browse design previews and publishing conditions on the dedicated Salon Website Templates page.' },
  { icon: CalendarDays, title: 'Appointments and payments', text: 'Present available services and appointments on your published website. Booking and payments depend on your setup and enabled payment options.' },
  { icon: Users, title: 'Customer CRM and staff', text: 'Keep client records and appointment history together, organise staff schedules, and review staff commission tools.' },
  { icon: Package, title: 'POS billing and inventory', text: 'Review tools for bills, payment records, products, and stock as part of day-to-day salon operations.' },
  { icon: MessageCircle, title: 'Reminders and retention', text: 'Explore appointment reminders, customer recall, birthday offers, campaigns, and loyalty tools. Messaging requires the appropriate setup and customer consent.' },
  { icon: Layers3, title: 'Multi-branch operations and insights', text: 'Compare plans for branch management, team access, activity reports, and business analytics.' },
];

const audiences = ['Hair and unisex salons', 'Beauty parlours and studios', 'Barber shops', 'Spas and wellness centres', 'Makeup and bridal studios', 'Independent beauty professionals', 'Multi-location salon chains'];

const appOffers = [
  {
    title: 'Ready-made Android app',
    price: '₹25,000',
    description: 'For salon owners who want a branded app with service categories, service information, and an appointment booking interface.',
    action: 'Enquire about the Android app',
    message: 'Hi Rogentara Technologies, I would like a demo and purchase details for the ₹25,000 Android Salon Booking App.',
  },
  {
    title: 'Android Studio source code',
    price: '₹20,000',
    description: 'For developers, freelancers, and agencies who want an Android Studio project to adapt for a client or their own beauty business.',
    action: 'Enquire about source code',
    message: 'Hi Rogentara Technologies, I would like the scope and licensing details for the ₹20,000 Android Studio salon app source code.',
  },
];

function appWhatsApp(prefilledMessage: string) {
  return buildWhatsAppClickToChatUrl({ phoneNumber: NEXORA_OFFICIAL_WHATSAPP_NUMBER, prefilledMessage });
}

export function NexoraAboutContent() {
  return (
    <>
      <nav aria-label="About page sections" className="border-y border-[#eadfed] bg-[#fbf7fc]">
        <ul className={pageWidth + ' flex flex-wrap gap-x-6 gap-y-1 py-3'}>
          {sections.map(([id, label]) => (
            <li key={id}><a href={'#' + id} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-[#473053] hover:underline focus-visible:underline">{label}<ArrowDown size={14} aria-hidden="true" /></a></li>
          ))}
        </ul>
      </nav>

      <section id="rogentara" aria-labelledby="rogentara-about-title" className="scroll-mt-20 bg-white py-14 sm:py-20">
        <div className={pageWidth}><div className="max-w-4xl">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-[#775481]">Parent company · {ROGENTARA_COMPANY_NAME}</p>
          <h2 id="rogentara-about-title" className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">About Rogentara Technologies</h2>
          <p className="mt-5 text-lg leading-8 text-[#493d50]">{ROGENTARA_COMPANY_INTRO}</p>
          <p className="mt-4 leading-7 text-[#665d6c]">{ROGENTARA_GLOBAL_POSITIONING}</p>
          <p className="mt-5 rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-5 font-semibold leading-7 text-[#473053]">{ROGENTARA_SHORT_DESCRIPTION}</p>
          <p className="mt-5 text-sm font-bold text-[#473053]">Connect with Rogentara</p><RogentaraSocialLinks className="mt-2" />
          <div className="mt-5 rounded-xl border border-[#e9dfea] px-5 py-4"><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#775481]">Product brand</p><p className="mt-1 font-extrabold text-[#312347]">{NEXORA_BRAND_RELATIONSHIP}</p></div>
        </div></div>
      </section>
      <section id="who-we-serve" aria-labelledby="rogentara-audience-title" className="scroll-mt-20 border-y border-[#eadfed] bg-[#fbf7fc] py-14 sm:py-16">
        <div className={pageWidth}><h2 id="rogentara-audience-title" className="text-3xl font-extrabold tracking-tight">Who We Serve</h2><p className="mt-4 max-w-4xl leading-7 text-[#665d6c]">We support organisations of every size, from fast-growing businesses to established enterprises, in markets ranging from retail and services to hospitality and beauty. Our portfolio includes NEXORA SalonOS, a purpose-built platform for the salon and wellness industry, with further products in development.</p></div>
      </section>
            <section id="nexora-ecosystem" aria-labelledby="nexora-modules-title" className="scroll-mt-20 border-y border-[#eadfed] bg-[#fbf7fc] py-14 sm:py-20">
        <div className={pageWidth}>
          <div className="max-w-3xl">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-[#775481]">NEXORA · SALON & BEAUTY ECOSYSTEM</p>
            <h2 id="nexora-modules-title" className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">One ecosystem. Different experiences for different people.</h2>
            <p className="mt-4 leading-7 text-[#665d6c]">SalonOS is the core salon-management product. The other links below open separate customer, website, marketplace, talent and partner experiences; they are not all subscription features or a single owner dashboard.</p>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <article className="rounded-2xl border border-[#e9dfea] bg-white p-5">
              <h3 className="text-lg font-extrabold text-[#312347]">NEXORA SalonOS</h3>
              <p className="mt-2 text-sm leading-6 text-[#665d6c]">The salon owner's management workspace for plan-dependent operations such as appointments, customers, staff, billing and reporting.</p>
              <a className="mt-4 inline-flex min-h-10 items-center font-bold text-[#65466a] underline underline-offset-2" href="/salon-os">Explore SalonOS <ArrowRight size={15} aria-hidden="true" /></a>
            </article>
            <article className="rounded-2xl border border-[#e9dfea] bg-white p-5">
              <h3 className="text-lg font-extrabold text-[#312347]">Salon Website & 16 Templates</h3>
              <p className="mt-2 text-sm leading-6 text-[#665d6c]">A public branded website for a salon. Preview the catalogue, then review the separate customisation and publishing conditions.</p>
              <a className="mt-4 inline-flex min-h-10 items-center font-bold text-[#65466a] underline underline-offset-2" href="/salon-onboarding#templates">Explore website templates <ArrowRight size={15} aria-hidden="true" /></a>
            </article>
            <article className="rounded-2xl border border-[#e9dfea] bg-white p-5">
              <h3 className="text-lg font-extrabold text-[#312347]">NEXORA Customer Web App</h3>
              <p className="mt-2 text-sm leading-6 text-[#665d6c]">A shared customer-facing experience to discover published salons, view services and use the booking options provided by each salon. It is not the owner dashboard.</p>
              <a className="mt-4 inline-flex min-h-10 items-center font-bold text-[#65466a] underline underline-offset-2" href={CUSTOMER_APP_PUBLIC_PATH} onClick={() => trackNexoraMarketingEvent('customer_app_open', { placement: 'about_ecosystem' })}>Open Customer Web App <ArrowRight size={15} aria-hidden="true" /></a>
            </article>
            <article className="rounded-2xl border border-[#e9dfea] bg-white p-5">
              <h3 className="text-lg font-extrabold text-[#312347]">B2B Beauty Marketplace</h3>
              <p className="mt-2 text-sm leading-6 text-[#665d6c]">A separate product and salon-supplies marketplace for buyer discovery and listing-specific enquiry or ordering options.</p>
              <a className="mt-4 inline-flex min-h-10 items-center font-bold text-[#65466a] underline underline-offset-2" href="/b2b-beauty-marketplace">Explore B2B Marketplace <ArrowRight size={15} aria-hidden="true" /></a>
            </article>
            <article className="rounded-2xl border border-[#e9dfea] bg-white p-5">
              <h3 className="text-lg font-extrabold text-[#312347]">Salon Job Portal</h3>
              <p className="mt-2 text-sm leading-6 text-[#665d6c]">A separate employer and candidate experience for salon hiring and beauty-professional opportunities. A listing or application does not guarantee placement.</p>
              <a className="mt-4 inline-flex min-h-10 items-center font-bold text-[#65466a] underline underline-offset-2" href="/salon-job-portal">Explore Job Portal <ArrowRight size={15} aria-hidden="true" /></a>
            </article>
            <article className="rounded-2xl border border-[#e9dfea] bg-white p-5">
              <h3 className="text-lg font-extrabold text-[#312347]">Growth Partner Network</h3>
              <p className="mt-2 text-sm leading-6 text-[#665d6c]">A separate referral and eligible-reward programme. Registration alone does not create an earning entitlement; verified settled activity and written terms apply.</p>
              <a className="mt-4 inline-flex min-h-10 items-center font-bold text-[#65466a] underline underline-offset-2" href="/growth-partner-network">Explore Growth Partner Network <ArrowRight size={15} aria-hidden="true" /></a>
            </article>
          </div>
        </div>
      </section>

      <section id="product-portfolio" aria-labelledby="rogentara-products-title" className="scroll-mt-20 bg-white py-14 sm:py-20">
        <div className={pageWidth}>
          <div className="max-w-3xl">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-[#775481]">Products from Rogentara</p>
            <h2 id="rogentara-products-title" className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Our Product Portfolio</h2>
            <p className="mt-4 leading-7 text-[#665d6c]">These are additional Rogentara project links and product previews. They are separate from the NEXORA ecosystem modules listed above; availability, licensing, deployment, maintenance and support depend on the scope published for each project.</p>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ROGENTARA_PRODUCTS.map((product) => (
              <article key={product.name} className="flex h-full flex-col rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-5 sm:p-6">
                <span className="inline-flex w-fit rounded-full bg-[#f3e7c9] px-3 py-1 text-xs font-extrabold uppercase tracking-[0.12em] text-[#654a20]">Project preview</span>
                <h3 className="mt-4 text-lg font-extrabold text-[#312347]">{product.name}</h3>
                <p className="mt-2 flex-1 text-sm leading-6 text-[#665d6c]">{product.category}</p>
                <a href={product.href} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-[#65466a] underline-offset-4 hover:underline">
                  Open product preview <ArrowRight size={15} aria-hidden="true" />
                </a>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section id="capabilities" aria-labelledby="rogentara-capabilities-title" className="scroll-mt-20 py-14 sm:py-20">
        <div className={pageWidth}><div className="max-w-3xl"><p className="text-sm font-bold text-[#775481]">What we build</p><h2 id="rogentara-capabilities-title" className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Our Capabilities</h2></div><div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{rogentaraCapabilities.map(({ icon: Icon, title, text }) => <article key={title} className="rounded-2xl border border-[#eee5ef] bg-white p-5 sm:p-6"><Icon className="mb-4 text-[#714787]" size={25} aria-hidden="true" /><h3 className="text-lg font-extrabold">{title}</h3><p className="mt-2 leading-6 text-[#665d6c]">{text}</p></article>)}</div></div>
      </section>
      <section id="approach" aria-labelledby="rogentara-approach-title" className="scroll-mt-20 border-y border-[#eadfed] bg-[#fbf7fc] py-14 sm:py-20">
        <div className={pageWidth}><h2 id="rogentara-approach-title" className="text-3xl font-extrabold tracking-tight sm:text-4xl">Our Approach</h2><div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{rogentaraApproach.map(({ icon: Icon, title, text }) => <article key={title} className="rounded-2xl border border-[#e9dfea] bg-white p-5 sm:p-6"><Icon className="mb-4 text-[#714787]" size={24} aria-hidden="true" /><h3 className="text-lg font-extrabold">{title}</h3><p className="mt-2 leading-6 text-[#665d6c]">{text}</p></article>)}</div></div>
      </section>
      <section id="mission-vision" aria-labelledby="rogentara-mission-title" className="scroll-mt-20 py-14 sm:py-16">
        <div className={pageWidth}><div className="grid gap-5 md:grid-cols-2"><article className="rounded-2xl bg-[#241a32] p-7 text-white sm:p-8"><p className="text-sm font-bold uppercase tracking-[0.16em] text-[#f4d99d]">Our Mission</p><h2 id="rogentara-mission-title" className="mt-3 text-2xl font-extrabold">Make intelligent technology accessible and dependable.</h2><p className="mt-3 leading-7 text-[#e7dbed]">To empower businesses everywhere with intelligent technology that is accessible, dependable and built for growth.</p></article><article className="rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-7 sm:p-8"><p className="text-sm font-bold uppercase tracking-[0.16em] text-[#775481]">Our Vision</p><h2 className="mt-3 text-2xl font-extrabold text-[#312347]">A trusted global technology partner.</h2><p className="mt-3 leading-7 text-[#665d6c]">To become a trusted global technology partner, known for engineering excellence and products that shape the future of business.</p></article></div></div>
      </section>
      <section id="founder-message" aria-labelledby="rogentara-founder-title" className="scroll-mt-20 bg-[#241a32] py-14 text-white sm:py-16">
        <div className={pageWidth}><p className="text-sm font-bold uppercase tracking-[0.16em] text-[#f4d99d]">Founder’s Message</p><h2 id="rogentara-founder-title" className="mt-2 text-3xl font-extrabold">A commitment to useful, dependable technology.</h2><blockquote className="mt-5 max-w-4xl text-xl leading-9 text-[#f5eef7]">“{ROGENTARA_FOUNDER_MESSAGE}”</blockquote><p className="mt-6 font-extrabold">{ROGENTARA_FOUNDER_NAME}</p><p className="text-sm text-[#e7dbed]">{ROGENTARA_FOUNDER_TITLE}</p></div>
      </section>
      <section id="salonos" aria-labelledby="about-salonos-title" className="scroll-mt-20 py-14 sm:py-20">
        <div className={pageWidth}>
          <div className="grid items-center gap-7 lg:grid-cols-2">
            <div>
              <p className="text-sm font-bold text-[#775481]">NEXORA SalonOS · Product brand</p>
              <h2 id="about-salonos-title" className="mt-2 max-w-3xl text-3xl font-extrabold tracking-tight sm:text-4xl">NEXORA SalonOS: our product for salon and wellness businesses</h2>
              <p className="mt-4 max-w-3xl text-base leading-7 text-[#665d6c]">NEXORA SalonOS is a purpose-built platform for the salon and wellness industry. It brings customer-facing websites and booking journeys together with tools for customer records, billing, staff, inventory and follow-up.</p>
            </div>
            <figure className="overflow-hidden rounded-2xl border border-[#e9dfea] bg-[#241a32]">
              <img src="/nexora-about/salon-operations.webp" width={605} height={345} className="h-auto w-full" loading="lazy" decoding="async" alt="Illustrated salon workspace with a booking website, customer records, marketing, loyalty and business analytics" />
              <figcaption className="px-4 py-3 text-sm text-[#e7dbed]">Illustration of SalonOS workflows. Dashboard figures are examples.</figcaption>
            </figure>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {capabilities.map(({ icon: Icon, title, text }) => (
              <article key={title} className="rounded-2xl border border-[#eee5ef] bg-white p-5 sm:p-6">
                <Icon className="mb-4 text-[#714787]" size={24} aria-hidden="true" />
                <h3 className="text-lg font-extrabold">{title}</h3>
                <p className="mt-2 leading-6 text-[#665d6c]">{text}</p>
              </article>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <a className={primaryButton} href="/salon-os">Explore SalonOS <ArrowRight size={16} aria-hidden="true" /></a>
            <a className={subtleButton} href="/pricing">Compare plans and pricing</a>
          </div>
          <h3 className="mt-10 text-lg font-extrabold">Built for salon and beauty businesses</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {audiences.map((item) => <li key={item} className="rounded-full bg-[#f6eef7] px-3.5 py-2 text-sm font-medium text-[#473053]">{item}</li>)}
          </ul>
        </div>
      </section>

      <section id="android-salon-booking-app" aria-labelledby="about-app-title" className="scroll-mt-20 bg-[#241a32] py-14 text-white sm:py-20">
        <div className={pageWidth}>
          <p className="inline-flex items-center gap-2 text-sm font-bold text-[#f4d99d]"><Smartphone size={17} aria-hidden="true" /> Android development by Rogentara Technologies</p>
          <h2 id="about-app-title" className="mt-3 max-w-3xl text-3xl font-extrabold tracking-tight sm:text-4xl">Android Salon Booking App</h2>
          <p className="mt-4 max-w-3xl leading-7 text-[#e7dbed]">The NEXORA Customer Web App is a shared customer-facing discovery and booking experience. It is not a salon's public website and it is not the owner's SalonOS dashboard. A ready-made branded/white-label Android app is a separate product offer; the Android Studio source-code project is a different developer offer again. Neither is included in a SalonOS subscription by default.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a className={primaryButton} href={CUSTOMER_APP_PUBLIC_PATH} onClick={() => trackNexoraMarketingEvent('customer_app_open', { placement: 'about_android_offer' })}>Open the NEXORA Customer Web App <ArrowRight size={16} aria-hidden="true" /></a>
            <a className={subtleButton} href="/salon-os#customer-app-experience">See how customer booking works</a>
          </div>
          <p className="mt-4 max-w-3xl text-sm leading-6 text-[#e7dbed]">{CUSTOMER_APP_AVAILABILITY}. This is the shared web app/PWA experience, not a salon-specific Play Store app or APK download.</p>
          <figure className="mt-8 max-w-3xl overflow-hidden rounded-2xl border border-[#674f77]">
            <img src="/nexora-about/android-salon-booking-app.webp" width={960} height={960} loading="lazy" decoding="async" className="aspect-[5/4] w-full object-cover object-top" alt="NEXORA Android salon booking app and beauty parlour website illustrated on a phone and laptop" />
            <figcaption className="px-4 py-3 text-sm text-[#e7dbed]">Illustrated app and website examples. Use the links below for demos, source code and customization.</figcaption>
          </figure>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {appOffers.map(({ title, price, description, action, message }) => (
              <article key={title} className="flex flex-col rounded-2xl border border-[#674f77] bg-[#30213e] p-6 sm:p-8">
                <h3 className="text-xl font-extrabold">{title}</h3>
                <p className="mt-2 text-4xl font-extrabold tracking-tight text-[#f4d99d]">{price}</p>
                <p className="mb-6 mt-3 flex-1 leading-6 text-[#e7dbed]">{description}</p>
                <a href={appWhatsApp(message)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#f4d99d] px-4 py-3 text-center text-sm font-extrabold text-[#23192b] hover:bg-[#ffe7b4] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                  <MessageCircle size={16} aria-hidden="true" />{action}
                </a>
              </article>
            ))}
          </div>
          <div className="mt-8 grid gap-6 sm:grid-cols-2">
            <div><h3 className="font-extrabold">Make it your own</h3><p className="mt-2 leading-6 text-[#e7dbed]">Discuss the app name, logo, colours, service categories, business contact details, customer screens, and any additional booking workflows.</p></div>
            <div><h3 className="font-extrabold">Rogentara Technologies development services</h3><p className="mt-2 leading-6 text-[#e7dbed]">Android apps, Android Studio projects, existing app customisation, websites, admin panels, and ready-made business apps for client projects.</p></div>
          </div>
          <p className="mt-6 max-w-3xl text-sm leading-6 text-[#e7dbed]">The ready-made Android app and Android Studio source code are separate offers from the NEXORA Customer Web App and SalonOS subscription plans. The published enquiry prices are separate product-offer prices, not SalonOS monthly or yearly subscription prices. Confirm branding scope, source-code licence, app-store deployment responsibility, maintenance, updates, support and any additional development charges in the written offer before purchase.</p>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm font-bold">
            <a className="text-[#f4d99d] underline underline-offset-4" href={appWhatsApp('Hi Rogentara Technologies, I would like to see a demo of the Android Salon Booking App.')}>Request a demo on WhatsApp · +91 78528 77721</a>
            <a className="text-white underline underline-offset-4" href={'mailto:' + appSalesEmail}>{appSalesEmail}</a>
          </div>
        </div>
      </section>

      <section className="py-14 sm:py-16" aria-labelledby="about-ecosystem-title">
        <div className={pageWidth}>
          <h2 id="about-ecosystem-title" className="text-3xl font-extrabold tracking-tight">The NEXORA beauty business ecosystem</h2>
          <p className="mt-3 max-w-3xl leading-7 text-[#665d6c]">Explore website onboarding, customer growth tools, and partner programmes for the people and businesses serving the beauty industry.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a className={subtleButton} href="/salon-onboarding">Salon onboarding</a>
            <a className={subtleButton} href="/salon-growth">Salon growth and retention</a>
            <a className={subtleButton} href="/growth-partner-rewards">Growth partner rewards</a>
            <a className={subtleButton} href="/growth-partner-network">Growth Partner Network</a>
            <a className={subtleButton} href="/b2b-beauty-marketplace">B2B Beauty Marketplace</a>
            <a className={subtleButton} href="/salon-job-portal">Salon Job Portal</a>
            <a className={subtleButton} href="/partner-rewards">Salon partner recognition</a>
          </div>
        </div>
      </section>

      <section id="about-faq" aria-labelledby="about-faq-title" className="scroll-mt-20 border-y border-[#eadfed] bg-[#fbf7fc] py-14 sm:py-16">
        <div className={pageWidth}>
          <h2 id="about-faq-title" className="text-3xl font-extrabold tracking-tight">Questions about the NEXORA beauty-business ecosystem</h2>
          <div className="mt-6 max-w-4xl space-y-3">
            {NEXORA_ABOUT_FAQS.map(({ question, answer }) => (
              <details key={question} className="rounded-xl border border-[#eadfed] bg-white px-5">
                <summary className="cursor-pointer py-4 font-bold focus-visible:outline-2 focus-visible:outline-[#6d4590]">{question}</summary>
                <p className="pb-5 leading-7 text-[#665d6c]">{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
