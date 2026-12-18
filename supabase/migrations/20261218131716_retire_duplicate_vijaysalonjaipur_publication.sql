-- Production SQL archived unchanged in supabase/reconciled-migrations.
-- Permit isolated replay without production tenant rows; retain the identity guard when the retired slug exists.
DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM public.studioflow_websites WHERE slug='vijaysalonjaipur') AND (NOT EXISTS (SELECT 1 FROM public.studioflow_websites WHERE slug='vijaysalonjaipur' AND content->'profile'->>'businessName'='Star Salon') OR NOT EXISTS (SELECT 1 FROM public.public_salon_websites WHERE slug='vijaysalojaipur' AND content->'profile'->>'businessName'='NEXORA SALON')) THEN
    RAISE EXCEPTION 'Retirement identity check failed';
  END IF;
END;
$guard$;
CREATE OR REPLACE FUNCTION studioflow_private.keep_retired_vijaysalonjaipur_unpublished()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
BEGIN
  IF NEW.slug = 'vijaysalonjaipur' THEN
    NEW.published_at := '9999-12-31 00:00:00+00'::timestamptz;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION studioflow_private.keep_retired_vijaysalonjaipur_unpublished() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER studioflow_keep_retired_vijaysalonjaipur_unpublished
BEFORE INSERT OR UPDATE OF slug, published_at ON public.studioflow_websites
FOR EACH ROW WHEN (NEW.slug = 'vijaysalonjaipur')
EXECUTE FUNCTION studioflow_private.keep_retired_vijaysalonjaipur_unpublished();
UPDATE public.studioflow_websites SET published_at = now() WHERE slug='vijaysalonjaipur';
DO $verify$
BEGIN
  IF EXISTS (SELECT 1 FROM public.public_salon_websites WHERE slug='vijaysalonjaipur') OR (EXISTS (SELECT 1 FROM public.studioflow_websites WHERE slug='vijaysalonjaipur') AND NOT EXISTS (SELECT 1 FROM public.public_salon_websites WHERE slug='vijaysalojaipur')) THEN
    RAISE EXCEPTION 'Retirement verification failed';
  END IF;
END;
$verify$;
