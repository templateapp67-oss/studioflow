# PR 385 read-only staging verification

Run these SELECT-only statements against the intended staging project as an authorized database administrator, before and again after any separately approved staging migration. Do not apply a migration from this checklist. Compare the snapshots; stop for missing prerequisites, unexplained history, changed policy/grant boundaries, or ambiguous identity data. Counts are not evidence that two accounts can be merged. Never paste customer data into an issue or log.

## 1. Migration history and prerequisites

```sql
select version, name, coalesce(array_length(statements, 1), 0) as statement_count
from supabase_migrations.schema_migrations
where version in (
  '20261214090000', '20261214100000', '20261217110000',
  '20261217120000', '20261217130000', '20261217140000',
  '20261218135529', '20261218135545', '20261218135546',
  '20261218135547', '20261222100000'
)
order by version;
```

Compare each row against the local files and the reviewed release ledgers, including `docs/integrations/observed-production-migration-applications.json`; a row proves version history only, not identical SQL or complete schema parity. The release ledger lists `20261222100000` pending; the four `2026121711…`–`2026121714…` versions have separate production history observations, which must not be assumed to describe staging. Do not edit or reapply an already-applied migration. Snapshot the target and obtain owner review and exact-chain staging validation before a separate deployment decision.

## 2. Catalog and RLS boundaries

```sql
select n.nspname as schema_name, c.relname as table_name, c.relrowsecurity, c.relforcerowsecurity
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where (n.nspname = 'public' and c.relname in ('profiles', 'studioflow_android_profiles', 'studioflow_bookings'))
   or (n.nspname = 'studioflow_android_private' and c.relname in ('customer_phone_contact_claims', 'phone_identity_conflicts'))
order by 1, 2;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where (schemaname = 'public' and tablename in ('profiles', 'studioflow_android_profiles', 'studioflow_bookings'))
   or (schemaname = 'studioflow_android_private' and tablename in ('customer_phone_contact_claims', 'phone_identity_conflicts'))
order by 1, 2, 3;

select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef, p.proconfig, p.proacl
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where (n.nspname = 'public' and p.proname = 'studioflow_android_profile')
   or (n.nspname = 'studioflow_android_private' and p.proname in
      ('normalize_phone_e164', 'refresh_customer_phone_claims', 'sync_customer_identity'))
order by 1, 2, 3;
```

These catalog checks do not prove runtime RLS. In staging, separately sign in as two distinct test customers: each may read only their own profile and bookings; anonymous users may not read them; neither customer may read private claims/conflict inventory. Do not bypass RLS or use a privileged service role for this manual access test.

## 3. Normalized contact ambiguity

First confirm `studioflow_android_private.normalize_phone_e164(text)` exists using query 2. The following aggregate exposes no account IDs or full contact values. It checks customer profile phone and WhatsApp, not all Auth and shared-profile guard sources; run the source-by-source SELECTs in `docs/CUSTOMER-CONTACT-CONFLICT-RECOVERY.md` as well.

```sql
with contacts as (
  select customer_id, studioflow_android_private.normalize_phone_e164(phone) as phone_e164
  from public.studioflow_android_profiles
  union all
  select customer_id, studioflow_android_private.normalize_phone_e164(whatsapp_number)
  from public.studioflow_android_profiles
), duplicates as (
  select phone_e164, count(distinct customer_id) as account_count
  from contacts where phone_e164 is not null
  group by phone_e164 having count(distinct customer_id) > 1
)
select count(*) as ambiguous_contact_groups,
       coalesce(sum(account_count), 0) as account_contact_pairs
from duplicates;
```

For an authorized, targeted investigation use the parameterized SELECTs and inventory/trigger queries in `docs/CUSTOMER-CONTACT-CONFLICT-RECOVERY.md` and `docs/CUSTOMER-PROFILE-CONFLICT-RECOVERY.md`. Do not resolve collisions by merging accounts or moving bookings.

## 4. Manual staging QA before merge

- Open a validated salon Home link; verify the expected salon, and reject external, duplicate, or malformed `site` hints.
- Open a booking deep link while signed out; sign in or complete password recovery, then confirm the same booking ID is retained and only the authenticated owner's record is shown. Repeat with a different user and a missing/invalid booking ID.
- Exercise verified and unverified phone profiles, shared-phone and WhatsApp collisions, missing profile fields, saved-field preservation, retry/sign-out, and non-contact edits. Confirm no account is silently merged.
- Refresh an existing session token and confirm the customer profile reloads. Test expired sessions and MFA recovery without losing navigation context.
- Exercise anonymous and two-user RLS checks above, including private-claims denial. Verify Cloudflare exact-commit health and the built customer route in a browser on desktop and mobile.
- Review migration ordering, backups, restoration procedure, approvals and exact-SHA CI. For an applied migration use a separately reviewed forward-only corrective migration; do not modify history or automatically repair/revert it. Production requires a fresh read-only preflight and separate approval.
