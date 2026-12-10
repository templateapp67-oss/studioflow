# Phase 01 route and module map (source inspection)
Base 043c2d4aa5b62782969a4214b69aaa7cbd4fb642. Role is expected entry intent, not verified authorization.
- Public: /, /about, /salon-os, /why-nexora, /pricing, /privacy, /salon-onboarding, /salon-growth, /growth-partner-rewards, /partner-rewards — AppRouter.tsx, marketing components, prerender-public.tsx; existing SEO and browser scripts.
- Auth: /login, /sign-in, /sign-up, /signup — authRoutes.ts, App.tsx, AuthPage; Supabase Auth, OTP, Resend; verify-render-auth-alias.mjs, verify-google-oauth.mjs; live NOT RUN.
- Staff: /staff, /staff/login, /staff/accept — staffRoutes.ts, AppRouter.tsx; session/invite, staff permissions; manual attendance integration pending #139.
- Customer: /customer-app, /?app=1 — CustomerAppRoute, shared booking RPCs; isolated browser PASS.
- Owner/admin: /owner/security-center, /admin/security-center, /admin/demo-leads, legacy query module routes — AppRouter/App, security role gates; actual role journey coverage incomplete.
- Templates: hair_salon, barber, beauty_parlour, nail_studio, unisex_salon, mens_hair_studio, hair_spa, skincare_clinic, makeup_studio, bridal_lounge, hair_coloring, massage_wellness, tattoo_studio, lash_brow, ayurvedic_spa, aurelia_beauty_parlour — nexoraTemplateCatalogue.ts; browser fixture PASS 16/16.
- Express: server.ts health, client-error, aarti config/tools, security-center, demo leads, onboarding copy, AI generation/recommendations, email status/booking email, staff invite, recovery codes, sitemap; roles vary and handler enforcement requires individual review.
- Edge functions: see source inventory; supabase/config.toml gateway JWT settings do not establish handler authorization. Audit signatures, service role, RPC grants individually.
- Providers: Supabase, Render, Resend, Meta WhatsApp, Razorpay, Tawk; offline contracts only; actual provider delivery/capture and deployed configuration unverified.
- Monitoring: api/client-error.ts, server/safeLogger.ts, supabase/functions/_shared/safeLogger.ts; runtime operational evidence outstanding.
