# Foreign keys without a covering index

Read from the production catalog on 2026-12-29 (read-only). A key counts as covered only by a valid, non-partial index whose leading columns are the key columns. No index was created; review table size and write load first.

## nexora_food_private (3)

- `nexora_food_private.cart_quotes(user_id)`
- `nexora_food_private.deletion_challenges(user_id)`
- `nexora_food_private.push_attempts(token_id)`

## nexora_push_private (2)

- `nexora_push_private.outbox(recipient_id)`
- `nexora_push_private.tickets(user_id)`

## public (162)

- `public.af_bookings(customer_id)`
- `public.af_bookings(offer_id)`
- `public.af_bookings(service_id)`
- `public.af_config_versions(created_by)`
- `public.af_config_versions(site_id)`
- `public.af_faqs(site_id)`
- `public.af_gallery(category_id)`
- `public.af_gallery(site_id)`
- `public.af_offers(site_id)`
- `public.af_payments(booking_id)`
- `public.af_payments(site_id)`
- `public.af_services(category_id)`
- `public.af_team(site_id)`
- `public.af_testimonials(site_id)`
- `public.af_videos(site_id)`
- `public.audit_events(actor_id)`
- `public.audit_events(salon_id)`
- `public.balance_collections(collected_by)`
- `public.balance_collections(salon_id)`
- `public.booking_items(booking_id)`
- `public.booking_slot_holds(service_id)`
- `public.booking_slot_holds(staff_id)`
- `public.booking_status_history(changed_by)`
- `public.bookings(package_id)`
- `public.business_activity(actor_user_id)`
- `public.clients(salon_id)`
- `public.features(category_id)`
- `public.growth_onboarding(growth_partner_id)`
- `public.growth_referral_attributions(consumed_by)`
- `public.growth_referral_attributions(partner_id)`
- `public.ink_availability(site_id,branch_id)`
- `public.ink_bookings(customer_id)`
- `public.ink_bookings(site_id,artist_id)`
- `public.ink_bookings(site_id,branch_id)`
- `public.ink_bookings(site_id,category_id)`
- `public.ink_portfolio(site_id,artist_id)`
- `public.ink_portfolio(site_id,category_id)`
- `public.ink_testimonials(site_id,category_id)`
- `public.landing_leads(assigned_to)`
- `public.loyalty_accounts(customer_id)`
- `public.loyalty_accounts(tier_id)`
- `public.loyalty_points_ledger(booking_id)`
- `public.loyalty_points_ledger(claim_id)`
- `public.loyalty_points_ledger(created_by)`
- `public.loyalty_points_ledger(customer_id)`
- `public.loyalty_points_ledger(reward_id)`
- `public.loyalty_transactions(account_id)`
- `public.loyalty_transactions(booking_id)`
- `public.manager_onboarding_applications(link_id)`
- `public.marketing_campaign_recipients(customer_id)`
- `public.marketing_campaigns(created_by)`
- `public.marketing_campaigns(salon_id)`
- `public.moderation_records(moderator_id)`
- `public.nexora_competition_cycles(created_by)`
- `public.nexora_competition_cycles(updated_by)`
- `public.nexora_competition_entries(reviewed_by)`
- `public.nexora_competition_reward_fulfilments(cycle_id)`
- `public.nexora_competition_reward_fulfilments(owner_id)`
- `public.nexora_competition_reward_fulfilments(reviewed_by)`
- `public.nexora_food_coupon_redemptions(coupon_id)`
- `public.nexora_food_coupon_redemptions(user_id)`
- `public.nexora_food_coupons(restaurant_id)`
- `public.nexora_food_deletion_requests(user_id)`
- `public.nexora_food_delivery_partners(restaurant_id)`
- `public.nexora_food_device_tokens(user_id)`
- `public.nexora_food_favorites(menu_item_id)`
- `public.nexora_food_favorites(restaurant_id)`
- `public.nexora_food_favorites(user_id)`
- `public.nexora_food_food_item_reviews(user_id)`
- `public.nexora_food_loyalty_ledger(order_id)`
- `public.nexora_food_menu_items(menu_category_id,restaurant_id)`
- `public.nexora_food_menu_items(restaurant_id)`
- `public.nexora_food_order_item_customizations(order_item_id)`
- `public.nexora_food_order_items(menu_item_id)`
- `public.nexora_food_refunds(order_id)`
- `public.nexora_food_refunds(payment_id)`
- `public.nexora_food_restaurant_reviews(user_id)`
- `public.nexora_food_restaurant_settlements(restaurant_id)`
- `public.nexora_food_review_reports(reporter_id)`
- `public.nexora_food_search_history(user_id)`
- `public.nexora_food_support_tickets(order_id)`
- `public.nexora_food_user_addresses(user_id)`
- `public.nexora_food_user_notifications(order_id)`
- `public.nexora_job_live_revision(user_id)`
- `public.nexora_job_push_deliveries(subscription_id)`
- `public.notification_settings(user_id)`
- `public.partner_earnings(referral_id)`
- `public.partner_earnings(source_event_id)`
- `public.partner_kyc_cases(reviewed_by)`
- `public.partner_kyc_documents(case_id)`
- `public.partner_notifications(partner_user_id)`
- `public.partner_payout_requests(partner_user_id)`
- `public.partner_referrals(referred_user_id)`
- `public.partner_referrals(salon_id)`
- `public.partner_rewards(tier_code)`
- `public.payment_orders(owner_id)`
- `public.payment_refunds(payment_id)`
- `public.payment_transactions(order_id)`
- `public.plan_features(feature_id)`
- `public.reward_transactions(wallet_id)`
- `public.reward_wallets(customer_id)`
- `public.salon_media(salon_id)`
- `public.salon_services(category_id)`
- `public.salon_social_videos(salon_id)`
- `public.salon_staff_attendance_events(actor_id)`
- `public.salon_staff_attendance_events(attendance_id)`
- `public.salon_staff_attendance_records(recorded_by)`
- `public.salon_staff_leave_requests(owner_id,staff_key)`
- `public.salon_staff_leave_requests(reviewed_by)`
- `public.salon_whatsapp_connections(connected_by)`
- `public.salon_whatsapp_message_log(booking_id)`
- `public.salon_whatsapp_message_log(studioflow_payment_booking_id)`
- `public.salon_whatsapp_oauth_states(initiated_by)`
- `public.salon_whatsapp_oauth_states(owner_id)`
- `public.salon_whatsapp_oauth_states(salon_id)`
- `public.salon_whatsapp_webhook_events(owner_id)`
- `public.salon_whatsapp_webhook_events(salon_id)`
- `public.shops(partner_id)`
- `public.staff(role_id)`
- `public.staff_booking_stylist_mappings(created_by)`
- `public.staff_booking_stylist_mappings(staff_id)`
- `public.staff_commission_rules(salon_id)`
- `public.staff_commission_rules(staff_id)`
- `public.staff_incentive_rules(salon_id)`
- `public.staff_incentive_rules(staff_id)`
- `public.staff_leave_requests(reviewed_by)`
- `public.staff_leave_requests(staff_id)`
- `public.staff_payout_items(payout_run_id)`
- `public.staff_payout_items(staff_id)`
- `public.staff_payout_runs(approved_by)`
- `public.staff_payroll_commissions(booking_id)`
- `public.staff_payroll_commissions(payroll_id)`
- `public.staff_payroll_records(approved_by)`
- `public.staff_product_sales(created_by)`
- `public.staff_product_sales(product_id)`
- `public.staff_product_sales(salon_id)`
- `public.staff_product_sales(staff_id)`
- `public.studioflow_accounts(template_id)`
- `public.studioflow_booking_whatsapp_reminders(owner_id)`
- `public.studioflow_bookings(owner_id,branch_id)`
- `public.studioflow_branch_staff_members(user_id)`
- `public.studioflow_clinic_enquiries(customer_id)`
- `public.studioflow_clinic_service_audit(owner_id)`
- `public.studioflow_customer_referrals(owner_id)`
- `public.studioflow_enquiries(customer_id)`
- `public.studioflow_owner_campaign_recipients(customer_id)`
- `public.studioflow_owner_contact_notes(customer_id)`
- `public.studioflow_package_gifts(owner_id)`
- `public.studioflow_staff_invites(accepted_by)`
- `public.studioflow_staff_members(invite_id)`
- `public.studioflow_staff_members(user_id)`
- `public.studioflow_template_sections(created_by)`
- `public.studioflow_template_sections(updated_by)`
- `public.studioflow_web_push_subscriptions(customer_id)`
- `public.support_messages(sender_id)`
- `public.support_messages(ticket_id)`
- `public.support_tickets(assigned_to)`
- `public.support_tickets(requester_id)`
- `public.support_tickets(salon_id)`
- `public.wa_agents(agent_id)`
- `public.wa_campaigns(owner_id,template)`
- `public.wa_threads(owner_id,assigned)`

## studioflow_android_private (7)

- `studioflow_android_private.crm_activities(actor_id)`
- `studioflow_android_private.crm_activities(related_booking_id)`
- `studioflow_android_private.crm_activities(related_task_id)`
- `studioflow_android_private.crm_contacts(created_by)`
- `studioflow_android_private.crm_contacts(owner_id,branch_id)`
- `studioflow_android_private.crm_tasks(created_by)`
- `studioflow_android_private.staff_active_contexts(owner_id)`

## studioflow_commercial (42)

- `studioflow_commercial.booking_invoice_documents(booking_id)`
- `studioflow_commercial.booking_invoice_documents(original_document_id)`
- `studioflow_commercial.booking_invoice_jobs(booking_id)`
- `studioflow_commercial.booking_invoice_jobs(document_id)`
- `studioflow_commercial.booking_invoice_preferences(booking_id)`
- `studioflow_commercial.booking_snapshots(owner_id)`
- `studioflow_commercial.booking_snapshots(policy_version_id)`
- `studioflow_commercial.booking_snapshots(workspace_term_id,owner_id)`
- `studioflow_commercial.consent_events(policy_version_id)`
- `studioflow_commercial.earnings_entries(allocation_id,booking_id,beneficiary)`
- `studioflow_commercial.earnings_entries(provider_refund_id)`
- `studioflow_commercial.marketplace_reservations(workspace_term_id)`
- `studioflow_commercial.plan_versions(catalogue_plan_id)`
- `studioflow_commercial.razorpay_subscription_charges(workspace_term_id)`
- `studioflow_commercial.razorpay_subscription_consents(consented_by)`
- `studioflow_commercial.razorpay_subscription_consents(plan_version_id)`
- `studioflow_commercial.razorpay_subscription_consents(policy_version_id)`
- `studioflow_commercial.razorpay_subscription_mappings(plan_version_id)`
- `studioflow_commercial.razorpay_subscription_mappings(policy_version_id)`
- `studioflow_commercial.razorpay_subscription_payment_attempts(mapping_id)`
- `studioflow_commercial.razorpay_subscription_test_payment_attempts(mapping_id)`
- `studioflow_commercial.razorpay_subscription_test_refunds(mapping_id)`
- `studioflow_commercial.subscription_cancellation_events(workspace_term_id)`
- `studioflow_commercial.subscription_credit_notes(invoice_id)`
- `studioflow_commercial.subscription_invoices(workspace_term_id)`
- `studioflow_commercial.subscription_lifecycle_events(owner_id)`
- `studioflow_commercial.subscription_lifecycle_events(workspace_term_id)`
- `studioflow_commercial.subscription_notification_queue(owner_id)`
- `studioflow_commercial.subscription_orders(plan_version_id)`
- `studioflow_commercial.subscription_orders(policy_version_id)`
- `studioflow_commercial.subscription_orders(workspace_term_id,owner_id)`
- `studioflow_commercial.subscription_payment_attempts(order_id)`
- `studioflow_commercial.subscription_payment_events(capture_id,owner_id,workspace_term_id,provider)`
- `studioflow_commercial.subscription_payment_events(owner_id)`
- `studioflow_commercial.subscription_payment_events(workspace_term_id,owner_id)`
- `studioflow_commercial.subscription_refunds(capture_event_id)`
- `studioflow_commercial.subscription_refunds(workspace_term_id)`
- `studioflow_commercial.subscription_test_orders(plan_version_id)`
- `studioflow_commercial.subscription_test_orders(policy_version_id)`
- `studioflow_commercial.subscription_test_payment_attempts(owner_id)`
- `studioflow_commercial.workspace_terms(plan_version_id)`
- `studioflow_commercial.workspace_terms(policy_version_id)`

## studioflow_private (3)

- `studioflow_private.retention_customers(customer_id)`
- `studioflow_private.retention_deliveries(customer_id)`
- `studioflow_private.web_push_deliveries(booking_id)`

## studioflow_security (4)

- `studioflow_security.domains(claimed_by)`
- `studioflow_security.jobs(requested_by)`
- `studioflow_security.jobs(tenant_id,scope_id)`
- `studioflow_security.tenants(website_owner_id)`

## studioflow_tawk_private (3)

- `studioflow_tawk_private.property_api_rate_limits(api_key_id,property_id)`
- `studioflow_tawk_private.property_mappings(branch_id)`
- `studioflow_tawk_private.widget_connections(owner_id)`
