import { ArrowUpRight, BriefcaseBusiness, Building2, Globe2, Mic2, Smartphone, UsersRound, Sparkles } from "lucide-react";
import { CUSTOMER_APP_PUBLIC_PATH } from "../../lib/customerApp";
import {
  NEXORA_B2B_MARKETPLACE_URL,
  NEXORA_GROWTH_PARTNER_NETWORK_URL,
  NEXORA_SALON_JOB_PORTAL_URL,
} from "../../lib/nexoraPublicModules";
import { trackNexoraMarketingEvent } from "../../lib/nexoraFunnelTracking";

const modules = [
  {
    id: "salonos",
    title: "NEXORA SalonOS",
    description: "The core salon-management workspace for appointments, customers, staff, billing and plan-dependent operations.",
    href: "/salon-os",
    action: "Explore SalonOS",
    icon: Building2,
  },
  {
    id: "customer-app",
    title: "Customer Web App",
    description: "A customer-facing experience to discover published salons, view services and continue into the booking options enabled by each salon.",
    href: CUSTOMER_APP_PUBLIC_PATH,
    action: "Open Customer App",
    icon: Smartphone,
  },
  {
    id: "b2b-marketplace",
    title: "B2B Beauty Marketplace",
    status: "LIVE MARKETPLACE",
    description: "An operational product and salon-supplies marketplace. Buyers can explore listings and use the enquiry or ordering options shown for each product; suppliers follow the live portal's listing process.",
    href: "/b2b-beauty-marketplace",
    action: "Marketplace details",
    liveHref: NEXORA_B2B_MARKETPLACE_URL,
    liveAction: "Open live marketplace",
    icon: Globe2,
  },
  {
    id: "job-portal",
    title: "Salon Job Portal",
    status: "LIVE JOB PORTAL",
    description: "An operational hiring destination for salon employers and beauty professionals. Employers can review listings and post through the portal; candidates can explore roles and apply through its live workflow.",
    href: "/salon-job-portal",
    action: "Employer & candidate details",
    liveHref: NEXORA_SALON_JOB_PORTAL_URL,
    liveAction: "Open live job portal",
    icon: BriefcaseBusiness,
  },
  {
    id: "growth-partner",
    title: "Growth Partner Network",
    status: "LIVE PARTNER PORTAL",
    description: "A partner referral and eligible-reward programme with attribution, verified-salon activity, qualifying settled collections, milestone recognition and an advertised Growth Share schedule. Approval and current written terms apply.",
    href: "/growth-partner-network",
    action: "Understand the programme",
    liveHref: NEXORA_GROWTH_PARTNER_NETWORK_URL,
    liveAction: "Open live partner portal",
    detailHref: "/growth-partner-rewards",
    detailAction: "See reward milestones",
    icon: UsersRound,
  },
  {
    id: "ai-tools",
    title: "AI Tools",
    status: "CORE PRODUCT CAPABILITIES",
    description: "Explore AI Offer Creator, AI Poster Creator, AI Business Assistant and AI Voice Booking, with plan access and voice-booking limitations explained clearly.",
    href: "/salon-os#ai-tools",
    action: "Explore AI tools",
    icon: Sparkles,
  },
] as const;

export function NexoraEcosystemSection() {
  return (
    <section id="nexora-ecosystem" aria-labelledby="nexora-ecosystem-title" className="nx-section nx-surface">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <p className="nx-t-small font-bold nx-accent-strong">ONE CONNECTED BEAUTY-BUSINESS ECOSYSTEM</p>
          <h2 id="nexora-ecosystem-title" className="mt-2 nx-t-heading font-extrabold nx-ink">More than salon software</h2>
          <p className="mt-3 nx-t-body nx-body-ink">
            SalonOS is the core salon-management product. The wider NEXORA ecosystem includes a customer booking experience, an operational B2B marketplace, a live jobs portal, a Growth Partner programme and AI tools.
          </p>
        </div>
        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map((item) => {
            const Icon = item.icon;
            const event = item.id === "b2b-marketplace" ? "marketplace_open"
              : item.id === "job-portal" ? "job_portal_open"
                : item.id === "growth-partner" ? "growth_partner_open"
                  : item.id === "customer-app" ? "customer_app_open"
                    : "homepage_cta_click";
            return (
              <article key={item.id} className="flex min-w-0 flex-col rounded-2xl border nx-border nx-surface-tint p-5">
                <span className="grid h-11 w-11 place-items-center rounded-xl nx-surface"><Icon size={21} aria-hidden="true" /></span>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <h3 className="nx-t-lead font-bold nx-ink">{item.title}</h3>
                  {"status" in item && item.status ? (
                    <span className="rounded-full border nx-border nx-surface px-2.5 py-1 nx-t-caption font-bold nx-accent-strong">{item.status}</span>
                  ) : null}
                </div>
                <p className="mt-2 flex-1 nx-t-body nx-body-ink">{item.description}</p>
                <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2">
                  <a
                    className="inline-flex min-h-10 items-center gap-2 font-bold nx-accent-strong hover:underline"
                    href={item.href}
                    onClick={() => trackNexoraMarketingEvent(event, { module_id: item.id, destination_type: "internal" })}
                  >
                    {item.action} <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                  {"liveHref" in item && item.liveHref ? (
                    <a
                      className="inline-flex min-h-10 items-center gap-2 font-bold nx-accent-strong hover:underline"
                      href={item.liveHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackNexoraMarketingEvent(event, { module_id: item.id, destination_type: "external" })}
                    >
                      {item.liveAction} <ArrowUpRight size={15} aria-hidden="true" />
                    </a>
                  ) : null}
                  {"detailHref" in item && item.detailHref ? (
                    <a className="inline-flex min-h-10 items-center font-bold nx-accent-strong hover:underline" href={item.detailHref}>
                      {item.detailAction}
                    </a>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
        <p className="mt-5 nx-t-small nx-muted">
          White-label Android apps are a separate offer and are not the same as the Customer Web App or a salon website. Marketplace Partner appointment-booking commission enrollment is a different programme from the operational B2B Beauty Marketplace and remains Coming Soon.
        </p>
      </div>
    </section>
  );
}
