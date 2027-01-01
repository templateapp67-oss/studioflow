# NEXORA shared search implementation

This is a follow-up to PR #417, not a change to the release gate or its 17-section implementation record. The search patch is stacked on the current website-enhancement branch. No production configuration, database, auth, payment, billing, commission or voice workflow changes.

| Scope | Components | Implementation / verification status |
| --- | --- | --- |
| Public navigation | DeployPlatformHeaderLaneway, SiteHeader, FAQ header, SearchExpand, PublicSearch | TESTED — desktop/tablet/mobile route and keyboard checks on the initial search revision; final integrated CI required. |
| Public knowledge and catalogue | publicSearchIndex, NexoraWebsiteFaqPage, NexoraTemplateLibrary, NexoraAboutContent | TESTED — common matcher, public destinations, 16 template entries and 54 main FAQ entries; AI tools and About FAQ indexed from published sources. |
| Customer experience | CustomerApp, Home, HomeSearch, exploreFilters, LocationDialog, Salon, Favorites, Appointments, BookingFlow, TemplateDemoSalon, BookingModal | IMPLEMENTED — existing catalog, service/staff, booking and saved-salon selection paths retained. Browser booking verification required on final revision. |
| Owner experience | OwnerWorkspace, OwnerPosPanel, SalonCRM, OwnerCustomerContacts, ServiceManagement, TeamManagement, LoyaltyManagement, OwnerBookingInvoicesPanel, OwnerExpensesPanel, BranchManagementPanel, BookingNotificationInbox | IMPLEMENTED — matches authorized loaded rows; navigation uses existing role-filtered tools; invoice search covers current loaded page only. |
| Published salon templates | KeshKraftWebsite, DermaCure ServicesSection, PrismChromaWebsite, VedaSections, shared BookingModal | IMPLEMENTED — existing searchable template content and common booking selectors. Templates without large lists or search controls keep their original design. |
| External products | B2B marketplace, job portal, Growth Partner Network | BLOCKED for internal inventory/jobs/partner search: this repository contains marketing pages and links, not the independent external portals' source/data APIs. Public navigation points to their existing landing pages. |

Shared files: `src/lib/search.ts`, `src/lib/publicSearchIndex.ts`, `src/components/search/{Search,PublicSearch}.tsx`, `src/components/search/search.css`. No new package. Search inputs remain local, public index is loaded on demand, no search query telemetry or backend calls were added. English and selected Hindi/Hinglish aliases; one-edit public label suggestions only. Numeric search normalizes formatting; no fuzzy customer phone/ID suggestions. Search does not broaden data access or calculate or modify bookings, payments, totals or commission.

## Test evidence and continuation
- `node scripts/verify-nexora-search.mjs`: passed after integrating current PR #417 snapshot. Covers normalization, aliases, phone formatting, typo and no-match behavior, 16 template and 54 FAQ destinations, AI tool entries, safe public links.
- Earlier local search revision: typecheck, production build, 12 targeted verification scripts (site header, templates, salon landing, privacy consent, pricing, owner modules, Phase 03, PRD, multi-service booking, specialist, owner POS, customer booking step 2) passed.
- Earlier local search revision: Chromium design audit passed 48 page/viewport combinations and 16 additional shared-search combinations with no unexpected console exceptions or missing local asset requests.
- Extended existing browser tests in `scripts/verify-nexora-design-browser.mjs` and `scripts/verify-booking-preview-browser.mjs`; final exact revision results are required in PR CI. No live payments, production credentials or database writes used in local tests.
- Final gate: review remote checks for this exact stacked PR head before marking VERIFIED. External portals need their own repository access and authorization. This document does not mark the 17 original website PRD sections complete anew.
