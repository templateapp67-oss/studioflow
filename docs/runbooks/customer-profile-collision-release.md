# Customer profile collision: release and verification

## Gate and scope

**Do not apply from this PR.** The ledger lists six pending migrations, not just the two identity changes. Have the owner review the exact chain and validate it on an isolated staging project using production-like synthetic collisions. Apply only through the protected release workflow, in version order. Verify the target project and migration history independently: the ledger is recorded evidence, not a live query. `20261214100000` was edited in this branch: **if that version is already applied on the target, stop**. Do not edit applied migration history or replay it; prepare a separately reviewed forward-only migration against the actual schema instead.

The queries below are **read-only**, but some require privileged access to `auth.users`, private schemas, or migration history. Run in a trusted SQL editor with restricted output access. The detailed query returns personal data (phone numbers and Auth UUIDs); do not paste results into issues, logs, or chat. Compare controlled snapshots before/after. No SQL below calls the profile RPC: it creates or updates rows and is not read-only. Counts of shared contacts are review signals, not proof of account ownership. No automatic merge, linking, or contact deletion is authorized.

### 1. Check actual migration state before deployment

```sql
select version, name
from supabase_migrations.schema_migrations
where version in ('20261214090000', '20261214100000', '20261214110000',
                  '20261214110001', '20261215100000', '20261215202500',
                  '20261216120000')
order by version;
```

The repository expects `20261214090000` applied and both identity migrations (`20261214100000`, `20261216120000`) absent before release. Confirm all other pending versions and remote history against the reviewed ledger; stop for any drift, missing prerequisite, extra applied version, or checksum disagreement. Database history alone does not prove SQL content: compare deployed function definitions and protected release evidence to the reviewed source. Validate backup/point-in-time recovery and the restore plan before the change.

### 2. Inventory collisions before **and** after

Run the following same query before and after. It uses the target's pre-existing `normalize_phone_e164` function for its existing formats and explicitly handles `0091` to match the new function even before deployment. It includes auth phone/metadata and both profile tables. It intentionally includes unconfirmed auth and metadata contacts; the `has_verified_auth` column indicates a confirmed Auth phone, not ownership of other rows. The normalizer does not resolve all malformed numbers; null/invalid contacts are excluded and require separate review.

```sql
with contacts as (
  select p.id as customer_id, v.source, v.phone, false as verified_auth
  from public.profiles p
  cross join lateral (values ('profiles.phone',p.phone),
    ('profiles.phone_number',p.phone_number), ('profiles.whatsapp',p.whatsapp),
    ('profiles.whatsapp_number',p.whatsapp_number), ('profiles.mobile',p.mobile)) v(source,phone)
  union all
  select p.customer_id, v.source, v.phone, false
  from public.studioflow_android_profiles p
  cross join lateral (values ('android.phone',p.phone),
    ('android.whatsapp_number',p.whatsapp_number)) v(source,phone)
  union all
  select u.id, v.source, v.phone, v.is_verified
  from auth.users u
  cross join lateral (values ('auth.phone',u.phone,u.phone_confirmed_at is not null),
    ('metadata.phone',u.raw_user_meta_data->>'phone',false),
    ('metadata.phone_number',u.raw_user_meta_data->>'phone_number',false),
    ('metadata.whatsapp_number',u.raw_user_meta_data->>'whatsapp_number',false)) v(source,phone,is_verified)
), normalized as (
  select customer_id, source, verified_auth,
    case when left(btrim(coalesce(phone,'')),1) <> '+'
              and regexp_replace(coalesce(phone,''),'[^0-9]','','g') ~ '^0091[6-9][0-9]{9}$'
         then '+' || substr(regexp_replace(phone,'[^0-9]','','g'),3)
         else studioflow_android_private.normalize_phone_e164(phone) end as phone_e164
  from contacts
)
select phone_e164, count(distinct customer_id) as distinct_accounts,
       array_agg(distinct customer_id order by customer_id) as account_ids,
       array_agg(distinct source order by source) as sources,
       bool_or(verified_auth) as has_verified_auth
from normalized
where phone_e164 is not null
group by phone_e164
having count(distinct customer_id) > 1
order by distinct_accounts desc, phone_e164;
```

Review differences with the identity/security owner. `profiles.mobile` is included as an audit signal, though not every existing collision guard checks it; country handling here follows the contact guard and differs from the Indian-only claim normalizer. Collision counts need not become zero after the migrations. Do not treat a matching number as authorization. Preserve the pre-release report securely for comparison.

### 3. Post-deployment checks

Run step 1 again; both identity versions and all other reviewed, earlier versions should be present. Then, as a privileged reviewer:

```sql
-- Status counts and quarantined profiles without an attached claim.
select phone_identity_status, count(*) as profiles,
       count(*) filter (where phone_identity_conflict_count > 0) as reporting_conflicts
from public.studioflow_android_profiles
group by phone_identity_status order by phone_identity_status;

select count(*) as blank_contact_profiles_pending_review
from public.studioflow_android_profiles
where phone_identity_status = 'ambiguous'
  and coalesce(phone, '') = '' and coalesce(whatsapp_number, '') = '';

-- Verified auth phone must be authoritative for each stored verified value.
select count(*) as mismatches
from public.studioflow_android_profiles p
left join auth.users u on u.id = p.customer_id
where p.verified_phone_e164 is not null
  and (u.id is null or u.phone_confirmed_at is null
       or p.verified_phone_e164 is distinct from studioflow_android_private.normalize_phone_e164(u.phone));

-- Confirm security posture and private claims isolation; inspect any unexpected grants/policies.
select n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where (n.nspname,c.relname) in (('public','studioflow_android_profiles'),
  ('studioflow_android_private','customer_phone_contact_claims'));
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where (schemaname,tablename) in (('public','studioflow_android_profiles'),
  ('studioflow_android_private','customer_phone_contact_claims'))
order by schemaname, tablename, policyname;
select has_table_privilege('anon','studioflow_android_private.customer_phone_contact_claims','SELECT') as anon_can_read_claims,
       has_table_privilege('authenticated','studioflow_android_private.customer_phone_contact_claims','SELECT') as authenticated_can_read_claims,
       has_function_privilege('anon','public.studioflow_android_profile()','EXECUTE') as anon_can_call_profile,
       has_function_privilege('authenticated','public.studioflow_android_profile()','EXECUTE') as authenticated_can_call_profile;
```

The mismatch count should be zero; unexpected nonzero values require review, as do unexpected permissions. The three `anon_can_read_claims`, `authenticated_can_read_claims`, and `anon_can_call_profile` values must be false; `authenticated_can_call_profile` should be true. Also compare policies and ACLs to the approved baseline; these queries do not prove end-to-end isolation or test all grants. Status/counts are review indicators, not an exhaustive inventory: claims currently include Android profile contact fields and verified Auth phone, while step 2 covers additional sources. A quarantined blank-contact profile retains an ambiguity marker across unrelated Auth updates; review or an appropriate contact change is required to resolve it.

### 4. If a check fails

Stop the rollout, retain sanitized error and migration-version evidence, and alert the owner. Each SQL migration has its own transaction; failure during one should roll back that migration, **not previously committed migrations**. Check actual history and schema after failure; do not assume an entire multi-migration release was atomic. Do not disable guards/RLS, manually delete claims, force migration history, merge accounts, or rerun blindly. If already committed, prefer a reviewed, tested forward-fix and/or roll back the frontend release. Database point-in-time restore can discard unrelated subsequent writes: use it only after incident-owner approval and a separately rehearsed recovery plan. Validate recovery in staging first. Keep disputed identities and booking ownership unchanged until a documented support review.
