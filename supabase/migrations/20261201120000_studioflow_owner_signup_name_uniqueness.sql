begin;

-- Prevent writes between seeding the existing claims and installing the trigger.
lock table public.profiles in share row exclusive mode;

create function studioflow_private.owner_signup_name_key(p_name text)
returns bytea language sql immutable strict set search_path = ''
as $$
  select pg_catalog.sha256(pg_catalog.convert_to(
    nullif(pg_catalog.lower(pg_catalog.btrim(pg_catalog.regexp_replace(p_name, '[[:space:]]+', ' ', 'g'))), ''),
    'UTF8'
  ));
$$;

create table studioflow_private.owner_signup_name_claims (
  field text not null check (field in ('full_name', 'salon_name')),
  name_key bytea not null,
  profile_count bigint not null check (profile_count >= 0),
  primary key (field, name_key)
);

alter table studioflow_private.owner_signup_name_claims enable row level security;
revoke all on studioflow_private.owner_signup_name_claims from public, anon, authenticated;
revoke all on function studioflow_private.owner_signup_name_key(text) from public, anon, authenticated;

-- A profile with a salon name is an owner profile. Preserve any historical
-- collisions while reserving their normalized names against new claims.
insert into studioflow_private.owner_signup_name_claims (field, name_key, profile_count)
select names.field, names.name_key, count(*)
from public.profiles p
cross join lateral (values
  ('full_name', studioflow_private.owner_signup_name_key(p.full_name)),
  ('salon_name', studioflow_private.owner_signup_name_key(p.salon_name))
) names(field, name_key)
where studioflow_private.owner_signup_name_key(p.salon_name) is not null
  and names.name_key is not null
group by names.field, names.name_key;

create function studioflow_private.sync_owner_signup_name_claims()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  old_full bytea;
  old_salon bytea;
  new_full bytea;
  new_salon bytea;
  change record;
  remaining bigint;
begin
  if tg_op <> 'INSERT' then
    old_salon := studioflow_private.owner_signup_name_key(old.salon_name);
    if old_salon is not null then
      old_full := studioflow_private.owner_signup_name_key(old.full_name);
    end if;
  end if;

  if tg_op <> 'DELETE' then
    new_salon := studioflow_private.owner_signup_name_key(new.salon_name);
    if new_salon is not null then
      new_full := studioflow_private.owner_signup_name_key(new.full_name);
    end if;
  end if;

  for change in
    select * from (values
      ('full_name', old_full, new_full),
      ('salon_name', old_salon, new_salon)
    ) names(field, old_key, new_key)
    where names.old_key is distinct from names.new_key
  loop
    if change.new_key is not null then
      insert into studioflow_private.owner_signup_name_claims (field, name_key, profile_count)
      values (change.field, change.new_key, 1)
      on conflict (field, name_key) do nothing;
      if not found then
        raise exception using
          errcode = '23505',
          message = 'studioflow_owner_signup_' || change.field || '_taken',
          constraint = 'owner_signup_name_claims_pkey';
      end if;
    end if;

    if change.old_key is not null then
      update studioflow_private.owner_signup_name_claims c
      set profile_count = c.profile_count - 1
      where c.field = change.field and c.name_key = change.old_key
      returning c.profile_count into remaining;

      if remaining = 0 then
        delete from studioflow_private.owner_signup_name_claims c
        where c.field = change.field and c.name_key = change.old_key;
      end if;
    end if;
  end loop;

  return null;
end;
$$;

revoke all on function studioflow_private.sync_owner_signup_name_claims() from public, anon, authenticated;

-- AFTER means skipped inserts and upserts only claim the final stored values.
create trigger studioflow_sync_owner_signup_name_claims
after insert or update of full_name, salon_name or delete on public.profiles
for each row execute function studioflow_private.sync_owner_signup_name_claims();

create function public.studioflow_owner_signup_name_availability(p_full_name text, p_salon_name text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with candidate as (
    select
      case when length(p_full_name) <= 150 then studioflow_private.owner_signup_name_key(p_full_name) end as full_key,
      case when length(p_salon_name) <= 150 then studioflow_private.owner_signup_name_key(p_salon_name) end as salon_key
  ),
  current_owner as (
    select studioflow_private.owner_signup_name_key(p.full_name) as full_key,
           studioflow_private.owner_signup_name_key(p.salon_name) as salon_key
    from public.profiles p
    where p.id = auth.uid()
      and studioflow_private.owner_signup_name_key(p.salon_name) is not null
  )
  select pg_catalog.jsonb_build_object(
    'full_name_taken', exists (
      select 1 from studioflow_private.owner_signup_name_claims c
      where c.field = 'full_name' and c.name_key = candidate.full_key
        and candidate.full_key is distinct from (select full_key from current_owner)
    ),
    'salon_name_taken', exists (
      select 1 from studioflow_private.owner_signup_name_claims c
      where c.field = 'salon_name' and c.name_key = candidate.salon_key
        and candidate.salon_key is distinct from (select salon_key from current_owner)
    )
  )
  from candidate;
$$;

revoke all on function public.studioflow_owner_signup_name_availability(text, text) from public;
grant execute on function public.studioflow_owner_signup_name_availability(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
