-- =============================================================================
-- NEXORA SALONOS — site_settings SEO sync
-- =============================================================================
-- The `/salon-os` landing page re-applies its document head from the published
-- `site_settings` row after hydration. The seeded row still carried the legacy
-- 78-character title, so a visitor (and any crawler that executes JavaScript)
-- would see the old metadata replace the reviewed 51-character title written by
-- the build.
--
-- This migration aligns the published row with the canonical constants in
-- `src/lib/nexoraLandingContent.ts` (NEXORA_LANDING_SEO) — the same values the
-- prerenderer writes and `scripts/verify-nexora-public-seo.mjs` asserts:
--   title:       51 characters
--   description: 145 characters
--
-- Idempotent: a plain UPDATE of one deterministic row; re-running it is a no-op.
-- No schema change, no RLS change, no other column touched.
-- =============================================================================

update public.site_settings
set
  canonical_url = 'https://nexorasalon.online/salon-os',
  meta_title = 'Salon Management Software & POS for Salons | NEXORA',
  meta_description = 'Manage salon appointments, customers, staff, POS billing, inventory and WhatsApp updates with NEXORA SalonOS, built for salons and spas in India.',
  updated_at = now()
where singleton_id = 1;

-- The singleton row is created by 20261107070729_nexora_salon_landing_seed.sql.
-- Fail loudly rather than leave an environment silently serving the legacy head.
do $$
begin
  if not exists (select 1 from public.site_settings where singleton_id = 1) then
    raise exception 'site_settings singleton row (singleton_id = 1) is missing; apply the NEXORA landing seed before this migration';
  end if;
end
$$;
