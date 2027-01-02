
begin;

-- 49 RLS-enabled public tables had no policies. Explicitly declare them
-- backend-only. No anon/authenticated grants are added by this migration.
do $$
declare
  tbl text;
  backend_only_tables text[] := array[
    'admin_users','app_admin_audit_logs','booking_status_history',
    'growth_referral_attributions','ink_booking_rate_limits','ink_enquiry_rate_limits',
    'landing_lead_rate_limits','moderation_records','nexora_competition_cycles',
    'nexora_competition_entries','nexora_competition_reward_fulfilments',
    'nexora_mobile_devices','partner_kyc_documents','partner_referral_events',
    'platform_ledger_entries','platform_revenue_rules','processed_webhook_events',
    'reward_transactions','salon_bookings','salon_whatsapp_connections',
    'salon_whatsapp_conversations','salon_whatsapp_message_log',
    'salon_whatsapp_oauth_states','salon_whatsapp_webhook_events',
    'studioflow_booking_lifecycle_deliveries','studioflow_booking_lifecycle_events',
    'studioflow_booking_receipts','studioflow_booking_slot_passes',
    'studioflow_booking_whatsapp_reminders','studioflow_customer_marketing_preferences',
    'studioflow_customer_referrals','studioflow_edge_rate_limits',
    'studioflow_email_suppressions','studioflow_mfa_recovery_audit',
    'studioflow_mfa_recovery_codes','studioflow_owner_campaign_recipients',
    'studioflow_owner_campaigns','studioflow_owner_contact_notes',
    'studioflow_payment_attempts','studioflow_refund_events','studioflow_refunds',
    'studioflow_resend_webhook_events','studioflow_slot_pass_verification_limits',
    'studioflow_subscription_payment_success_email_jobs',
    'studioflow_transactional_email_outbox',
    'studioflow_whatsapp_payment_receipt_jobs','studioflow_whatsapp_provider_status',
    'studioflow_whatsapp_test_bookings','studioflow_whatsapp_test_rate_limits'
  ];
begin
  foreach tbl in array backend_only_tables loop
    if to_regclass(format('public.%I', tbl)) is null then
      raise exception 'Expected RLS table public.% is missing', tbl;
    end if;
    if not exists (
      select 1 from pg_policies
      where schemaname='public' and tablename=tbl
        and policyname='backend_service_only'
    ) then
      execute format(
        'create policy backend_service_only on public.%I for all to service_role using (true) with check (true)',
        tbl
      );
    end if;
  end loop;
end $$;

-- Restrict tattoo-template FAQ/aftercare/settings reads to a published
-- Tattoo Studio website, while retaining the existing owner's ALL policy.
drop policy if exists ink_aftercare_public_read on public.ink_aftercare;
create policy ink_aftercare_public_read
  on public.ink_aftercare for select to anon, authenticated
  using (
    exists (
      select 1 from public.studioflow_websites w
      where w.owner_id = ink_aftercare.site_id
        and w.published_at is not null and w.published_at <= now()
        and w.content->'profile'->>'businessType' = 'tattoo_studio'
    )
    or ink_aftercare.site_id = (select auth.uid())
  );

drop policy if exists ink_faqs_public_read on public.ink_faqs;
create policy ink_faqs_public_read
  on public.ink_faqs for select to anon, authenticated
  using (
    exists (
      select 1 from public.studioflow_websites w
      where w.owner_id = ink_faqs.site_id
        and w.published_at is not null and w.published_at <= now()
        and w.content->'profile'->>'businessType' = 'tattoo_studio'
    )
    or ink_faqs.site_id = (select auth.uid())
  );

drop policy if exists ink_settings_public_read on public.ink_studio_settings;
create policy ink_settings_public_read
  on public.ink_studio_settings for select to anon, authenticated
  using (
    exists (
      select 1 from public.studioflow_websites w
      where w.owner_id = ink_studio_settings.site_id
        and w.published_at is not null and w.published_at <= now()
        and w.content->'profile'->>'businessType' = 'tattoo_studio'
    )
    or ink_studio_settings.site_id = (select auth.uid())
  );

-- Salon hours are public only for active, listed salons with online booking.
drop policy if exists salon_hours_public_read on public.salon_hours;
create policy salon_hours_public_read
  on public.salon_hours for select to anon, authenticated
  using (
    exists (
      select 1 from public.salons s
      where s.id = salon_hours.salon_id
        and s.is_active is true
        and s.is_listed is true
        and s.online_booking_enabled is true
        and s.deleted_at is null
    )
  );

-- Loyalty program configuration and reward catalogue remain readable only
-- by authenticated salon owners/managers (and service_role backend), not guests
-- or ordinary customers. Existing admin write policies are preserved.
drop policy if exists loyalty_program_settings_public_read on public.loyalty_program_settings;
drop policy if exists loyalty_program_settings_owner_read on public.loyalty_program_settings;
create policy loyalty_program_settings_owner_read
  on public.loyalty_program_settings for select to authenticated
  using (studioflow_private.can_manage_salon(salon_id));

drop policy if exists studioflow_ziya_loyalty_rewards_public_active_read on public.studioflow_ziya_loyalty_rewards;
drop policy if exists studioflow_ziya_loyalty_rewards_owner_read on public.studioflow_ziya_loyalty_rewards;
create policy studioflow_ziya_loyalty_rewards_owner_read
  on public.studioflow_ziya_loyalty_rewards for select to authenticated
  using (studioflow_private.can_manage_salon(salon_id));

commit;
