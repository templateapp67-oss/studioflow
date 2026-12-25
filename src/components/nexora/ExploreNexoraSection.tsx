const EXPLORE_GROUPS = [
  {
    title: 'Products',
    entries: [
      { label: 'Salon Management Software', href: '/salon-os' },
      { label: 'Salon Website Builder', href: '/salon-onboarding' },
      { label: 'Customer Booking App', href: '/salon-os#customer-app-experience' },
    ],
  },
  {
    title: 'Templates by business type',
    entries: [
      { label: 'Hair salon', href: '/template-pages/hair-salon.html' },
      { label: 'Barbershop', href: '/template-pages/barber.html' },
      { label: 'Beauty parlour', href: '/template-pages/beauty-parlour.html' },
      { label: 'Nail studio', href: '/template-pages/nail-studio.html' },
      { label: 'Hair spa', href: '/template-pages/hair-spa.html' },
    ],
  },
  {
    title: 'Help choosing a plan',
    entries: [
      { label: 'Compare pricing', href: '/pricing' },
      { label: 'Request a demo', href: '/salon-os#product-demo' },
      { label: 'Customer retention and growth', href: '/salon-growth' },
    ],
  },
  {
    title: 'Company and partners',
    entries: [
      { label: 'About Nexora', href: '/about' },
      { label: 'Growth Partner programme', href: '/growth-partner-rewards' },
      { label: 'Jaipur Salon Awards', href: '/partner-rewards' },
    ],
  },
];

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
              <ul className="public-explore__list mt-3 grid gap-y-2.5 nx-t-body nx-body-ink">
                {group.entries.map((entry) => (
                  <li key={entry.label}>
                    <a className="public-explore__link" href={entry.href}>{entry.label}</a>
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
