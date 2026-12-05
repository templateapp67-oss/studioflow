# NEXORA SalonOS — public metadata & structured data

Date: 2026-11-30
Origin: `https://nexorasalon.online`
Scope: `/`, `/salon-os`, `/salon-onboarding`, `/pricing`, `/salon-growth`, `/about`

The public head is build-owned: `scripts/prerender-public.tsx` writes one document per route,
`src/lib/*Seo.ts` owns the copy, and the client re-applies the same values on boot. This pass
tightened titles/descriptions to the requested length ranges, made the structured data consistent
across routes, and moved the About FAQ copy into a shared module so the visible Q&A and the
`FAQPage` node cannot drift.

## Per-route metadata

| Route | Title (chars) | Description (chars) |
|---|---|---|
| `/` | NEXORA SalonOS \| Salon Website Builder & Management Software (60) | Create a salon website with 16 NEXORA templates, then manage appointments, customers, billing, staff, inventory and WhatsApp reminders in one place. (148) |
| `/salon-os` | Salon Management Software & POS for Salons \| NEXORA (51) | Manage salon appointments, customers, staff, POS billing, inventory and WhatsApp updates with NEXORA SalonOS, built for salons and spas in India. (145) |
| `/salon-onboarding` | Salon Website Onboarding: Build & Publish \| NEXORA SalonOS (58) | Choose a salon template, add your logo, services, staff and contact details, then preview and publish your salon website with NEXORA SalonOS. (141) |
| `/pricing` | Salon Software Pricing in INR: Lite, Grow, Standard, Premium (60) | Compare NEXORA SalonOS plans in INR for salon appointments, billing, staff, inventory and WhatsApp tools, with monthly and GST-inclusive annual pricing. (152) |
| `/salon-growth` | Salon Customer Retention & Growth Tools \| NEXORA SalonOS (56) | Organise salon customer records, booking history and recall with NEXORA SalonOS. Retention features depend on setup, plan and customer consent. (143) |
| `/about` | About NEXORA SalonOS \| Salon Software & Website Builder (55) | Learn about NEXORA SalonOS, the team behind the salon website builder and management software, plus 16 templates and the Android booking app. (141) |

Every route also ships:

- `<link rel="canonical" href="https://nexorasalon.online<path>">` (self-referencing, no trailing
  duplicate for `/`);
- `og:type=website`, `og:title`, `og:description`, `og:url` (identical to the canonical),
  `og:image` + dimensions + alt, and the matching `twitter:*` tags;
- `robots: index,follow` and one `<h1>`.

The homepage keeps its static `index.html` head in sync with `src/lib/publicSeo.ts` because the
prerenderer uses that file as the shell and the regression suite compares the two.

## Structured data

One JSON-LD graph per route (single `<script type="application/ld+json">`):

| Route | Organization | SoftwareApplication (INR offers) | FAQPage | Other |
|---|---|---|---|---|
| `/` | yes | yes | — (no visible FAQ) | BreadcrumbList |
| `/salon-os` | yes | yes | yes (15 visible FAQs) | BreadcrumbList |
| `/salon-onboarding` | yes | yes | — | WebPage, BreadcrumbList |
| `/pricing` | yes | yes | yes (15 visible FAQs) | BreadcrumbList |
| `/salon-growth` | yes | yes | — | WebPage, BreadcrumbList |
| `/about` | yes (+ Editorial Team) | yes | yes (5 visible FAQs) | WebPage, BreadcrumbList |

`SoftwareApplication` is built by `nexoraSoftwareApplicationSchema()`:

```json
{
  "@type": "SoftwareApplication",
  "@id": "https://nexorasalon.online/pricing#software",
  "name": "NEXORA SalonOS",
  "alternateName": "NEXORA Salon OS",
  "applicationCategory": "BusinessApplication",
  "operatingSystem": "Web",
  "url": "https://nexorasalon.online/pricing",
  "inLanguage": "en-IN",
  "areaServed": { "@type": "Country", "name": "India" },
  "publisher": { "@id": "https://nexorasalon.online/#organization" },
  "offers": {
    "@type": "AggregateOffer",
    "priceCurrency": "INR",
    "lowPrice": "7990",
    "highPrice": "49990",
    "offerCount": 4,
    "url": "https://nexorasalon.online/pricing"
  }
}
```

Prices are the approved GST-inclusive annual totals from `PRICING_PLANS` (Lite ₹7,990 → Premium
₹49,990, four tiers). No rating, review count, download count or trial claim is published.

`FAQPage` is emitted only on routes that visibly render the questions (Google's policy requires the
marked-up Q&A to be on the page). The About questions now live in `src/lib/nexoraAboutFaqs.ts`, used
by both `NexoraAboutContent` and `nexoraEcosystemSchema`.

## `site_settings` sync (`/salon-os`)

The static head is correct, but `/salon-os` re-applies its head from the published
`site_settings` row after hydration. The seeded row still held the legacy 78-character title, so the
browser would replace the reviewed title with the old one.

`supabase/migrations/20261130120000_nexora_site_settings_seo_sync.sql` updates that singleton row:

```sql
update public.site_settings
set
  canonical_url = 'https://nexorasalon.online/salon-os',
  meta_title = 'Salon Management Software & POS for Salons | NEXORA',
  meta_description = 'Manage salon appointments, customers, staff, POS billing, inventory and WhatsApp updates with NEXORA SalonOS, built for salons and spas in India.',
  updated_at = now()
where singleton_id = 1;
```

It is idempotent (one deterministic UPDATE, safe to re-run), touches no other column or policy, and
raises if the singleton row is missing instead of letting an environment keep the legacy head.
`verify-nexora-public-seo.mjs` now asserts that the migration carries the exact same title and
description as `NEXORA_LANDING_SEO`.

`Organization.sameAs` and `SoftwareApplication.downloadUrl` / `installUrl` remain intentionally absent,
with source comments recording the condition for adding them: only verified, organisation-controlled
profile URLs and a real store listing. Publishing them earlier would create structured data that
cannot be substantiated.

## Files changed

| File | Change |
|---|---|
| `src/lib/nexoraStructuredData.ts` | new shared `SoftwareApplication` + `FAQPage` builders |
| `src/lib/nexoraAboutFaqs.ts` | new shared About Q&A array |
| `src/lib/publicSeo.ts` | homepage description + JSON-LD now uses the shared builder (INR offers) |
| `src/lib/nexoraPricingSeo.ts` | new title/description; Organization + app + FAQ + breadcrumb graph |
| `src/lib/nexoraLandingContent.ts` | new `/salon-os` title/description; schema uses the shared builders |
| `src/lib/nexoraEcosystemSeo.ts` | new About/onboarding/growth copy; app node + About FAQPage |
| `src/components/nexora-landing/NexoraAboutContent.tsx` | renders the shared FAQ array |
| `index.html` | homepage description/OG/Twitter + static JSON-LD with offers |
| `supabase/migrations/20261130120000_nexora_site_settings_seo_sync.sql` | new idempotent `site_settings` SEO sync |
| `docs/integrations/release-pending-migrations.json` | registers the migration as `pending_owner_review` with its SHA-256 |
| `scripts/verify-nexora-public-seo.mjs` | new six-route release gate |

Client-side effects already re-apply the same constants after hydration
(`applyPublicSeoMetadata`, `NexoraEcosystemSeoHead`, pricing/landing `useEffect`), and each writes its
graph into a route-owned `<script id="…">`, removing stale blocks first.

## Verification

```bash
npx tsc --noEmit
npm run build
node scripts/verify-nexora-public-seo.mjs
node scripts/verify-public-emitted-content.mjs
node scripts/verify-technical-seo.mjs
node scripts/run-all-verifications.mjs
```

## Production apply (owner action)

**Status 2026-12-01: applied.** Project `zilwgiuiygqqardzutxi` lists version `20261130120000` in
`supabase_migrations.schema_migrations`, and the `site_settings` singleton row holds
`canonical_url = https://nexorasalon.online/salon-os`, the reviewed title and the reviewed
145-character description. The source has been moved from `release-pending-migrations.json` into
`post_export_applied_versions`, so the migration history verifier now reports **0 pending**.
Only the app deployment remains: run `gh workflow run production.yml -f release_mode=deploy_only`
(read-only history check, then Vercel deploy) or `apply_and_deploy` (the `db push` is a no-op).

The migration was registered as `pending_owner_review`, so the protected `deploy` gate intentionally
stays closed until it is applied. Prefer the reviewed workflow over ad-hoc SQL:

```bash
# 0. From a clean main checkout after merge
gh workflow run production.yml -f release_mode=apply_and_deploy

# Equivalent manual path (read-only check first)
supabase migration list --remote="$SUPABASE_PROJECT_REF" --password "$SUPABASE_DB_PASSWORD"
supabase db push --dry-run --remote="$SUPABASE_PROJECT_REF" --password "$SUPABASE_DB_PASSWORD"
supabase db push --remote="$SUPABASE_PROJECT_REF" --password "$SUPABASE_DB_PASSWORD" --yes
```

Verify the row immediately afterwards:

```sql
select singleton_id, canonical_url, meta_title, meta_description
from public.site_settings
where singleton_id = 1;
```

Then record the applied source in the reviewed ledger (one record, no SQL change):

1. Compute the identifiers:
   ```bash
   git hash-object supabase/migrations/20261130120000_nexora_site_settings_seo_sync.sql
   sha256sum supabase/migrations/20261130120000_nexora_site_settings_seo_sync.sql
   ```
2. Remove the entry from `docs/integrations/release-pending-migrations.json`.
3. Add to `post_export_applied_versions` in
   `docs/integrations/restored-supabase-history.json`:
   ```json
   {
     "version": "20261130120000",
     "file": "20261130120000_nexora_site_settings_seo_sync.sql",
     "name": "nexora_site_settings_seo_sync",
     "observed_at": "2026-11-30",
     "evidence": "Production workflow <run URL> listed this version in both Local and Remote.",
     "purpose": "Syncs the published /salon-os meta title and description with the reviewed SEO constants.",
     "git_blob_sha": "<git hash-object output>"
   }
   ```
4. Re-run `node scripts/verify-supabase-migration-history.mjs`,
   `node scripts/verify-whatsapp-release-plan.mjs` and
   `node scripts/verify-supabase-applied-history.mjs`.

Rollback: the change is a single content UPDATE; restore the previous `meta_title` / `meta_description`
values with another one-row UPDATE. No schema or RLS rollback is involved.

## Manual / external follow-ups

1. **Deploy and request indexing** in Google Search Console for the six URLs (and submit
   `https://nexorasalon.online/sitemap.xml`). Inspect each URL after deploy to confirm the title,
   canonical and FAQ rich-result eligibility.
2. **Apply `20261130120000_nexora_site_settings_seo_sync.sql`** to the live project (or update
   `site_settings.meta_title` / `meta_description` to the same values) so the client-side refresh on
   `/salon-os` keeps the reviewed head. Re-apply after any restore from a pre-migration backup.
3. **Rich Results Test** for `/pricing`, `/salon-os` and `/about` — FAQPage is valid, but Google only
   shows FAQ rich results for authoritative sites; the markup itself is the deliverable.
4. **Bing Webmaster Tools** — re-submit the sitemap; the existing `msvalidate.01` tag is unchanged.
5. **Google Business Profile / social profiles** are intentionally absent from `Organization` because
   no verified profile URL has been supplied. Add `sameAs` only after those profiles are confirmed.
6. If the Android app listing is published, extend `SoftwareApplication` with `downloadUrl` /
   `installUrl` for the Play Store; nothing is claimed today.
