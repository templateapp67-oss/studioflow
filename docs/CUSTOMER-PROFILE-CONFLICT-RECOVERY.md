# Customer profile conflict recovery

## Production finding (2026-12-17)

The affected deep link identifies an existing confirmed booking. The booking belongs to an existing Auth user and both the shared profile and customer profile rows exist. The same customer ID is present in the legacy `studioflow_android_private.phone_identity_conflicts` inventory. The normalized phone/WhatsApp values are legitimately shared by multiple historical account records; the phone values are contact data, not proof that the accounts belong to one person.

Production Postgres logs contain repeated occurrences of the exact conflict exception. The live trigger definitions still use the pre-allowance versions of:
- `studioflow_android_private.guard_customer_contact_identity()`
- `studioflow_android_private.guard_shared_profile_contact_identity()`

The production migration ledger currently ends at `20261214090000 unified_customer_auth_identity`. The repository contains, but production has not recorded, `20261214100000_customer_unified_identity.sql` and `20261217100500_allow_legacy_customer_contact_profile_hydration.sql`. Apply pending migrations only through the normal reviewed release process and in version order; do not manually edit the migration ledger.


## Confirmed field mapping from the supplied booking (read-only, 2026-12-17)

For booking `be2ceff9-25bd-445f-bbfe-6477202d38b3`, the Auth phone is not verified (`phone_confirmed_at IS NULL`). A source-by-source normalized lookup matched two pre-inventoried legacy contact groups to this same Auth/customer ID:

| Masked ending | Inventory size | Auth-verified phones in that inventory | Target account fields matching |
|---|---:|---:|---|
| `83` | 5 IDs | 0 | customer WhatsApp; shared profile phone, phone_number and whatsapp_number |
| `55` | 13 IDs | 0 | customer phone; shared profile WhatsApp; Auth metadata phone and phone_number |

The groups are separate exact normalized contacts; the ID counts must not be added as if they represented unique people across both groups. The stored metadata/profile fields are not proof of phone ownership. The production profile RPC explicitly prefers the Auth-confirmed phone only when `phone_confirmed_at` is present; otherwise it can hydrate contact fields from the shared profile and metadata. The live production triggers were still the pre-inventory-exception versions, which explains why those existing values blocked the profile upsert.

The narrow legacy exception in `20261217100500_allow_legacy_customer_contact_profile_hydration.sql` is designed for this exact case: same normalized contact plus same pre-inventoried Auth/customer ID. It does not create an Auth phone claim or mark the phone verified. The new UI fallback is independent: it allows only the signed-in user's existing, RLS-authorized bookings to render while profile hydration is unresolved.

## Recovery behavior

- The Customer App identifies this specific PostgreSQL `23505` phone/WhatsApp conflict separately from unrelated duplicate-key errors.
- The bookings tab remains available when profile hydration fails or a new Google OAuth customer still needs profile completion. The bookings query continues to filter by the current `auth.uid()`; the booking UUID remains only a navigation hint. Profile completion remains available from the Profile tab.
- `CustomerAppointments` resolves a requested booking only from the signed-in customer's already-authorized booking rows. A booking owned by another Auth UID is not exposed.
- The UI offers retry and sign-out/switch-account recovery instead of hiding the booking list behind a full-screen profile error.
- No automatic account merge, customer reassignment, phone transfer, or authentication identity mutation is performed.
- The conflict inventory is service-role-only and has RLS enabled.

## Normalization and identity rules

The existing database normalizer already maps Indian 10-digit national numbers and their `+91` E.164 equivalents to the same canonical form. The detected production collisions are normalized legacy collisions, not an argument to weaken canonical matching.

Only a Supabase Auth-confirmed phone belonging to the exact Auth UID is an authenticated phone identity. A profile phone or WhatsApp value remains contact data until separately verified. Legacy conflict exceptions are scoped to the exact number and Auth/customer ID already recorded in the inventory; new Auth IDs cannot borrow the exception.

## Read-only production verification SQL

Replace the booking UUID only when checking another appointment. These statements contain SELECTs only.

### 1. Confirm booking and linked profile rows

```sql
with target as (
  select id, customer_id, status, starts_at
  from public.studioflow_bookings
  where id = 'be2ceff9-25bd-445f-bbfe-6477202d38b3'::uuid
)
select
  t.id as booking_id,
  t.status,
  t.starts_at,
  t.customer_id,
  (u.id is not null) as auth_user_exists,
  (p.id is not null) as shared_profile_exists,
  (ap.customer_id is not null) as customer_profile_exists,
  (u.phone_confirmed_at is not null) as auth_phone_verified,
  to_jsonb(ap)->>'phone_identity_status' as phone_identity_status,
  to_jsonb(ap)->>'phone_identity_conflict_count' as phone_identity_conflict_count
from target t
left join auth.users u on u.id = t.customer_id
left join public.profiles p on p.id = t.customer_id
left join public.studioflow_android_profiles ap on ap.customer_id = t.customer_id;
```

### 2. Find normalized duplicate contacts without displaying full numbers or account IDs

```sql
with target as (
  select customer_id
  from public.studioflow_bookings
  where id = 'be2ceff9-25bd-445f-bbfe-6477202d38b3'::uuid
),
contacts as (
  select p.id as account_id, 'profiles.phone'::text as source, p.phone as raw
  from public.profiles p
  union all select p.id, 'profiles.phone_number', p.phone_number from public.profiles p
  union all select p.id, 'profiles.whatsapp', p.whatsapp from public.profiles p
  union all select p.id, 'profiles.whatsapp_number', p.whatsapp_number from public.profiles p
  union all select ap.customer_id, 'customer.phone', ap.phone from public.studioflow_android_profiles ap
  union all select ap.customer_id, 'customer.whatsapp_number', ap.whatsapp_number from public.studioflow_android_profiles ap
  union all select u.id, 'auth.phone', u.phone from auth.users u
  union all select u.id, 'auth.metadata.phone', u.raw_user_meta_data->>'phone' from auth.users u
  union all select u.id, 'auth.metadata.phone_number', u.raw_user_meta_data->>'phone_number' from auth.users u
  union all select u.id, 'auth.metadata.whatsapp_number', u.raw_user_meta_data->>'whatsapp_number' from auth.users u
),
normalized as (
  select account_id, source,
         studioflow_android_private.normalize_phone_e164(raw) as phone_e164
  from contacts
  where nullif(btrim(raw), '') is not null
),
target_numbers as (
  select distinct n.phone_e164
  from normalized n join target t on t.customer_id = n.account_id
  where n.phone_e164 is not null
)
select
  right(n.phone_e164, 2) as masked_last_two_digits,
  count(distinct n.account_id) as account_count,
  array_agg(distinct n.source order by n.source) as stored_sources
from normalized n
join target_numbers t on t.phone_e164 = n.phone_e164
group by right(n.phone_e164, 2)
order by account_count desc;
```

### 3. Check whether the target Auth UID and exact contacts were inventoried as legacy conflicts

```sql
with target as (
  select customer_id
  from public.studioflow_bookings
  where id = 'be2ceff9-25bd-445f-bbfe-6477202d38b3'::uuid
)
select
  right(c.phone_e164, 2) as masked_last_two_digits,
  cardinality(c.customer_ids) as inventoried_account_count,
  c.sources,
  c.detected_at,
  (t.customer_id = any(c.customer_ids)) as booking_customer_is_in_inventory
from studioflow_android_private.phone_identity_conflicts c
cross join target t
where t.customer_id = any(c.customer_ids)
order by c.detected_at desc;
```

### 4. Inspect live identity triggers and RLS policies

```sql
select
  event_object_schema,
  event_object_table,
  trigger_name,
  action_timing,
  event_manipulation,
  action_statement
from information_schema.triggers
where trigger_name in (
  'studioflow_guard_customer_contact_insert',
  'studioflow_guard_customer_contact_update',
  'studioflow_guard_shared_contact_insert',
  'studioflow_guard_shared_contact_update'
)
order by event_object_schema, event_object_table, trigger_name;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where (schemaname = 'public' and tablename in
       ('profiles', 'studioflow_android_profiles', 'studioflow_bookings'))
   or (schemaname = 'studioflow_android_private'
       and tablename = 'phone_identity_conflicts')
order by schemaname, tablename, policyname;
```

### 5. Verify canonical Indian phone normalization

```sql
select
  studioflow_android_private.normalize_phone_e164('9876543210') as national_10_digit,
  studioflow_android_private.normalize_phone_e164('+91 98765 43210') as spaced_e164,
  studioflow_android_private.normalize_phone_e164('919876543210') as country_code_without_plus;
```

### 6. Verify private inventory access controls

```sql
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  has_table_privilege('anon', c.oid, 'select') as anon_select_privilege,
  has_table_privilege('authenticated', c.oid, 'select') as authenticated_select_privilege,
  has_table_privilege('service_role', c.oid, 'select') as service_role_select_privilege
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'studioflow_android_private'
  and c.relname = 'phone_identity_conflicts';
```

## Verification

Run:
```bash
node scripts/verify-customer-profile-conflict-recovery.mjs
node scripts/verify-unified-customer-identity.mjs
```

The GitHub PR CI remains the authoritative TypeScript/build/regression verification. Production migration application and final live UI verification are release steps, not performed by this PR.
