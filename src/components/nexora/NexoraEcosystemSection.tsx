import { ArrowUpRight, BriefcaseBusiness, Building2, Globe2, Mic2, Smartphone, UsersRound } from "lucide-react";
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
    description: "The core salon-management product for appointments, customers, staff, billing and plan-dependent operations.",
    href: "/salon-os",
    icon: Building2,
    external: false,
  },
  {
    id: "customer-app",
    title: "Customer Web App",
    description: "A separate customer-facing experience to discover published salons, view services and use available booking options.",
    href: CUSTOMER_APP_PUBLIC_PATH,
    icon: Smartphone,
    external: false,
  },
  {
    id: "b2b-marketplace",
    title: "B2B Beauty Marketplace",
    description: "A separate module for discovering beauty products and salon business supplies. Follow the enquiry or order options shown on each listing.",
    href: NEXORA_B2B_MARKETPLACE_URL,
    icon: Globe2,
    external: true,
  },
  {
    id: "job-portal",
    title: "Salon Job Portal",
    description: "A separate portal for salon employers and beauty professionals to explore the listing and application options provided there.",
    href: NEXORA_SALON_JOB_PORTAL_URL,
    icon: BriefcaseBusiness,
    external: true,
  },
  {
    id: "growth-partner",
    title: "Growth Partner Network",
    description: "A referral and eligible reward programme. Registration alone does not create an earning entitlement; programme conditions apply.",
    href: NEXORA_GROWTH_PARTNER_NETWORK_URL,
    icon: UsersRound,
    external: true,
  },
  {
    id: "voice-booking",
    title: "AI Voice Booking",
    description: "Customers can speak to the AI assistant for help with supported booking workflows. Confirmation follows successful appointment creation.",
    href: "/salon-os#ai-voice-booking",
    icon: Mic2,
    external: false,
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
            SalonOS is the core salon-management product. The wider NEXORA ecosystem also includes customer-facing booking and separate marketplace, talent and partner modules.
          </p>
        </div>
        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map((item) => {
            const Icon = item.icon;
            return (
              <article key={item.id} className="flex min-w-0 flex-col rounded-2xl border nx-border nx-surface-tint p-5">
                <span className="grid h-11 w-11 place-items-center rounded-xl nx-surface"><Icon size={21} aria-hidden="true" /></span>
                <h3 className="mt-4 nx-t-lead font-bold nx-ink">{item.title}</h3>
                <p className="mt-2 flex-1 nx-t-body nx-body-ink">{item.description}</p>
                <a
                  className="mt-5 inline-flex items-center gap-2 font-bold nx-accent-strong hover:underline"
                  href={item.href}
                  target={item.external ? "_blank" : undefined}
                  rel={item.external ? "noopener noreferrer" : undefined}
                  onClick={() => trackNexoraMarketingEvent(
                    item.id === "b2b-marketplace" ? "marketplace_open"
                      : item.id === "job-portal" ? "job_portal_open"
                        : item.id === "growth-partner" ? "growth_partner_open"
                          : item.id === "customer-app" ? "customer_app_open"
                            : "homepage_cta_click",
                    { module_id: item.id, destination_type: item.external ? "external" : "internal" },
                  )}
                >
                  Explore {item.title} {item.external ? <ArrowUpRight size={15} aria-hidden="true" /> : <ArrowUpRight size={15} aria-hidden="true" />}
                </a>
              </article>
            );
          })}
        </div>
        <p className="mt-5 nx-t-small nx-muted">
          White-label Android apps are a separate offer and are not the same as the Customer Web App or a salon website. The Marketplace Partner appointment-booking programme is also separate from the B2B Beauty Marketplace and is marked Coming Soon while enrollment is unavailable.
        </p>
        <p className="mt-3 nx-t-small nx-muted">
          <a href="/growth-partner-rewards" className="font-bold nx-accent-strong hover:underline">Read the current Growth Partner reward explanation</a>
          {" · "}
          <a href="/faq" className="font-bold nx-accent-strong hover:underline">Browse all NEXORA FAQs</a>
        </p>
      </div>
    </section>
  );
}
