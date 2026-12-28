# Customer phone/WhatsApp conflict recovery

## Root cause

- `src/components/CustomerApp.tsx` previously replaced the entire Customer App for a recognized phone/WhatsApp conflict while `tab !== 'bookings'`. The message was presented as a profile-load failure with only sign-out and retry actions.
- `src/components/customer/useCustomerProfile.ts` classified a broad `23505` containing words such as phone, WhatsApp or contact as an identity conflict. That could mislabel unrelated uniqueness errors.
- `studioflow_android_private.profile()` in `supabase/migrations/20261214090000_unified_customer_auth_identity.sql` is not a pure read: its final `INSERT .. ON CONFLICT DO UPDATE` hydrates `studioflow_android_profiles`. The BEFORE contact guards from that migration and `20261218135542_allow_legacy_customer_contact_profile_hydration.sql` can reject a changed contact during this read/hydration flow.
- `studioflow_android_private.update_customer_details()` in `supabase/migrations/20261017105841_customer_account_settings.sql` called `profile()` before it wrote the submitted details, so an unrelated profile edit could also run the contact hydration path first.
- The legacy conflict inventory includes phone/WhatsApp contact fields from `public.profiles`, `public.studioflow_android_profiles` and `auth.users.raw_user_meta_data`. Those values may be unverified or stale and are not proof that the users are the same person. The guards deliberately fail closed for a newly claimed/changed number, but the UI must not turn that into a loss of access to the current Auth user's own data.

## Implemented recovery

- On the explicit known contact-guard error only, the client reads `studioflow_android_profiles` by the current session UID. The existing `mobile_profiles_own` RLS policy still enforces `customer_id = auth.uid()`. The conflict inventory and other accounts are never queried from the browser.
- A contact warning is displayed inside the Profile page. It offers the normal profile editor and the configured NEXORA Help Center. It does not expose another account's email, phone, UUID or sign-in method.
- Name/date-of-birth writes are separate from contact-claim changes. They can persist even when a newly requested phone/WhatsApp value is rejected. The UI reports this partial-save outcome.
- The identity-refresh trigger now runs for contact changes, not for name/DOB/avatar-only edits. Those non-contact fields remain synchronized through the existing delta-aware profile sync trigger.
- SQL and TypeScript now canonicalize the same Indian phone spellings, including 10 digits, domestic leading zero, 91 country prefix and 0091 international dialing prefix.
- The existing Auth UID, RLS and verified-phone guards remain in place. There is no cross-UID account merge, phone transfer, or automatic account selection.

## Known limits / gap audit

1. `phone_identity_conflicts` is private to service-role review. Do not grant browser access to it. The safe UI cannot name another account, and it should not attempt to infer ownership from contact values.
2. `customer_phone_contact_claims` is a derived customer-only inventory of phone, WhatsApp and verified Auth phone claims. Legacy contacts in `public.profiles` and Auth metadata are also checked by the contact guards, so the customer-only count is not a complete projection of every guard source.
3. The original inventory has no role filter; it can include shared-project profiles/Auth metadata outside the Customer App role. A future data-quality review should distinguish customer, salon-owner and other product identities without silently weakening verified-phone uniqueness.
4. Walk-in/CRM booking rows are not queried directly by these identity guards. They affect this conflict check only if another process copied a walk-in number into one of the checked Auth/profile tables.
5. Legacy records are not auto-deleted or reassigned. A support reviewer must verify ownership before any manual correction. OTP verification must remain attached to the same Auth UID.
6. RLS still needs runtime verification against the actual staging project: authenticated can select only its own `studioflow_android_profiles` row; anon cannot read it; authenticated cannot select the private conflict inventory or claims table.
7. This PR does not apply its migration to staging or production. Apply only after owner review and normal migration-chain validation.

## Read-only Supabase investigation SQL

Replace `YOUR_AUTH_UID` with the user UUID from Authentication → Users. Run as an authorized project administrator in the SQL Editor. These statements are SELECT-only.

### 1. Find all stored phone/WhatsApp values on the target Auth UID and all matching rows

```sql
with target_user as (
  select id, email
  from auth.users
  where id = 'YOUR_AUTH_UID'::uuid
),
target_numbers as (
  select distinct studioflow_android_private.normalize_phone_e164(v.raw_value) as phone_e164
  from target_user t
  join auth.users u on u.id = t.id
  cross join lateral (values
    (u.phone),
    (u.raw_user_meta_data ->> 'phone'),
    (u.raw_user_meta_data ->> 'phone_number'),
    (u.raw_user_meta_data ->> 'whatsapp_number')
  ) v(raw_value)
  union
  select distinct studioflow_android_private.normalize_phone_e164(v.raw_value)
  from target_user t
  join public.profiles p on p.id = t.id
  cross join lateral (values
    (p.phone),
    (p.phone_number),
    (p.whatsapp),
    (p.whatsapp_number),
    (p.verified_phone_e164),
    (p.mobile)
  ) v(raw_value)
  union
  select distinct studioflow_android_private.normalize_phone_e164(v.raw_value)
  from target_user t
  join public.studioflow_android_profiles ap on ap.customer_id = t.id
  cross join lateral (values
    (ap.phone),
    (ap.whatsapp_number),
    (ap.verified_phone_e164)
  ) v(raw_value)
),
normalized_target as (
  select distinct phone_e164
  from target_numbers
  where phone_e164 is not null
),
all_contacts as (
  select u.id as account_uid, u.email, u.raw_user_meta_data ->> 'role' as auth_role,
         u.phone_confirmed_at, v.source, v.raw_value
  from auth.users u
  cross join lateral (values
    ('auth.users.phone', u.phone),
    ('auth.users.metadata.phone', u.raw_user_meta_data ->> 'phone'),
    ('auth.users.metadata.phone_number', u.raw_user_meta_data ->> 'phone_number'),
    ('auth.users.metadata.whatsapp_number', u.raw_user_meta_data ->> 'whatsapp_number')
  ) v(source, raw_value)
  union all
  select p.id, coalesce(u.email, p.email), coalesce(u.raw_user_meta_data ->> 'role', p.role),
         u.phone_confirmed_at, v.source, v.raw_value
  from public.profiles p
  left join auth.users u on u.id = p.id
  cross join lateral (values
    ('profiles.phone', p.phone),
    ('profiles.phone_number', p.phone_number),
    ('profiles.whatsapp', p.whatsapp),
    ('profiles.whatsapp_number', p.whatsapp_number),
    ('profiles.verified_phone_e164', p.verified_phone_e164),
    ('profiles.mobile', p.mobile)
  ) v(source, raw_value)
  union all
  select ap.customer_id, u.email, u.raw_user_meta_data ->> 'role',
         u.phone_confirmed_at, v.source, v.raw_value
  from public.studioflow_android_profiles ap
  left join auth.users u on u.id = ap.customer_id
  cross join lateral (values
    ('customer_profiles.phone', ap.phone),
    ('customer_profiles.whatsapp_number', ap.whatsapp_number),
    ('customer_profiles.verified_phone_e164', ap.verified_phone_e164)
  ) v(source, raw_value)
)
select nt.phone_e164,
       ac.account_uid,
       ac.email,
       ac.auth_role,
       ac.phone_confirmed_at,
       ac.source,
       ac.raw_value,
       case when ac.account_uid = (select id from target_user) then 'TARGET ACCOUNT' else 'OTHER ACCOUNT' end as account_match
from normalized_target nt
join all_contacts ac
  on studioflow_android_private.normalize_phone_e164(ac.raw_value) = nt.phone_e164
order by nt.phone_e164, ac.account_uid, ac.source;
```

### 2. Inspect the private pre-existing conflict inventory and derived customer claims

```sql
with target_user as (
  select id from auth.users where id = 'YOUR_AUTH_UID'::uuid
),
target_numbers as (
  select distinct studioflow_android_private.normalize_phone_e164(v.raw_value) as phone_e164
  from target_user t
  join public.studioflow_android_profiles ap on ap.customer_id = t.id
  cross join lateral (values
    (ap.phone), (ap.whatsapp_number), (ap.verified_phone_e164)
  ) v(raw_value)
)
select 'phone_identity_conflicts' as source,
       c.phone_e164,
       c.customer_ids,
       c.sources,
       c.detected_at
from studioflow_android_private.phone_identity_conflicts c
join target_numbers n on n.phone_e164 = c.phone_e164
union all
select 'customer_phone_contact_claims' as source,
       claims.phone_e164,
       array_agg(distinct claims.customer_id) as customer_ids,
       array_agg(distinct claims.source) as sources,
       min(claims.created_at) as detected_at
from studioflow_android_private.customer_phone_contact_claims claims
join target_numbers n on n.phone_e164 = claims.phone_e164
group by claims.phone_e164
order by phone_e164, source;
```

### 3. Check profile RLS policies and normalizer differences

```sql
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where (schemaname = 'public' and tablename in ('studioflow_android_profiles', 'profiles'))
   or (schemaname = 'studioflow_android_private' and tablename in ('customer_phone_contact_claims', 'phone_identity_conflicts'))
order by schemaname, tablename, policyname;

select raw_value,
       studioflow_android_private.normalize_phone_e164(raw_value) as canonical_e164,
       studioflow_android_private.normalize_indian_phone(raw_value) as customer_claim_e164
from (values
  ('9876543210'),
  ('09876543210'),
  ('+91 98765 43210'),
  ('0091 98765 43210'),
  ('919876543210')
) v(raw_value);
```

## Forward-only review follow-up

`20261222100000_customer_profile_verified_hydration.sql` is pending owner review and exact-chain staging validation; it has not been applied by this change. It preserves `verified` when the Auth phone is confirmed, while continuing to report the separate contact-conflict count. Profile hydration fills only missing values for the same Auth UID. Contact fields are attempted separately through the existing guards; a known collision leaves that contact blank rather than choosing or merging an account. Other uniqueness failures propagate. No RLS policy or Auth phone ownership is changed. An operator must recheck the target migration history and review this migration against the actual schema before deployment.
