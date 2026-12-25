-- Add presence-only compatibility fields. Do not infer a verified phone or rewrite any existing identity/contact.
alter table public.studioflow_android_profiles
  add column if not exists verified_phone_e164 text
    constraint studioflow_android_profiles_verified_phone_e164_check
    check (verified_phone_e164 is null or verified_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  add column if not exists phone_identity_status text not null default 'unverified'
    constraint studioflow_android_profiles_phone_identity_status_check
    check (phone_identity_status in ('unverified', 'ambiguous', 'verified')),
  add column if not exists phone_identity_conflict_count integer not null default 0
    constraint studioflow_android_profiles_phone_identity_conflict_count_check
    check (phone_identity_conflict_count >= 0);

notify pgrst, 'reload schema';
