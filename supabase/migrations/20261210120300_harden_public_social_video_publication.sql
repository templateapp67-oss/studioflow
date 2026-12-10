begin;
CREATE OR REPLACE FUNCTION public.get_salon_social_videos(p_slug text)
 RETURNS SETOF salon_social_videos
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select v.*
  from public.salon_social_videos v
  join public.studioflow_websites w on w.owner_id = v.salon_id
  where w.slug = p_slug
    and w.published_at is not null
    and w.published_at <= now()
    and v.is_active
  order by v.sort_order asc, v.created_at asc;
$function$;

commit;
