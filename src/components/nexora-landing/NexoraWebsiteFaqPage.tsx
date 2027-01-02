import {PublicSearch} from '../search/PublicSearch';
import { matchSearch } from '../../lib/search';
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowRight, Search, MessageCircle, ExternalLink } from "lucide-react";
import {
  NEXORA_WEBSITE_FAQ_CATEGORIES,
  NEXORA_WEBSITE_FAQ_COUNT,
  NEXORA_WEBSITE_FAQ_SCHEMA,
  NEXORA_WEBSITE_FAQ_SEO,
} from "../../lib/nexoraWebsiteFaqs";
import { clearRouteJsonLd, NEXORA_PUBLIC_ORIGIN, setCanonicalLink, setRobotsMeta } from "../../lib/publicSeo";
import { NEXORA_KNOWLEDGE_BASE_URL } from "../../lib/nexoraSupport";
import { NEXORA_OFFICIAL_WHATSAPP_URL } from "../../lib/whatsappContact";
import { entryPlanAuthPath } from "../../lib/nexoraPricing";
import { trackNexoraMarketingEvent } from "../../lib/nexoraFunnelTracking";
import "./nexoraWebsiteFaq.css";

const faqTargets = new Set(NEXORA_WEBSITE_FAQ_CATEGORIES.flatMap(category =>
  [category.id, ...category.questions.map(item => item.id)],
));

function normaliseSearch(text: string) {
  return text.toLowerCase().replace(/[\s‐‑–—-]+/g, " ").trim();
}

export function NexoraWebsiteFaqPage() {
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");

  useEffect(() => {
    document.title = NEXORA_WEBSITE_FAQ_SEO.title;
    const upsertMeta = (attribute: "name" | "property", key: string, content: string) => {
      let node = document.head.querySelector<HTMLMetaElement>("meta[" + attribute + "='" + key + "']");
      if (!node) {
        node = document.createElement("meta");
        node.setAttribute(attribute, key);
        document.head.appendChild(node);
      }
      node.setAttribute("content", content);
    };
    upsertMeta("name", "description", NEXORA_WEBSITE_FAQ_SEO.description);
    upsertMeta("property", "og:type", "website");
    upsertMeta("property", "og:site_name", "NEXORA SALONOS");
    upsertMeta("property", "og:title", NEXORA_WEBSITE_FAQ_SEO.title);
    upsertMeta("property", "og:description", NEXORA_WEBSITE_FAQ_SEO.description);
    upsertMeta("property", "og:url", NEXORA_PUBLIC_ORIGIN + NEXORA_WEBSITE_FAQ_SEO.canonicalPath);
    const image = NEXORA_PUBLIC_ORIGIN + "/nexora-homepage-og.jpg";
    upsertMeta("property", "og:image", image);
    upsertMeta("property", "og:image:width", "1200");
    upsertMeta("property", "og:image:height", "630");
    upsertMeta("property", "og:image:alt", "NEXORA SalonOS salon-management and beauty-business ecosystem");
    upsertMeta("name", "twitter:card", "summary_large_image");
    upsertMeta("name", "twitter:title", NEXORA_WEBSITE_FAQ_SEO.title);
    upsertMeta("name", "twitter:description", NEXORA_WEBSITE_FAQ_SEO.description);
    upsertMeta("name", "twitter:image", image);
    upsertMeta("name", "twitter:image:alt", "NEXORA SalonOS salon-management and beauty-business ecosystem");
    clearRouteJsonLd();
    setCanonicalLink(NEXORA_PUBLIC_ORIGIN + NEXORA_WEBSITE_FAQ_SEO.canonicalPath);
    setRobotsMeta("index,follow");
  }, []);

  const [pendingTarget, setPendingTarget] = useState("");

  useEffect(() => {
    function followFaqLink() {
      const id = window.location.hash.slice(1);
      if (!faqTargets.has(id)) {
        setPendingTarget("");
        return;
      }
      setSearchInput("");
      setQuery("");
      setActiveCategory("all");
      setPendingTarget(id);
    }
    followFaqLink();
    window.addEventListener("hashchange", followFaqLink);
    return () => window.removeEventListener("hashchange", followFaqLink);
  }, []);

  // Wait for filtered-out questions to return to the DOM before moving focus.
  useEffect(() => {
    if (!pendingTarget) return;
    const target = document.getElementById(pendingTarget);
    if (!target) return;
    if (target instanceof HTMLDetailsElement) target.open = true;
    target.querySelector<HTMLElement>("summary, h2")?.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
    setPendingTarget("");
  }, [pendingTarget]);

  const visibleCategories = useMemo(() => {
    const normalised = normaliseSearch(query);
    return NEXORA_WEBSITE_FAQ_CATEGORIES
      .filter((category) => activeCategory === "all" || category.id === activeCategory)
      .map((category) => ({
        ...category,
        questions: category.questions.filter((item) =>
          !normalised ||
          matchSearch(normalised,item.question,item.answer),
        ),
      }))
      .filter((category) => category.questions.length > 0);
  }, [activeCategory, query]);

  const visibleCount = visibleCategories.reduce((total, category) => total + category.questions.length, 0);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery(searchInput);
    trackNexoraMarketingEvent("faq_search", {
      query_length: searchInput.trim().length,
      category: activeCategory,
    });
  }

  return (
    <div className="nwf-page">
      <a className="nwf-skip" href="#nwf-main">Skip to FAQ content</a>
      <header className="nwf-header">
        <a className="nwf-brand" href="/" aria-label="NEXORA SalonOS home">
          <span className="nwf-brand__mark" aria-hidden="true">N</span>
          <span><strong>NEXORA</strong><small>SALONOS</small></span>
        </a>
        <PublicSearch/>
        <nav className="nwf-nav" aria-label="Primary navigation">
          <a href="/salon-os">SalonOS</a>
          <a href="/pricing">Pricing</a>
          <a href="/customer-app">Customer App</a>
          <a href="/" className="nwf-nav__home">Home</a>
        </nav>
        <a className="nwf-button nwf-button--primary" href={entryPlanAuthPath("free")} onClick={() => trackNexoraMarketingEvent("free_forever_click", { placement: "faq_header" })}>Start Free Forever <ArrowRight size={16} aria-hidden="true" /></a>
      </header>

      <main id="nwf-main" tabIndex={-1}>
        <section className="nwf-hero" aria-labelledby="nwf-title">
          <p className="nwf-eyebrow">NEXORA HELP & PRODUCT INFORMATION</p>
          <h1 id="nwf-title">Frequently Asked Questions</h1>
          <p>Find answers about plans, free trials, salon websites, booking, WhatsApp verification and other NEXORA products.</p>
        </section>

        <section className="nwf-content" aria-label="Search and browse FAQs">
          <form className="nwf-search" role="search" onSubmit={submitSearch}>
            <label htmlFor="nwf-search-input">Search NEXORA questions</label>
            <div className="nwf-search__control">
              <Search size={19} aria-hidden="true" />
              <input
                id="nwf-search-input"
                type="search"
                value={searchInput}
                onChange={(event) => {
                  setSearchInput(event.target.value);
                  setQuery(event.target.value);
                }}
                placeholder="Search plans, OTP, AI Voice Booking, websites..."
              />
              <button type="submit">Search</button>
            </div>
          </form>

          <nav className="nwf-categories" aria-label="FAQ categories">
            <button type="button" aria-pressed={activeCategory === "all"} onClick={() => setActiveCategory("all")}>All topics <span>{NEXORA_WEBSITE_FAQ_COUNT}</span></button>
            {NEXORA_WEBSITE_FAQ_CATEGORIES.map((category) => (
              <button
                type="button"
                key={category.id}
                aria-pressed={activeCategory === category.id}
                onClick={() => setActiveCategory(category.id)}
              >
                {category.title}
                <span>{category.questions.length}</span>
              </button>
            ))}
          </nav>

          <p className="nwf-result-count" role="status" aria-live="polite">
            Showing {visibleCount} of {NEXORA_WEBSITE_FAQ_COUNT} questions
          </p>

          {visibleCategories.length ? visibleCategories.map((category) => (
            <section className="nwf-category" id={category.id} key={category.id} aria-labelledby={"nwf-category-" + category.id}>
              <div className="nwf-category__heading">
                <div>
                  <p className="nwf-eyebrow">NEXORA KNOWLEDGE BASE</p>
                  <h2 tabIndex={-1} id={"nwf-category-" + category.id}>{category.title}</h2>
                  <p>{category.description}</p>
                </div>
                <span>{category.questions.length} questions</span>
              </div>
              {category.relatedLinks?.length ? (
                <nav className="nwf-category__links" aria-label={"Related " + category.title + " pages"}>
                  {category.relatedLinks.map((link) => <a key={link.href} href={link.href}>{link.label}<ArrowRight size={13} aria-hidden="true" /></a>)}
                </nav>
              ) : null}
              <div className="nwf-questions">
                {category.questions.map((item) => (
                  <details
                    open={query.trim() && visibleCategories.length===1 && category.questions.length===1 ? true : undefined}
                    id={item.id}
                    className="nwf-question"
                    key={item.id}
                    onToggle={(event) => {
                      if (event.currentTarget.open && !(query.trim() && visibleCategories.length===1 && category.questions.length===1)) {
                        trackNexoraMarketingEvent("faq_question_expand", {
                          faq_id: item.id,
                          category: category.id,
                        });
                      }
                    }}
                  >
                    <summary>{item.question}<span className="nwf-question__icon" aria-hidden="true">+</span></summary>
                    <div className="nwf-question__answer"><p>{item.answer}</p></div>
                  </details>
                ))}
              </div>
            </section>
          )) : (
            <div className="nwf-empty" role="status">
              <strong>No matching questions</strong>
              <p>Try a different keyword or choose All topics.</p>
              <button type="button" onClick={() => { setSearchInput(""); setQuery(""); setActiveCategory("all"); }}>Clear search and filters</button>
            </div>
          )}
        </section>

        <section className="nwf-contact" aria-labelledby="nwf-contact-title">
          <div>
            <p className="nwf-eyebrow">NEED MORE HELP?</p>
            <h2 id="nwf-contact-title">Talk to NEXORA</h2>
            <p>For plan, setup or policy details that are not published here, ask the NEXORA team before making a purchase or sharing sensitive information.</p>
          </div>
          <div className="nwf-contact__actions">
            <a className="nwf-button nwf-button--primary" href={NEXORA_OFFICIAL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" onClick={() => trackNexoraMarketingEvent("homepage_cta_click", { placement: "faq_support", channel: "whatsapp_support" })}>
              <MessageCircle size={17} aria-hidden="true" /> WhatsApp Support
            </a>
            <a className="nwf-button nwf-button--secondary" href={NEXORA_KNOWLEDGE_BASE_URL} target="_blank" rel="noopener noreferrer">
              Help Centre <ExternalLink size={15} aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>

      <footer className="nwf-footer">
        <a href="/">NEXORA SalonOS</a>
        <nav aria-label="Footer navigation">
          <a href="/pricing">Pricing</a>
          <a href="/salon-os">SalonOS</a>
          <a href="/customer-app">Customer App</a>
          <a href="/privacy">Privacy notice</a>
          <a href="/b2b-beauty-marketplace">B2B Marketplace</a>
          <a href="/salon-job-portal">Salon Job Portal</a>
          <a href="/growth-partner-network">Growth Partner Network</a>
        </nav>
      </footer>
      <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: JSON.stringify(NEXORA_WEBSITE_FAQ_SCHEMA).replace(/</g, "\\u003c"),
      }} />
    </div>
  );
}
