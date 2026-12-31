import type { CSSProperties } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { NEXORA_ABOUT_ARTWORK } from '../../../lib/nexoraAboutArtwork';
import { NEXORA_ECOSYSTEM_SEO, type NexoraEcosystemPath } from '../../../lib/nexoraEcosystemSeo';
import { SiteHeader } from '../sections/SiteHeader';
import { StarBorderWrap } from '../../StarBorderWrap';
import { NexoraBreadcrumbs } from '../sections/NexoraBreadcrumbs';
import { NEXORA_TITLE_MOTION, useNexoraTitleDemote } from './useNexoraTitleDemote';
import './nexoraEcosystemHero.css';

/**
 * Dark, minimal hero shared by the NEXORA marketing routes.
 *
 * Layout: a slim navigation bar (wordmark left, route links right) sitting on
 * the same deep purple-to-charcoal gradient as the rest of the hero, a
 * left-hand editorial column (lead, two buttons) and a floating frosted phone
 * that renders the Ziya Women's Hair Studio template as a live preview.
 *
 * The `<h1>` opens centred and large, holds, then demotes into the section tag
 * the layout reserves for it in the top-left corner while the rest of the hero
 * grows in beneath the flight (`title-demote-to-label`, variant A). See
 * `useNexoraTitleDemote` for the timeline; the stylesheet reads the same frame
 * values from custom properties so the two cannot drift.
 */

const NAV_LINKS = [
  { label: 'About Rogentara', href: '/about' },
  { label: 'Salon Onboarding', href: '/salon-onboarding' },
  { label: 'Salon Growth', href: '/salon-growth' },
  { label: 'Growth Partner Rewards', href: '/growth-partner-rewards' },
  { label: 'B2B Marketplace', href: '/b2b-beauty-marketplace' },
  { label: 'Salon Job Portal', href: '/salon-job-portal' },
  { label: 'Growth Partner Network', href: '/growth-partner-network' },
  { label: 'Pricing', href: '/pricing' },
];

/** Sample services shown inside the phone preview (taken from template 01). */
const PREVIEW_SERVICES = ['Layer haircut', 'Curtain bangs', 'Step cut'];

/** The title is the only part of the hero that moves before the demotion. */
function splitTitle(heading: string) {
  const trailing = /[.!?]$/.test(heading) ? heading.slice(-1) : '';
  const body = trailing ? heading.slice(0, -1) : heading;
  const words = body.split(/\s+/).filter(Boolean);
  /* Hard guard: keep the title wrapped even at tag size when it has more than
     three words or a single long word (~14+ chars), so a long headline can
     never collapse onto one clipped line once it lands as the section tag. */
  const longest = Math.max(0, ...words.map((word) => word.length));
  const keepWrapped = words.length > 3 || longest > 14;
  return { words, trailing, keepWrapped };
}

export function NexoraEcosystemHeader({ currentPath }: { currentPath?: NexoraEcosystemPath } = {}) {
  const resolvedCurrentPath = currentPath
    ?? (typeof window !== 'undefined' ? window.location.pathname as NexoraEcosystemPath : '/salon-onboarding');

  return (
    <SiteHeader
      currentPath={resolvedCurrentPath}
      links={NAV_LINKS}
      mobileLinks={NAV_LINKS}
      primaryAction={{
        label: 'Owner Workspace',
        href: '/login',
        icon: <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />,
      }}
      showLogin={false}
      showHelpCentre={false}
      sticky={false}
      appearance="ecosystem"
      brand={(
        <span className="nxh-nav__brand">
          <span className="nxh-nav__mark" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 32 32" focusable="false">
              <path
                d="M9.5 23.5v-15l13 15v-15"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="nxh-nav__wordmark">
            NEXORA<span className="nxh-nav__wordmark-suffix">SALON OS</span>
          </span>
        </span>
      )}
    />
  );
}

export function NexoraEcosystemHero({
  path,
  heading,
  intro,
  primaryLabel,
  primaryHref,
  onPrimaryActionClick,
  tagNumber = '01',
}: {
  path: NexoraEcosystemPath;
  heading: string;
  intro: string;
  primaryLabel: string;
  primaryHref: string;
  onPrimaryActionClick?: () => void;
  /** Section number that takes over the tag as the title lands. */
  tagNumber?: string;
}) {
  const { label } = NEXORA_ECOSYSTEM_SEO[path];
  const { words, trailing, keepWrapped } = splitTitle(heading);
  const isAbout = path === '/about';
  const opensExternalPrimary = path === '/b2b-beauty-marketplace' || path === '/salon-job-portal' || path === '/growth-partner-network';
  const { heroRef, copyRef, titleRef, stage } = useNexoraTitleDemote(words.length, !isAbout);

  return (
    <section
      ref={heroRef}
      className={`nxh-hero nxh-hero--${stage}${isAbout ? ' nxh-hero--about' : ''}`}
      aria-labelledby="nxe-hero-title"
      /* One source for the timeline: CSS reads these, the hook schedules the
         stage changes from the same numbers. */
      style={
        {
          '--nxh-rise': NEXORA_TITLE_MOTION.rise,
          '--nxh-demote': NEXORA_TITLE_MOTION.demote,
          '--nxh-eyebrow': NEXORA_TITLE_MOTION.eyebrowOut,
          '--nxh-content-start': NEXORA_TITLE_MOTION.contentStart,
          '--nxh-prefix-delay': NEXORA_TITLE_MOTION.prefixDelay,
          '--nxh-prefix-in': `${NEXORA_TITLE_MOTION.prefixIn}ms`,
        } as CSSProperties
      }
    >
      <NexoraEcosystemHeader currentPath={path} />
      <div className="nxh-hero__glow nxh-hero__glow--violet" aria-hidden="true" />
      <div className="nxh-hero__glow nxh-hero__glow--ember" aria-hidden="true" />
      <div className="nxh-hero__glow nxh-hero__glow--halo" aria-hidden="true" />
      <div className="nxh-hero__grid" aria-hidden="true" />

      <div className="nxh-hero__inner">
        <div className="nxh-hero__stage">
          <NexoraBreadcrumbs path={path} />
          <p className="nxh-hero__eyebrow">
            <span className="nxh-hero__eyebrow-dot" aria-hidden="true" />
            {isAbout ? 'Rogentara Technologies Private Limited' : 'Nexora SalonOS'}
            <span className="nxh-hero__eyebrow-sep" aria-hidden="true">
              /
            </span>
            {label}
          </p>

          {isAbout ? (
            <h1 className="nxh-hero__title" id="nxe-hero-title" tabIndex={-1} ref={titleRef}>{heading}</h1>
          ) : (
            <h1
              className={`nxh-hero__title${keepWrapped ? ' nxh-hero__title--keep-wrap' : ''}`}
              id="nxe-hero-title"
              tabIndex={-1}
              ref={titleRef}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'baseline',
                justifyContent: 'flex-start',
                width: '100%',
                maxWidth: '100%',
                whiteSpace: 'normal',
                overflowWrap: 'anywhere',
              }}
            >
              <span className="nxh-hero__prefix" aria-hidden="true">
                {tagNumber} /
              </span>
              {words.map((word, index) => (
                <span className="nxh-hero__word-mask" key={`${word}-${index}`}>
                  <span
                    className="nxh-hero__word"
                    style={{ '--nxh-word-delay': Math.round(index * NEXORA_TITLE_MOTION.wordStagger) } as CSSProperties}
                  >
                    {word}
                  </span>
                </span>
              ))}
              {trailing ? <span className="nxh-hero__period">{trailing}</span> : null}
            </h1>
          )}
        </div>

        <div className="nxh-hero__copy" ref={copyRef}>
          <p className="nxh-hero__lead">{intro}</p>

          <div className="nxh-hero__actions nxh-reveal" style={{ '--nxh-reveal-delay': 90 } as CSSProperties}>
            <StarBorderWrap radius={14}>
              <a className="nxh-btn nxh-btn--primary" href={primaryHref} target={opensExternalPrimary ? "_blank" : undefined} rel={opensExternalPrimary ? "noopener noreferrer" : undefined} onClick={onPrimaryActionClick}>
                {primaryLabel}
                <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
              </a>
            </StarBorderWrap>
            <a className="nxh-btn nxh-btn--ghost" href={isAbout ? '#android-salon-booking-app' : '/'}>
              {isAbout ? 'Explore the Android Booking App' : 'Back to Nexora'}
            </a>
          </div>

          {!isAbout && <p
            className="nxh-hero__footnote nxh-reveal"
            style={{ '--nxh-reveal-delay': 180 } as CSSProperties}
          >
            16 ready-made salon templates
            <span className="nxh-hero__footnote-dot" aria-hidden="true" />
            Edit, preview and publish
          </p>}
        </div>

        {isAbout ? (
          <figure className="nxh-hero__visual nxh-about-artwork">
            <picture>
              <source media={NEXORA_ABOUT_ARTWORK.mobileMedia} type="image/avif" srcSet={NEXORA_ABOUT_ARTWORK.mobile} />
              <source media={NEXORA_ABOUT_ARTWORK.mobileMedia} type="image/webp" srcSet={NEXORA_ABOUT_ARTWORK.mobileFallback} />
              <img
                src={NEXORA_ABOUT_ARTWORK.desktop}
                width={960}
                height={960}
                fetchPriority="high"
                alt="NEXORA SalonOS illustration of a salon owner with an Android booking app and a salon website"
              />
            </picture>
            <figcaption>Illustrated salon website and Android booking app concepts. Explore live website designs on the dedicated Salon Website Templates page.</figcaption>
          </figure>
        ) : (
          <div className="nxh-hero__visual nxh-reveal" style={{ '--nxh-reveal-delay': 270 } as CSSProperties}>
            <div className="nxh-phone">
              <div className="nxh-phone__glare" aria-hidden="true" />
              <div className="nxh-phone__frame">
                <div className="nxh-phone__notch" aria-hidden="true" />
                <div className="nxh-phone__screen">
                  <div className="nxh-phone__status" aria-hidden="true">
                    <span className="nxh-phone__time">9:41</span>
                    <span className="nxh-phone__status-icons">
                      <i />
                      <i />
                      <i />
                    </span>
                  </div>

                  <div className="nxh-phone__bar">
                    <span className="nxh-phone__logo">ZIYA</span>
                    <span className="nxh-phone__menu" aria-hidden="true">
                      <i />
                      <i />
                    </span>
                  </div>

                  <div className="nxh-phone__shot">
                    <img
                      src="/templates/luxury-editorial/hero-680.webp"
                      srcSet="/templates/luxury-editorial/hero-480.webp 480w, /templates/luxury-editorial/hero-680.webp 680w"
                      sizes="(max-width: 640px) 212px, 248px"
                      width={248}
                      height={310}
                      alt="Ziya Women's Hair Studio template hero: a stylist finishing a layered haircut in a rose-ivory studio"
                      loading="eager"
                      decoding="async"
                    />
                    <div className="nxh-phone__shot-copy">
                      <p className="nxh-phone__shot-kicker">Women&apos;s hair studio</p>
                      <p className="nxh-phone__shot-title">Precision cuts, softly done</p>
                    </div>
                  </div>

                  <div className="nxh-phone__body">
                    <div className="nxh-phone__cta">Book an appointment</div>
                    <ul className="nxh-phone__services">
                      {PREVIEW_SERVICES.map((service) => (
                        <li key={service}>
                          <span className="nxh-phone__service-name">{service}</span>
                          <span className="nxh-phone__service-plus" aria-hidden="true">
                            +
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="nxh-phone__tabs" aria-hidden="true">
                      <i className="is-active" />
                      <i />
                      <i />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="nxh-glass-card nxh-reveal" style={{ '--nxh-reveal-delay': 360 } as CSSProperties}>
              <span className="nxh-glass-card__badge">Template 01</span>
              <p className="nxh-glass-card__name">Luxury Editorial</p>
              <p className="nxh-glass-card__meta">Ziya Women&apos;s Hair Studio</p>
            </div>

            <div className="nxh-glass-pill" aria-hidden="true">
              <span className="nxh-glass-pill__dot" />
              Live template preview
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
