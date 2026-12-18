-- Add the nullable profile field without backfilling or verifying any contact.
alter table public.studioflow_android_profiles
  add column if not exists verified_phone_e164 text;

notify pgrst, 'reload schema';
