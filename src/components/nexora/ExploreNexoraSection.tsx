type ExploreLink = { label: string; href?: string };
type ExploreGroup = { title: string; entries: ExploreLink[]; className?: string };

const EXPLORE_GROUPS: ExploreGroup[] = [
  {
    title: 'More for Barbershops',
    entries: [
      { label: 'Barbershop Management Software', href: '/salon-os#salon-categories' },
      { label: 'Barbershop Appointment Booking Software', href: '/salon-os#platform' },
      { label: 'Barbershop Billing Software', href: '/salon-os#platform' },
    ],
  },
  {
    title: 'Barbershop & Salon Features',
    entries: [
      { label: 'Salon Appointment Software', href: '/salon-os#platform' },
      { label: 'Salon Membership & Package Software' },
      { label: 'Salon Staff Management Software', href: '/salon-os#platform' },
      { label: 'Salon Billing Software (GST & UPI)', href: '/salon-os#platform' },
      // No AI-specific product page or published AI feature destination exists yet.
      { label: 'AI Salon Software' },
    ],
  },
  {
    title: 'Other Business Types',
    entries: [
      { label: 'Salon Management Software', href: '/salon-os' },
      { label: 'Nail Salon Software', href: '/salon-os#salon-categories' },
      { label: 'Tattoo Studio Software', href: '/salon-os#salon-categories' },
    ],
  },
  {
    title: 'Find Us in Your City',
    className: 'public-explore__cities',
    entries: [
      { label: 'Salon Software in Rajasthan' },
      { label: 'Jaipur' },
      { label: 'Mumbai' },
      { label: 'Delhi' },
      { label: 'Bengaluru' },
      { label: 'Pune' },
      { label: 'Hyderabad' },
      { label: 'Gurugram' },
      { label: 'Assam' },
      { label: 'Kolkata' },
    ],
  },
];

/**
 * Crawlable footer-adjacent index for existing salon software topics.
 * Links only point to published NEXORA pages and anchors; city phrases without
 * dedicated landing pages remain visible text instead of becoming dead links.
 */
export function ExploreNexoraSection() {
  return (
    <section
      id="explore-nexora"
      aria-labelledby="explore-nexora-title"
      className="nx-section nx-surface-alt border-t nx-border"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <h2 id="explore-nexora-title" className="nx-t-heading font-extrabold tracking-tight nx-ink">
            Explore NEXORA SalonOS
          </h2>
        </div>

        <div className="public-explore__grid mt-7 grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {EXPLORE_GROUPS.map((group) => (
            <section key={group.title} aria-labelledby={`explore-${group.title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`}>
              <h3
                id={`explore-${group.title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`}
                className="nx-t-small font-bold nx-ink"
              >
                {group.title}
              </h3>
              <ul className={`public-explore__list mt-3 grid gap-y-2.5 nx-t-body nx-body-ink ${group.className ?? ''}`}>
                {group.entries.map((entry) => (
                  <li key={entry.label}>
                    {entry.href ? (
                      <a className="public-explore__link" href={entry.href}>
                        {entry.label}
                      </a>
                    ) : (
                      <span>{entry.label}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
