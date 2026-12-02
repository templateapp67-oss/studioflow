-- Additive subscription lifecycle, webhook reconciliation, notifications and invoice ledger.
-- Invoice issuance is fail-closed in the Edge Function until supplier identity and tax
-- classification have both been externally verified and the corresponding server flags enabled.
begin;

create table if not exists studioflow_commercial.subscription_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider='razorpay'),
  provider_event_id text not null,
  event_type text not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'received' check (status in ('received','processing','processed','failed')),
  attempts integer not null default 0 check (attempts >= 0),
  claimed_at timestamptz,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text,
  unique(provider,provider_event_id)
);

create table if not exists studioflow_commercial.subscription_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  order_id uuid not null references studioflow_commercial.subscription_orders(id),
  provider_payment_id text not null unique,
  status text not null check (status in ('authorized','failed','captured')),
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency='INR'),
  error_code text,
  error_description text,
  created_at timestamptz not null default now()
);

create table if not exists studioflow_commercial.subscription_refunds (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  workspace_term_id uuid not null references studioflow_commercial.workspace_terms(id),
  capture_event_id uuid not null references studioflow_commercial.subscription_payment_events(id),
  provider_refund_id text not null unique,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency='INR'),
  status text not null check (status in ('created','processed','failed')),
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists studioflow_commercial.subscription_lifecycle_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  workspace_term_id uuid references studioflow_commercial.workspace_terms(id),
  event_type text not null check (event_type in ('trial_started','subscription_started','renewal_scheduled','upgrade_scheduled','downgrade_scheduled','cancellation_requested')),
  event_payload jsonb not null default '{}'::jsonb check (jsonb_typeof(event_payload)='object'),
  occurred_at timestamptz not null default now()
);

create table if not exists studioflow_commercial.subscription_cancellation_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  workspace_term_id uuid not null references studioflow_commercial.workspace_terms(id),
  action text not null check (action in ('requested')),
  reason text,
  effective_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique(owner_id,workspace_term_id,action)
);

create table if not exists studioflow_commercial.subscription_notification_queue (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  workspace_term_id uuid not null references studioflow_commercial.workspace_terms(id),
  notice_type text not null check (notice_type in ('trial_expiring_3_days','trial_expired','subscription_expiring_7_days','subscription_expired')),
  scheduled_for timestamptz not null,
  status text not null default 'pending' check (status in ('pending','processing','sent','failed')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  unique(workspace_term_id,notice_type)
);

create table if not exists studioflow_commercial.subscription_invoice_counters (
  invoice_prefix text not null,
  financial_year text not null,
  last_number bigint not null default 0 check (last_number >= 0),
  updated_at timestamptz not null default now(),
  primary key(invoice_prefix,financial_year)
);

create table if not exists studioflow_commercial.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  owner_id uuid not null references public.studioflow_accounts(user_id),
  workspace_term_id uuid not null references studioflow_commercial.workspace_terms(id),
  payment_event_id uuid not null unique references studioflow_commercial.subscription_payment_events(id),
  invoice_type text not null check (invoice_type in ('b2b','b2c')),
  environment text not null check (environment in ('test','live')),
  issuer_snapshot jsonb not null check (jsonb_typeof(issuer_snapshot)='object'),
  recipient_snapshot jsonb not null check (jsonb_typeof(recipient_snapshot)='object'),
  service_snapshot jsonb not null check (jsonb_typeof(service_snapshot)='object'),
  sac_code text,
  place_of_supply_state_code text not null check (place_of_supply_state_code ~ '^[0-9]{2}$'),
  supply_kind text not null check (supply_kind in ('intra_state','inter_state')),
  tax_rate_bps integer not null check (tax_rate_bps between 0 and 10000),
  taxable_paise bigint not null check (taxable_paise >= 0),
  cgst_paise bigint not null default 0 check (cgst_paise >= 0),
  sgst_paise bigint not null default 0 check (sgst_paise >= 0),
  igst_paise bigint not null default 0 check (igst_paise >= 0),
  gross_paise bigint not null check (gross_paise > 0),
  currency text not null default 'INR' check (currency='INR'),
  pdf_bucket text not null default 'subscription-invoices',
  pdf_storage_path text not null,
  pdf_sha256 text not null check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint subscription_invoice_totals_check check (gross_paise = taxable_paise + cgst_paise + sgst_paise + igst_paise),
  constraint subscription_invoice_supply_tax_check check (
    (supply_kind='intra_state' and igst_paise=0) or
    (supply_kind='inter_state' and cgst_paise=0 and sgst_paise=0)
  ),
  constraint subscription_invoice_b2b_gstin_check check (
    invoice_type <> 'b2b' or coalesce(recipient_snapshot->>'gstin','') <> ''
  )
);

create table if not exists studioflow_commercial.subscription_credit_notes (
  id uuid primary key default gen_random_uuid(),
  credit_note_number text not null unique,
  invoice_id uuid not null references studioflow_commercial.subscription_invoices(id),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  refund_id uuid not null unique references studioflow_commercial.subscription_refunds(id),
  environment text not null check (environment in ('test','live')),
  reason text not null,
  taxable_paise bigint not null check (taxable_paise >= 0),
  cgst_paise bigint not null default 0 check (cgst_paise >= 0),
  sgst_paise bigint not null default 0 check (sgst_paise >= 0),
  igst_paise bigint not null default 0 check (igst_paise >= 0),
  gross_paise bigint not null check (gross_paise > 0),
  pdf_bucket text not null default 'subscription-invoices',
  pdf_storage_path text not null,
  pdf_sha256 text not null check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint subscription_credit_note_totals_check check (gross_paise = taxable_paise + cgst_paise + sgst_paise + igst_paise)
);

create index if not exists subscription_webhook_events_status_idx
  on studioflow_commercial.subscription_webhook_events(status,received_at);
create index if not exists subscription_payment_attempts_owner_idx
  on studioflow_commercial.subscription_payment_attempts(owner_id,created_at desc);
create index if not exists subscription_refunds_owner_idx
  on studioflow_commercial.subscription_refunds(owner_id,created_at desc);
create index if not exists subscription_notification_queue_due_idx
  on studioflow_commercial.subscription_notification_queue(status,scheduled_for);
create index if not exists subscription_invoices_owner_idx
  on studioflow_commercial.subscription_invoices(owner_id,issued_at desc);
create index if not exists subscription_credit_notes_owner_idx
  on studioflow_commercial.subscription_credit_notes(owner_id,issued_at desc);

-- Financial documents and cancellation/lifecycle events are append-only.
-- Operational delivery ledgers (webhooks, payment attempts, refunds, notification
-- queue and invoice counters) remain mutable only through service-role routines.
do $$declare
  v_table text;
begin
  foreach v_table in array array[
    'subscription_invoices',
    'subscription_credit_notes',
    'subscription_lifecycle_events',
    'subscription_cancellation_events'
  ] loop
    execute format('drop trigger if exists %I on studioflow_commercial.%I',
      v_table||'_immutable_row',v_table);
    execute format(
      'create trigger %I before update or delete on studioflow_commercial.%I for each row execute function studioflow_commercial.reject_history_changes()',
      v_table||'_immutable_row',v_table
    );
    execute format('drop trigger if exists %I on studioflow_commercial.%I',
      v_table||'_immutable_truncate',v_table);
    execute format(
      'create trigger %I before truncate on studioflow_commercial.%I for each statement execute function studioflow_commercial.reject_history_changes()',
      v_table||'_immutable_truncate',v_table
    );
  end loop;
end
$$;

-- All new commercial tables are service-only. Owners use owner-checked SECURITY DEFINER RPCs.
do $$
declare t text;
begin
  foreach t in array array[
    'subscription_webhook_events','subscription_payment_attempts','subscription_refunds',
    'subscription_lifecycle_events','subscription_cancellation_events',
    'subscription_notification_queue','subscription_invoice_counters',
    'subscription_invoices','subscription_credit_notes'
  ] loop
    execute format('alter table studioflow_commercial.%I enable row level security',t);
    execute format('revoke all on studioflow_commercial.%I from public,anon,authenticated,service_role',t);
    execute format('grant all on studioflow_commercial.%I to service_role',t);
    execute format('drop policy if exists commercial_service_access on studioflow_commercial.%I',t);
    execute format('create policy commercial_service_access on studioflow_commercial.%I for all to service_role using (true) with check (true)',t);
  end loop;
end $$;

-- The invoice bucket is private. Service-role Edge Functions create short-lived owner download URLs.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    execute $sql$
      insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      values ('subscription-invoices','subscription-invoices',false,5242880,array['application/pdf'])
      on conflict (id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['application/pdf']
    $sql$;
  end if;
end $$;

-- Webhook delivery ledger: claim before side effects, then finish as processed/failed.
create or replace function studioflow_commercial.claim_subscription_webhook_event(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_row studioflow_commercial.subscription_webhook_events%rowtype;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type)>100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_WEBHOOK_EVENT';
  end if;
  insert into studioflow_commercial.subscription_webhook_events(provider,provider_event_id,event_type,payload_sha256,status,attempts,claimed_at)
  values('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,'processing',1,clock_timestamp())
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;
  if found then return jsonb_build_object('claimed',true,'duplicate',false,'event',to_jsonb(v_row)); end if;
  select * into v_row from studioflow_commercial.subscription_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id for update;
  if v_row.status='processed' then
    return jsonb_build_object('claimed',false,'duplicate',true,'reason','processed');
  end if;
  if v_row.status='processing' and v_row.claimed_at>clock_timestamp()-interval '5 minutes' then
    return jsonb_build_object('claimed',false,'duplicate',false,'reason','in_progress');
  end if;
  update studioflow_commercial.subscription_webhook_events
    set status='processing',attempts=attempts+1,claimed_at=clock_timestamp(),last_error=null
    where id=v_row.id returning * into v_row;
  return jsonb_build_object('claimed',true,'duplicate',false,'reason','reclaimed','event',to_jsonb(v_row));
end
$function$;

create or replace function studioflow_commercial.finish_subscription_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  update studioflow_commercial.subscription_webhook_events
     set status=case when p_processed then 'processed' else 'failed' end,
         processed_at=case when p_processed then clock_timestamp() else null end,
         last_error=case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end
$function$;

create or replace function studioflow_commercial.record_subscription_payment_attempt(
  p_order_id uuid,p_provider_payment_id text,p_status text,p_amount_paise bigint,
  p_currency text default 'INR',p_error_code text default null,p_error_description text default null
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_order studioflow_commercial.subscription_orders%rowtype; v_result studioflow_commercial.subscription_payment_attempts%rowtype;
begin
  if p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_status not in ('authorized','failed','captured')
     or p_amount_paise is null or p_amount_paise<=0 or p_currency<>'INR' then
    raise exception 'INVALID_PAYMENT_ATTEMPT';
  end if;
  select * into v_order from studioflow_commercial.subscription_orders where id=p_order_id for update;
  if not found or v_order.provider<>'razorpay' or v_order.amount_paise<>p_amount_paise then
    raise exception 'SUBSCRIPTION_ORDER_MISMATCH';
  end if;
  insert into studioflow_commercial.subscription_payment_attempts(
    owner_id,order_id,provider_payment_id,status,amount_paise,currency,error_code,error_description
  ) values (
    v_order.owner_id,p_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,
    nullif(left(coalesce(p_error_code,''),100),''),
    nullif(left(coalesce(p_error_description,''),300),'')
  )
  on conflict(provider_payment_id) do update set
    status=case when studioflow_commercial.subscription_payment_attempts.status='captured'
                then 'captured' else excluded.status end
  returning * into v_result;
  return to_jsonb(v_result);
end
$function$;

create or replace function studioflow_commercial.record_subscription_refund(
  p_provider_refund_id text,p_provider_payment_id text,p_amount_paise bigint,p_status text,p_reason text default null
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  v_capture studioflow_commercial.subscription_payment_events%rowtype;
  v_existing studioflow_commercial.subscription_refunds%rowtype;
  v_total bigint;
  v_result studioflow_commercial.subscription_refunds%rowtype;
begin
  if p_provider_refund_id is null or p_provider_refund_id !~ '^rfnd_[A-Za-z0-9]+$'
     or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_amount_paise is null or p_amount_paise<=0
     or p_status not in ('created','processed','failed') then
    raise exception 'INVALID_SUBSCRIPTION_REFUND';
  end if;

  select * into v_capture
    from studioflow_commercial.subscription_payment_events
   where provider='razorpay'
     and provider_reference=p_provider_payment_id
     and entry_kind='capture'
   for update;
  if not found then raise exception 'CAPTURE_EVENT_NOT_FOUND'; end if;

  select * into v_existing
    from studioflow_commercial.subscription_refunds
   where provider_refund_id=p_provider_refund_id
   for update;
  if found then
    if v_existing.capture_event_id<>v_capture.id
       or v_existing.amount_paise<>p_amount_paise then
      raise exception 'REFUND_REFERENCE_CONFLICT';
    end if;
    update studioflow_commercial.subscription_refunds
       set status=case when status='processed' then 'processed' else p_status end,
           reason=coalesce(nullif(left(p_reason,250),''),reason),
           updated_at=now()
     where id=v_existing.id
     returning * into v_result;
    return to_jsonb(v_result);
  end if;

  select coalesce(sum(amount_paise),0)
    into v_total
    from studioflow_commercial.subscription_refunds
   where capture_event_id=v_capture.id and status='processed';
  if p_status='processed' and v_total+p_amount_paise>v_capture.amount_paise then
    raise exception 'REFUND_EXCEEDS_CAPTURE';
  end if;

  insert into studioflow_commercial.subscription_refunds(
    owner_id,workspace_term_id,capture_event_id,provider_refund_id,
    amount_paise,currency,status,reason
  ) values (
    v_capture.owner_id,v_capture.workspace_term_id,v_capture.id,p_provider_refund_id,
    p_amount_paise,v_capture.currency,p_status,nullif(left(p_reason,250),'')
  ) returning * into v_result;

  return to_jsonb(v_result);
end
$function$;

-- Immutable invoice number allocation; gaps are retained and never reused.
create or replace function studioflow_commercial.reserve_subscription_invoice_number(
  p_prefix text,p_financial_year text
) returns text language plpgsql security definer set search_path to ''
as $function$
declare v_number bigint;
begin
  if p_prefix is null or p_prefix !~ '^[A-Z0-9]{2,10}$'
     or p_financial_year is null or p_financial_year !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'INVALID_INVOICE_NUMBER_PREFIX';
  end if;
  insert into studioflow_commercial.subscription_invoice_counters(invoice_prefix,financial_year,last_number)
  values(p_prefix,p_financial_year,1)
  on conflict(invoice_prefix,financial_year) do update
    set last_number=studioflow_commercial.subscription_invoice_counters.last_number+1,
        updated_at=now()
  returning last_number into v_number;
  return p_prefix||'/'||p_financial_year||'/'||lpad(v_number::text,6,'0');
end
$function$;

create or replace function studioflow_commercial.record_subscription_invoice(
  p_invoice_number text,p_owner_id uuid,p_workspace_term_id uuid,p_payment_event_id uuid,
  p_invoice_type text,p_environment text,p_issuer_snapshot jsonb,p_recipient_snapshot jsonb,
  p_service_snapshot jsonb,p_sac_code text,p_place_of_supply_state_code text,p_supply_kind text,
  p_tax_rate_bps integer,p_taxable_paise bigint,p_cgst_paise bigint,p_sgst_paise bigint,
  p_igst_paise bigint,p_gross_paise bigint,p_pdf_storage_path text,p_pdf_sha256 text
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_event studioflow_commercial.subscription_payment_events%rowtype; v_invoice studioflow_commercial.subscription_invoices%rowtype;
begin
  if p_invoice_number is null or p_invoice_number='' or p_invoice_type not in ('b2b','b2c')
     or p_environment not in ('test','live') or jsonb_typeof(p_issuer_snapshot)<>'object'
     or jsonb_typeof(p_recipient_snapshot)<>'object' or jsonb_typeof(p_service_snapshot)<>'object'
     or p_sac_code is null or p_sac_code='' or p_place_of_supply_state_code !~ '^[0-9]{2}$'
     or p_supply_kind not in ('intra_state','inter_state') or p_tax_rate_bps not between 0 and 10000
     or p_gross_paise<=0 or p_taxable_paise<0 or p_cgst_paise<0 or p_sgst_paise<0 or p_igst_paise<0
     or p_taxable_paise+p_cgst_paise+p_sgst_paise+p_igst_paise<>p_gross_paise
     or p_pdf_storage_path is null or p_pdf_storage_path=''
     or p_pdf_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_SUBSCRIPTION_INVOICE';
  end if;
  if (p_supply_kind='intra_state' and p_igst_paise<>0)
     or (p_supply_kind='inter_state' and (p_cgst_paise<>0 or p_sgst_paise<>0)) then
    raise exception 'INVALID_GST_SPLIT';
  end if;
  if p_invoice_type='b2b' and coalesce(p_recipient_snapshot->>'gstin','')='' then
    raise exception 'B2B_GSTIN_REQUIRED';
  end if;
  select * into v_event from studioflow_commercial.subscription_payment_events
   where id=p_payment_event_id and owner_id=p_owner_id
     and workspace_term_id=p_workspace_term_id and entry_kind='capture' for update;
  if not found or v_event.amount_paise<>p_gross_paise or v_event.currency<>'INR' then
    raise exception 'VERIFIED_CAPTURE_REQUIRED';
  end if;
  insert into studioflow_commercial.subscription_invoices(
    invoice_number,owner_id,workspace_term_id,payment_event_id,invoice_type,environment,
    issuer_snapshot,recipient_snapshot,service_snapshot,sac_code,place_of_supply_state_code,
    supply_kind,tax_rate_bps,taxable_paise,cgst_paise,sgst_paise,igst_paise,gross_paise,
    pdf_storage_path,pdf_sha256
  ) values (
    p_invoice_number,p_owner_id,p_workspace_term_id,p_payment_event_id,p_invoice_type,p_environment,
    p_issuer_snapshot,p_recipient_snapshot,p_service_snapshot,p_sac_code,p_place_of_supply_state_code,
    p_supply_kind,p_tax_rate_bps,p_taxable_paise,p_cgst_paise,p_sgst_paise,p_igst_paise,p_gross_paise,
    p_pdf_storage_path,p_pdf_sha256
  ) returning * into v_invoice;
  return jsonb_build_object('id',v_invoice.id,'invoice_number',v_invoice.invoice_number,'issued_at',v_invoice.issued_at);
end
$function$;

create or replace function studioflow_commercial.record_subscription_credit_note(
  p_credit_note_number text,p_invoice_id uuid,p_refund_id uuid,p_reason text,
  p_taxable_paise bigint,p_cgst_paise bigint,p_sgst_paise bigint,p_igst_paise bigint,
  p_gross_paise bigint,p_pdf_storage_path text,p_pdf_sha256 text
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_invoice studioflow_commercial.subscription_invoices%rowtype;
        v_refund studioflow_commercial.subscription_refunds%rowtype;
        v_credited bigint;
        v_note studioflow_commercial.subscription_credit_notes%rowtype;
begin
  if p_credit_note_number is null or p_credit_note_number=''
     or p_reason is null or length(btrim(p_reason))<3
     or p_gross_paise<=0 or p_taxable_paise<0 or p_cgst_paise<0 or p_sgst_paise<0 or p_igst_paise<0
     or p_taxable_paise+p_cgst_paise+p_sgst_paise+p_igst_paise<>p_gross_paise
     or p_pdf_storage_path is null or p_pdf_storage_path=''
     or p_pdf_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_SUBSCRIPTION_CREDIT_NOTE';
  end if;
  select * into v_invoice from studioflow_commercial.subscription_invoices where id=p_invoice_id for update;
  if not found then raise exception 'INVOICE_NOT_FOUND'; end if;
  select * into v_refund from studioflow_commercial.subscription_refunds
   where id=p_refund_id and owner_id=v_invoice.owner_id and workspace_term_id=v_invoice.workspace_term_id
     and status='processed' for update;
  if not found or v_refund.amount_paise<>p_gross_paise then
    raise exception 'PROCESSED_REFUND_REQUIRED';
  end if;
  select coalesce(sum(gross_paise),0) into v_credited
   from studioflow_commercial.subscription_credit_notes where invoice_id=p_invoice_id;
  if v_credited+p_gross_paise>v_invoice.gross_paise then
    raise exception 'CREDIT_NOTE_EXCEEDS_INVOICE';
  end if;
  insert into studioflow_commercial.subscription_credit_notes(
    credit_note_number,invoice_id,owner_id,refund_id,environment,reason,
    taxable_paise,cgst_paise,sgst_paise,igst_paise,gross_paise,pdf_storage_path,pdf_sha256
  ) values (
    p_credit_note_number,p_invoice_id,v_invoice.owner_id,p_refund_id,v_invoice.environment,
    left(btrim(p_reason),300),p_taxable_paise,p_cgst_paise,p_sgst_paise,p_igst_paise,
    p_gross_paise,p_pdf_storage_path,p_pdf_sha256
  ) returning * into v_note;
  return jsonb_build_object('id',v_note.id,'credit_note_number',v_note.credit_note_number,'issued_at',v_note.issued_at);
end
$function$;

-- Server-only payment context and owner-scoped signed-download metadata lookups.
create or replace function studioflow_commercial.get_subscription_payment_context(
  p_provider_payment_id text
) returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_result jsonb;
begin
  if p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$' then
    raise exception 'INVALID_PAYMENT_REFERENCE';
  end if;
  select jsonb_build_object(
    'payment_event_id',e.id,
    'owner_id',e.owner_id,
    'workspace_term_id',e.workspace_term_id,
    'provider_reference',e.provider_reference,
    'amount_paise',e.amount_paise,
    'currency',e.currency,
    'verified_at',e.verified_at,
    'plan_key',p.plan_key,
    'billing_period',p.billing_period,
    'billing_profile',to_jsonb(b)-'owner_id'
  ) into v_result
  from studioflow_commercial.subscription_payment_events e
  join studioflow_commercial.workspace_terms t on t.id=e.workspace_term_id and t.owner_id=e.owner_id
  join studioflow_commercial.plan_versions p on p.id=t.plan_version_id
  left join studioflow_commercial.billing_profiles b on b.owner_id=e.owner_id
  where e.provider='razorpay' and e.provider_reference=p_provider_payment_id and e.entry_kind='capture'
  limit 1;
  return v_result;
end;
$function$;

create or replace function studioflow_commercial.get_subscription_invoice_for_payment(
  p_provider_payment_id text
) returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_result jsonb;
begin
  if p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$' then
    raise exception 'INVALID_PAYMENT_REFERENCE';
  end if;
  select jsonb_build_object(
    'id',i.id,'invoice_number',i.invoice_number,'owner_id',i.owner_id,
    'workspace_term_id',i.workspace_term_id,'payment_event_id',i.payment_event_id,
    'environment',i.environment,'issuer_snapshot',i.issuer_snapshot,
    'recipient_snapshot',i.recipient_snapshot,'service_snapshot',i.service_snapshot,
    'sac_code',i.sac_code,'place_of_supply_state_code',i.place_of_supply_state_code,
    'supply_kind',i.supply_kind,'tax_rate_bps',i.tax_rate_bps,
    'taxable_paise',i.taxable_paise,'cgst_paise',i.cgst_paise,
    'sgst_paise',i.sgst_paise,'igst_paise',i.igst_paise,
    'gross_paise',i.gross_paise,'currency',i.currency
  ) into v_result
  from studioflow_commercial.subscription_invoices i
  join studioflow_commercial.subscription_payment_events e on e.id=i.payment_event_id
  where e.provider='razorpay' and e.provider_reference=p_provider_payment_id and e.entry_kind='capture'
  limit 1;
  return v_result;
end;
$function$;

create or replace function studioflow_commercial.get_subscription_invoice_download(
  p_owner_id uuid,p_invoice_id uuid
) returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object(
    'bucket',pdf_bucket,'path',pdf_storage_path,'sha256',pdf_sha256,
    'invoice_number',invoice_number,'environment',environment
  )
  from studioflow_commercial.subscription_invoices
  where owner_id=p_owner_id and id=p_invoice_id
$function$;

create or replace function studioflow_commercial.get_subscription_credit_note_download(
  p_owner_id uuid,p_credit_note_id uuid
) returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object(
    'bucket',pdf_bucket,'path',pdf_storage_path,'sha256',pdf_sha256,
    'credit_note_number',credit_note_number,'environment',environment
  )
  from studioflow_commercial.subscription_credit_notes
  where owner_id=p_owner_id and id=p_credit_note_id
$function$;

-- PostgREST exposes public-schema RPCs only. These wrappers are service-role only.
create or replace function public.claim_subscription_webhook_event(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text
) returns jsonb language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.claim_subscription_webhook_event(p_provider_event_id,p_event_type,p_payload_sha256)
$function$;

create or replace function public.finish_subscription_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.finish_subscription_webhook_event(p_provider_event_id,p_processed,p_error)
$function$;

create or replace function public.record_subscription_payment_attempt(
  p_order_id uuid,p_provider_payment_id text,p_status text,p_amount_paise bigint,
  p_currency text default 'INR',p_error_code text default null,p_error_description text default null
) returns jsonb language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.record_subscription_payment_attempt(
    p_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,p_error_code,p_error_description
  )
$function$;

create or replace function public.record_subscription_refund(
  p_provider_refund_id text,p_provider_payment_id text,p_amount_paise bigint,p_status text,p_reason text default null
) returns jsonb language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.record_subscription_refund(
    p_provider_refund_id,p_provider_payment_id,p_amount_paise,p_status,p_reason
  )
$function$;

create or replace function public.reserve_subscription_invoice_number(
  p_prefix text,p_financial_year text
) returns text language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.reserve_subscription_invoice_number(p_prefix,p_financial_year)
$function$;

create or replace function public.record_subscription_invoice(
  p_invoice_number text,p_owner_id uuid,p_workspace_term_id uuid,p_payment_event_id uuid,
  p_invoice_type text,p_environment text,p_issuer_snapshot jsonb,p_recipient_snapshot jsonb,
  p_service_snapshot jsonb,p_sac_code text,p_place_of_supply_state_code text,p_supply_kind text,
  p_tax_rate_bps integer,p_taxable_paise bigint,p_cgst_paise bigint,p_sgst_paise bigint,
  p_igst_paise bigint,p_gross_paise bigint,p_pdf_storage_path text,p_pdf_sha256 text
) returns jsonb language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.record_subscription_invoice(
    p_invoice_number,p_owner_id,p_workspace_term_id,p_payment_event_id,p_invoice_type,p_environment,
    p_issuer_snapshot,p_recipient_snapshot,p_service_snapshot,p_sac_code,p_place_of_supply_state_code,
    p_supply_kind,p_tax_rate_bps,p_taxable_paise,p_cgst_paise,p_sgst_paise,p_igst_paise,p_gross_paise,
    p_pdf_storage_path,p_pdf_sha256
  )
$function$;

create or replace function public.record_subscription_credit_note(
  p_credit_note_number text,p_invoice_id uuid,p_refund_id uuid,p_reason text,
  p_taxable_paise bigint,p_cgst_paise bigint,p_sgst_paise bigint,p_igst_paise bigint,
  p_gross_paise bigint,p_pdf_storage_path text,p_pdf_sha256 text
) returns jsonb language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.record_subscription_credit_note(
    p_credit_note_number,p_invoice_id,p_refund_id,p_reason,p_taxable_paise,p_cgst_paise,p_sgst_paise,
    p_igst_paise,p_gross_paise,p_pdf_storage_path,p_pdf_sha256
  )
$function$;

create or replace function public.get_subscription_payment_context(p_provider_payment_id text)
returns jsonb language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.get_subscription_payment_context(p_provider_payment_id)
$function$;

create or replace function public.get_subscription_invoice_for_payment(p_provider_payment_id text)
returns jsonb language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.get_subscription_invoice_for_payment(p_provider_payment_id)
$function$;

create or replace function public.get_subscription_invoice_download(p_owner_id uuid,p_invoice_id uuid)
returns jsonb language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.get_subscription_invoice_download(p_owner_id,p_invoice_id)
$function$;

create or replace function public.get_subscription_credit_note_download(p_owner_id uuid,p_credit_note_id uuid)
returns jsonb language sql security invoker set search_path to ''
as $function$
  select studioflow_commercial.get_subscription_credit_note_download(p_owner_id,p_credit_note_id)
$function$;

create or replace function studioflow_private.request_subscription_cancellation(
  p_term_id uuid,p_reason text default 'owner_request'
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare actor uuid:=auth.uid(); v_term studioflow_commercial.workspace_terms%rowtype;
        v_row studioflow_commercial.subscription_cancellation_events%rowtype;
begin
  if actor is null or not public.studioflow_is_salon_owner(actor) then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode='42501';
  end if;
  select t.* into v_term
    from studioflow_commercial.workspace_terms t
   where t.id=p_term_id and t.owner_id=actor
     and t.starts_at<=now() and t.ends_at>now()
   for update;
  if not found then raise exception 'ACTIVE_SUBSCRIPTION_NOT_FOUND'; end if;
  insert into studioflow_commercial.subscription_cancellation_events(
    owner_id,workspace_term_id,action,reason,effective_at
  ) values (
    actor,p_term_id,'requested',left(coalesce(p_reason,'owner_request'),100),v_term.ends_at
  ) on conflict(owner_id,workspace_term_id,action) do nothing;
  select * into v_row from studioflow_commercial.subscription_cancellation_events
   where owner_id=actor and workspace_term_id=p_term_id and action='requested';
  insert into studioflow_commercial.subscription_lifecycle_events(
    owner_id,workspace_term_id,event_type,event_payload
  ) values (
    actor,p_term_id,'cancellation_requested',
    jsonb_build_object('effective_at',v_term.ends_at,'reason',v_row.reason)
  ) on conflict do nothing;
  return jsonb_build_object('success',true,'effective_at',v_row.effective_at,'requested_at',v_row.created_at);
end
$function$;

create or replace function public.studioflow_request_subscription_cancellation(
  p_term_id uuid,p_reason text default 'owner_request'
) returns jsonb language sql set search_path to ''
as $function$
  select studioflow_private.request_subscription_cancellation(p_term_id,p_reason);
$function$;

-- Record renewal/upgrade/downgrade as appended terms, never as in-place term mutation.
create or replace function studioflow_commercial.record_subscription_term_event()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_new studioflow_commercial.plan_versions%rowtype;
        v_old studioflow_commercial.plan_versions%rowtype;
        v_old_term studioflow_commercial.workspace_terms%rowtype;
        v_type text;
begin
  select * into v_new from studioflow_commercial.plan_versions where id=new.plan_version_id;
  select * into v_old_term from studioflow_commercial.active_workspace_term(new.owner_id,new.starts_at - interval '1 millisecond');
  if v_old_term.id is null then
    v_type:=case when v_new.billing_period='trial' then 'trial_started' else 'subscription_started' end;
  else
    select * into v_old from studioflow_commercial.plan_versions where id=v_old_term.plan_version_id;
    v_type:=case
      when v_old.plan_key=v_new.plan_key then 'renewal_scheduled'
      when v_new.price_paise>v_old.price_paise then 'upgrade_scheduled'
      else 'downgrade_scheduled'
    end;
  end if;
  insert into studioflow_commercial.subscription_lifecycle_events(owner_id,workspace_term_id,event_type,event_payload)
  values(new.owner_id,new.id,v_type,jsonb_build_object('plan_key',v_new.plan_key,'billing_period',v_new.billing_period,'starts_at',new.starts_at,'ends_at',new.ends_at));
  return new;
end
$function$;

drop trigger if exists subscription_term_lifecycle_event on studioflow_commercial.workspace_terms;
create trigger subscription_term_lifecycle_event after insert on studioflow_commercial.workspace_terms
for each row execute function studioflow_commercial.record_subscription_term_event();

-- Schedule an in-app reminder at 3/7 days before expiry and on expiry itself.
create or replace function studioflow_commercial.schedule_subscription_term_notifications()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_period text;
begin
  select billing_period into v_period from studioflow_commercial.plan_versions where id=new.plan_version_id;
  if new.ends_at is null then return new; end if;
  if v_period='trial' then
    insert into studioflow_commercial.subscription_notification_queue(owner_id,workspace_term_id,notice_type,scheduled_for)
    values
      (new.owner_id,new.id,'trial_expiring_3_days',greatest(now(),new.ends_at-interval '3 days')),
      (new.owner_id,new.id,'trial_expired',new.ends_at)
    on conflict(workspace_term_id,notice_type) do nothing;
  elsif v_period in ('days_30','annual') then
    insert into studioflow_commercial.subscription_notification_queue(owner_id,workspace_term_id,notice_type,scheduled_for)
    values
      (new.owner_id,new.id,'subscription_expiring_7_days',greatest(now(),new.ends_at-interval '7 days')),
      (new.owner_id,new.id,'subscription_expired',new.ends_at)
    on conflict(workspace_term_id,notice_type) do nothing;
  end if;
  return new;
end
$function$;

drop trigger if exists subscription_term_notifications on studioflow_commercial.workspace_terms;
create trigger subscription_term_notifications after insert on studioflow_commercial.workspace_terms
for each row execute function studioflow_commercial.schedule_subscription_term_notifications();

create or replace function studioflow_private.dispatch_subscription_notifications()
returns integer language plpgsql security definer set search_path to ''
as $function$
declare v_notice record; v_email text; v_title text; v_message text; v_count integer:=0;
begin
  for v_notice in
    select q.id,q.owner_id,q.workspace_term_id,q.notice_type,p.plan_key,t.ends_at
      from studioflow_commercial.subscription_notification_queue q
      join studioflow_commercial.workspace_terms t on t.id=q.workspace_term_id and t.owner_id=q.owner_id
      join studioflow_commercial.plan_versions p on p.id=t.plan_version_id
     where q.status in ('pending','failed') and q.scheduled_for<=now()
     order by q.scheduled_for
     limit 100
     for update of q skip locked
  loop
    select coalesce(u.email,'') into v_email from auth.users u where u.id=v_notice.owner_id;
    v_title:=case v_notice.notice_type
      when 'trial_expiring_3_days' then 'Your NEXORA trial ends in 3 days'
      when 'trial_expired' then 'Your NEXORA trial has ended'
      when 'subscription_expiring_7_days' then 'Your NEXORA subscription renews in 7 days'
      else 'Your NEXORA subscription has expired'
    end;
    v_message:=case v_notice.notice_type
      when 'trial_expiring_3_days' then 'Your '||upper(v_notice.plan_key)||' trial ends on '||to_char(v_notice.ends_at at time zone 'Asia/Kolkata','DD Mon YYYY')||'. Choose a paid plan to keep paid features.'
      when 'trial_expired' then 'Your trial has ended. Your account now uses its server-resolved post-trial entitlements. No automatic payment was taken.'
      when 'subscription_expiring_7_days' then 'Your '||upper(v_notice.plan_key)||' subscription reaches its term end on '||to_char(v_notice.ends_at at time zone 'Asia/Kolkata','DD Mon YYYY')||'. Renew or change your plan before expiry.'
      else 'Your subscription term has expired. Your access now follows the current server-resolved freemium entitlements.'
    end;
    insert into public.in_app_notifications(owner_id,user_email,title,message,is_read,created_at)
    values(v_notice.owner_id,v_email,v_title,v_message,false,now());
    update studioflow_commercial.subscription_notification_queue
       set status='sent',attempts=attempts+1,delivered_at=now(),last_error=null
     where id=v_notice.id;
    v_count:=v_count+1;
  end loop;
  return v_count;
end
$function$;

-- Owner billing RPC includes cancellation state, upcoming notifications, invoices, refunds and credit notes.
CREATE OR REPLACE FUNCTION studioflow_private.owner_billing()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare

    actor uuid := auth.uid();

    current_term jsonb;
    subscription_history jsonb;
    payment_history jsonb;
    billing_details jsonb;
    effective jsonb;

    active_staff integer;
    subscription_status text;

begin

    -- Only authenticated workspace owners.

    if actor is null
        or not public.studioflow_is_salon_owner(actor)
    then

        raise exception 'WORKSPACE_ACCESS_DENIED'
            using errcode = '42501';

    end if;


    -- Read current subscription.

    select jsonb_build_object(

        'id', t.id,

        'plan_key', p.plan_key,

        'version', p.version,

        'billing_period', p.billing_period,

        'price_paise', p.price_paise,

        'currency', p.currency,

        'starts_at', t.starts_at,

        'ends_at', t.ends_at,

        'remaining_days',

        case
            when t.ends_at is null
            then null

            else greatest(
                0,
                ceil(
                    extract(
                        epoch from (t.ends_at - now())
                    ) / 86400
                )
            )
        end

    )

    into current_term

    from studioflow_commercial.active_workspace_term(
        actor,
        now()
    ) t

    join studioflow_commercial.plan_versions p
        on p.id = t.plan_version_id;


    -- Resolve subscription status.

    if current_term is not null then

        subscription_status :=

            case

                when current_term->>'billing_period'
                    = 'trial'
                then 'trial'

                else 'active'

            end;

    elsif exists (

        select 1

        from studioflow_commercial.workspace_terms

        where owner_id = actor
          and starts_at <= now()

    ) then

        subscription_status := 'expired';

    else

        subscription_status := 'legacy';

    end if;


    -- Effective plan permissions.

    effective :=
        studioflow_commercial.effective_entitlements(
            actor
        );


    -- Read subscription history.

    select coalesce(

        jsonb_agg(
            to_jsonb(h)
            order by h.starts_at desc
        ),

        '[]'::jsonb

    )

    into subscription_history

    from (

        select

            t.id,
            p.plan_key,
            p.version,
            p.billing_period,
            p.price_paise,
            p.currency,
            t.starts_at,
            t.ends_at

        from studioflow_commercial.workspace_terms t

        join studioflow_commercial.plan_versions p
            on p.id = t.plan_version_id

        where t.owner_id = actor

        order by t.starts_at desc

        limit 100

    ) h;


    -- Verified subscription payment history.

    select coalesce(

        jsonb_agg(
            to_jsonb(h)
            order by h.verified_at desc, h.id desc
        ),

        '[]'::jsonb

    )

    into payment_history

    from (

        select

            e.id,

            e.provider,

            e.provider_reference,

            e.entry_kind,

            e.amount_paise,

            e.currency,

            e.verified_at,

            e.workspace_term_id,

            p.plan_key,

            p.billing_period

        from
            studioflow_commercial.subscription_payment_events e

        join studioflow_commercial.workspace_terms t

            on t.id = e.workspace_term_id

            and t.owner_id = e.owner_id

        join studioflow_commercial.plan_versions p

            on p.id = t.plan_version_id

        where e.owner_id = actor

        order by e.verified_at desc, e.id desc

        limit 100

    ) h;


    -- Current active employee usage.

    select count(*)

    into active_staff

    from public.studioflow_staff_members

    where owner_id = actor

      and user_id <> actor

      and is_active = true;


    -- Owner billing profile.

    select to_jsonb(b) - 'owner_id'

    into billing_details

    from studioflow_commercial.billing_profiles b

    where b.owner_id = actor;


    -- Return real database records.

    return jsonb_build_object(

        'status',
        subscription_status,

        'current_term',
        current_term,

        'entitlements',
        effective,

        'trial_eligible',
        studioflow_commercial.trial_eligible(actor),

        'history',
        subscription_history,

        'payments',
        payment_history,

        'billing_profile',
        billing_details,

        'usage',

        jsonb_build_object(

            'active_staff',
            active_staff,

            'staff_limit',

            effective
                -> 'limits'
                -> 'active_staff'
                -> 'maximum'

        ),

        'commission_bps',

        case
            when effective->>'commission_bps' = '0'
            then 0
            else null
        end

,
        'cancellation',
        (
          select jsonb_build_object(
            'requested_at', c.created_at,
            'effective_at', c.effective_at,
            'reason', c.reason
          )
          from studioflow_commercial.subscription_cancellation_events c
          where c.owner_id = actor
            and c.workspace_term_id = (current_term->>'id')::uuid
            and c.action = 'requested'
          order by c.created_at desc
          limit 1
        ),
        'upcoming_notifications',
        coalesce((
          select jsonb_agg(to_jsonb(q) order by q.scheduled_for)
          from (
            select n.id,n.notice_type,n.scheduled_for,n.status
            from studioflow_commercial.subscription_notification_queue n
            where n.owner_id = actor
              and n.status in ('pending','failed')
            order by n.scheduled_for
            limit 10
          ) q
        ), '[]'::jsonb),
        'invoices',
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id,
            'invoice_number', i.invoice_number,
            'invoice_type', i.invoice_type,
            'environment', i.environment,
            'gross_paise', i.gross_paise,
            'currency', i.currency,
            'issued_at', i.issued_at,
            'pdf_available', i.pdf_storage_path is not null
          ) order by i.issued_at desc)
          from (
            select id,invoice_number,invoice_type,environment,gross_paise,currency,issued_at,pdf_storage_path
            from studioflow_commercial.subscription_invoices
            where owner_id = actor
            order by issued_at desc
            limit 100
          ) i
        ), '[]'::jsonb),
        'credit_notes',
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id,
            'credit_note_number', c.credit_note_number,
            'invoice_id', c.invoice_id,
            'gross_paise', c.gross_paise,
            'issued_at', c.issued_at
          ) order by c.issued_at desc)
          from (
            select id,credit_note_number,invoice_id,gross_paise,issued_at
            from studioflow_commercial.subscription_credit_notes
            where owner_id = actor
            order by issued_at desc
            limit 100
          ) c
        ), '[]'::jsonb),
        'refunds',
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.id,
            'provider_refund_id', r.provider_refund_id,
            'status', r.status,
            'amount_paise', r.amount_paise,
            'created_at', r.created_at
          ) order by r.created_at desc)
          from (
            select id,provider_refund_id,status,amount_paise,created_at
            from studioflow_commercial.subscription_refunds
            where owner_id = actor
            order by created_at desc
            limit 100
          ) r
        ), '[]'::jsonb)    );

end;
$function$
;

-- Functions execute only through the intended service-role or authenticated-owner path.
revoke all on function studioflow_commercial.get_subscription_payment_context(text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.get_subscription_invoice_for_payment(text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.get_subscription_invoice_download(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.get_subscription_credit_note_download(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.claim_subscription_webhook_event(text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.finish_subscription_webhook_event(text,boolean,text) from public,anon,authenticated,service_role;
revoke all on function public.record_subscription_payment_attempt(uuid,text,text,bigint,text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.record_subscription_refund(text,text,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function public.reserve_subscription_invoice_number(text,text) from public,anon,authenticated,service_role;
revoke all on function public.record_subscription_invoice(text,uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,text,text,text,integer,bigint,bigint,bigint,bigint,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function public.record_subscription_credit_note(text,uuid,uuid,text,bigint,bigint,bigint,bigint,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function public.get_subscription_payment_context(text) from public,anon,authenticated,service_role;
revoke all on function public.get_subscription_invoice_for_payment(text) from public,anon,authenticated,service_role;
revoke all on function public.get_subscription_invoice_download(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.get_subscription_credit_note_download(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.claim_subscription_webhook_event(text,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_payment_attempt(uuid,text,text,bigint,text,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_refund(text,text,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.reserve_subscription_invoice_number(text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_invoice(text,uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,text,text,text,integer,bigint,bigint,bigint,bigint,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_credit_note(text,uuid,uuid,text,bigint,bigint,bigint,bigint,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_private.request_subscription_cancellation(uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.studioflow_request_subscription_cancellation(uuid,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_private.dispatch_subscription_notifications() from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_term_event() from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.schedule_subscription_term_notifications() from public,anon,authenticated,service_role;

grant execute on function studioflow_commercial.get_subscription_payment_context(text) to service_role;
grant execute on function studioflow_commercial.get_subscription_invoice_for_payment(text) to service_role;
grant execute on function studioflow_commercial.get_subscription_invoice_download(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.get_subscription_credit_note_download(uuid,uuid) to service_role;
grant execute on function public.claim_subscription_webhook_event(text,text,text) to service_role;
grant execute on function public.finish_subscription_webhook_event(text,boolean,text) to service_role;
grant execute on function public.record_subscription_payment_attempt(uuid,text,text,bigint,text,text,text) to service_role;
grant execute on function public.record_subscription_refund(text,text,bigint,text,text) to service_role;
grant execute on function public.reserve_subscription_invoice_number(text,text) to service_role;
grant execute on function public.record_subscription_invoice(text,uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,text,text,text,integer,bigint,bigint,bigint,bigint,bigint,text,text) to service_role;
grant execute on function public.record_subscription_credit_note(text,uuid,uuid,text,bigint,bigint,bigint,bigint,bigint,text,text) to service_role;
grant execute on function public.get_subscription_payment_context(text) to service_role;
grant execute on function public.get_subscription_invoice_for_payment(text) to service_role;
grant execute on function public.get_subscription_invoice_download(uuid,uuid) to service_role;
grant execute on function public.get_subscription_credit_note_download(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.claim_subscription_webhook_event(text,text,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_payment_attempt(uuid,text,text,bigint,text,text,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_refund(text,text,bigint,text,text) to service_role;
grant execute on function studioflow_commercial.reserve_subscription_invoice_number(text,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_invoice(text,uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,text,text,text,integer,bigint,bigint,bigint,bigint,bigint,text,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_credit_note(text,uuid,uuid,text,bigint,bigint,bigint,bigint,bigint,text,text) to service_role;
grant execute on function studioflow_private.request_subscription_cancellation(uuid,text) to authenticated,service_role;
grant execute on function public.studioflow_request_subscription_cancellation(uuid,text) to authenticated,service_role;
grant execute on function studioflow_private.dispatch_subscription_notifications() to service_role,postgres;
grant execute on function studioflow_commercial.record_subscription_term_event() to service_role;
grant execute on function studioflow_commercial.schedule_subscription_term_notifications() to service_role;

-- The notification dispatcher is database-local and contains no API secret.
do $$
begin
  begin
    perform cron.unschedule('studioflow-subscription-notifications');
  exception when others then
    null;
  end;
  perform cron.schedule('studioflow-subscription-notifications','*/15 * * * *',
    'select studioflow_private.dispatch_subscription_notifications()');
end
$$;

commit;
 then
    raise exception 'INVALID_PAYMENT_REFERENCE';
  end if;
  select jsonb_build_object(
    'payment_event_id',e.id,
    'owner_id',e.owner_id,
    'workspace_term_id',e.workspace_term_id,
    'provider_reference',e.provider_reference,
    'amount_paise',e.amount_paise,
    'currency',e.currency,
    'verified_at',e.verified_at,
    'plan_key',p.plan_key,
    'billing_period',p.billing_period,
    'billing_profile',to_jsonb(b)-'owner_id'
  ) into v_result
  from studioflow_commercial.subscription_payment_events e
  join studioflow_commercial.workspace_terms t
    on t.id=e.workspace_term_id and t.owner_id=e.owner_id
  join studioflow_commercial.plan_versions p
    on p.id=t.plan_version_id
  left join studioflow_commercial.billing_profiles b
    on b.owner_id=e.owner_id
  where e.provider='razorpay'
    and e.provider_reference=p_provider_payment_id
    and e.entry_kind='capture'
  limit 1;
  return v_result;
end
$function$;

create or replace function studioflow_commercial.get_subscription_invoice_for_payment(
  p_provider_payment_id text
) returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_result jsonb;
begin
  select jsonb_build_object(
    'id',i.id,
    'invoice_number',i.invoice_number,
    'owner_id',i.owner_id,
    'workspace_term_id',i.workspace_term_id,
    'payment_event_id',i.payment_event_id,
    'environment',i.environment,
    'issuer_snapshot',i.issuer_snapshot,
    'recipient_snapshot',i.recipient_snapshot,
    'service_snapshot',i.service_snapshot,
    'sac_code',i.sac_code,
    'place_of_supply_state_code',i.place_of_supply_state_code,
    'supply_kind',i.supply_kind,
    'tax_rate_bps',i.tax_rate_bps,
    'taxable_paise',i.taxable_paise,
    'cgst_paise',i.cgst_paise,
    'sgst_paise',i.sgst_paise,
    'igst_paise',i.igst_paise,
    'gross_paise',i.gross_paise,
    'currency',i.currency
  ) into v_result
  from studioflow_commercial.subscription_invoices i
  join studioflow_commercial.subscription_payment_events e
    on e.id=i.payment_event_id
  where e.provider='razorpay'
    and e.provider_reference=p_provider_payment_id
    and e.entry_kind='capture'
  limit 1;
  return v_result;
end
$function$;

create or replace function studioflow_commercial.get_subscription_invoice_download(
  p_owner_id uuid,p_invoice_id uuid
) returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object(
    'bucket',pdf_bucket,'path',pdf_storage_path,'sha256',pdf_sha256,
    'invoice_number',invoice_number,'environment',environment
  )
  from studioflow_commercial.subscription_invoices
  where owner_id=p_owner_id and id=p_invoice_id
$function$;

create or replace function studioflow_commercial.get_subscription_credit_note_download(
  p_owner_id uuid,p_credit_note_id uuid
) returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object(
    'bucket',pdf_bucket,'path',pdf_storage_path,'sha256',pdf_sha256,
    'credit_note_number',credit_note_number,'environment',environment
  )
  from studioflow_commercial.subscription_credit_notes
  where owner_id=p_owner_id and id=p_credit_note_id
$function$;

-- PostgREST exposes public functions only; these thin wrappers preserve the
-- private commercial schema and grant service access without browser table access.
create or replace function public.claim_subscription_webhook_event(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.claim_subscription_webhook_event(p_provider_event_id,p_event_type,p_payload_sha256) $function$;

create or replace function public.finish_subscription_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.finish_subscription_webhook_event(p_provider_event_id,p_processed,p_error) $function$;

create or replace function public.record_subscription_payment_attempt(
  p_order_id uuid,p_provider_payment_id text,p_status text,p_amount_paise bigint,
  p_currency text default 'INR',p_error_code text default null,p_error_description text default null
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.record_subscription_payment_attempt(p_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,p_error_code,p_error_description) $function$;

create or replace function public.record_subscription_refund(
  p_provider_refund_id text,p_provider_payment_id text,p_amount_paise bigint,p_status text,p_reason text default null
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.record_subscription_refund(p_provider_refund_id,p_provider_payment_id,p_amount_paise,p_status,p_reason) $function$;

create or replace function public.reserve_subscription_invoice_number(
  p_prefix text,p_financial_year text
) returns text language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.reserve_subscription_invoice_number(p_prefix,p_financial_year) $function$;

create or replace function public.record_subscription_invoice(
  p_invoice_number text,p_owner_id uuid,p_workspace_term_id uuid,p_payment_event_id uuid,
  p_invoice_type text,p_environment text,p_issuer_snapshot jsonb,p_recipient_snapshot jsonb,
  p_service_snapshot jsonb,p_sac_code text,p_place_of_supply_state_code text,p_supply_kind text,
  p_tax_rate_bps integer,p_taxable_paise bigint,p_cgst_paise bigint,p_sgst_paise bigint,
  p_igst_paise bigint,p_gross_paise bigint,p_pdf_storage_path text,p_pdf_sha256 text
) returns jsonb language sql security invoker set search_path to ''
as $function$
select studioflow_commercial.record_subscription_invoice(
  p_invoice_number,p_owner_id,p_workspace_term_id,p_payment_event_id,p_invoice_type,p_environment,
  p_issuer_snapshot,p_recipient_snapshot,p_service_snapshot,p_sac_code,p_place_of_supply_state_code,
  p_supply_kind,p_tax_rate_bps,p_taxable_paise,p_cgst_paise,p_sgst_paise,p_igst_paise,p_gross_paise,
  p_pdf_storage_path,p_pdf_sha256
)
$function$;

create or replace function public.record_subscription_credit_note(
  p_credit_note_number text,p_invoice_id uuid,p_refund_id uuid,p_reason text,
  p_taxable_paise bigint,p_cgst_paise bigint,p_sgst_paise bigint,p_igst_paise bigint,
  p_gross_paise bigint,p_pdf_storage_path text,p_pdf_sha256 text
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.record_subscription_credit_note(p_credit_note_number,p_invoice_id,p_refund_id,p_reason,p_taxable_paise,p_cgst_paise,p_sgst_paise,p_igst_paise,p_gross_paise,p_pdf_storage_path,p_pdf_sha256) $function$;

create or replace function public.get_subscription_payment_context(
  p_provider_payment_id text
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.get_subscription_payment_context(p_provider_payment_id) $function$;

create or replace function public.get_subscription_invoice_for_payment(
  p_provider_payment_id text
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.get_subscription_invoice_for_payment(p_provider_payment_id) $function$;

create or replace function public.get_subscription_invoice_download(
  p_owner_id uuid,p_invoice_id uuid
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.get_subscription_invoice_download(p_owner_id,p_invoice_id) $function$;

create or replace function public.get_subscription_credit_note_download(
  p_owner_id uuid,p_credit_note_id uuid
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.get_subscription_credit_note_download(p_owner_id,p_credit_note_id) $function$;

-- Cancellation is scheduled for the existing term end. It never rewrites terms or auto-refunds.
create or replace function studioflow_private.request_subscription_cancellation(
  p_term_id uuid,p_reason text default 'owner_request'
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare actor uuid:=auth.uid(); v_term studioflow_commercial.workspace_terms%rowtype;
        v_row studioflow_commercial.subscription_cancellation_events%rowtype;
begin
  if actor is null or not public.studioflow_is_salon_owner(actor) then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode='42501';
  end if;
  select t.* into v_term
    from studioflow_commercial.workspace_terms t
   where t.id=p_term_id and t.owner_id=actor
     and t.starts_at<=now() and t.ends_at>now()
   for update;
  if not found then raise exception 'ACTIVE_SUBSCRIPTION_NOT_FOUND'; end if;
  insert into studioflow_commercial.subscription_cancellation_events(
    owner_id,workspace_term_id,action,reason,effective_at
  ) values (
    actor,p_term_id,'requested',left(coalesce(p_reason,'owner_request'),100),v_term.ends_at
  ) on conflict(owner_id,workspace_term_id,action) do nothing;
  select * into v_row from studioflow_commercial.subscription_cancellation_events
   where owner_id=actor and workspace_term_id=p_term_id and action='requested';
  insert into studioflow_commercial.subscription_lifecycle_events(
    owner_id,workspace_term_id,event_type,event_payload
  ) values (
    actor,p_term_id,'cancellation_requested',
    jsonb_build_object('effective_at',v_term.ends_at,'reason',v_row.reason)
  ) on conflict do nothing;
  return jsonb_build_object('success',true,'effective_at',v_row.effective_at,'requested_at',v_row.created_at);
end
$function$;

create or replace function public.studioflow_request_subscription_cancellation(
  p_term_id uuid,p_reason text default 'owner_request'
) returns jsonb language sql set search_path to ''
as $function$
  select studioflow_private.request_subscription_cancellation(p_term_id,p_reason);
$function$;

-- Record renewal/upgrade/downgrade as appended terms, never as in-place term mutation.
create or replace function studioflow_commercial.record_subscription_term_event()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_new studioflow_commercial.plan_versions%rowtype;
        v_old studioflow_commercial.plan_versions%rowtype;
        v_old_term studioflow_commercial.workspace_terms%rowtype;
        v_type text;
begin
  select * into v_new from studioflow_commercial.plan_versions where id=new.plan_version_id;
  select * into v_old_term from studioflow_commercial.active_workspace_term(new.owner_id,new.starts_at - interval '1 millisecond');
  if v_old_term.id is null then
    v_type:=case when v_new.billing_period='trial' then 'trial_started' else 'subscription_started' end;
  else
    select * into v_old from studioflow_commercial.plan_versions where id=v_old_term.plan_version_id;
    v_type:=case
      when v_old.plan_key=v_new.plan_key then 'renewal_scheduled'
      when v_new.price_paise>v_old.price_paise then 'upgrade_scheduled'
      else 'downgrade_scheduled'
    end;
  end if;
  insert into studioflow_commercial.subscription_lifecycle_events(owner_id,workspace_term_id,event_type,event_payload)
  values(new.owner_id,new.id,v_type,jsonb_build_object('plan_key',v_new.plan_key,'billing_period',v_new.billing_period,'starts_at',new.starts_at,'ends_at',new.ends_at));
  return new;
end
$function$;

drop trigger if exists subscription_term_lifecycle_event on studioflow_commercial.workspace_terms;
create trigger subscription_term_lifecycle_event after insert on studioflow_commercial.workspace_terms
for each row execute function studioflow_commercial.record_subscription_term_event();

-- Schedule an in-app reminder at 3/7 days before expiry and on expiry itself.
create or replace function studioflow_commercial.schedule_subscription_term_notifications()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_period text;
begin
  select billing_period into v_period from studioflow_commercial.plan_versions where id=new.plan_version_id;
  if new.ends_at is null then return new; end if;
  if v_period='trial' then
    insert into studioflow_commercial.subscription_notification_queue(owner_id,workspace_term_id,notice_type,scheduled_for)
    values
      (new.owner_id,new.id,'trial_expiring_3_days',greatest(now(),new.ends_at-interval '3 days')),
      (new.owner_id,new.id,'trial_expired',new.ends_at)
    on conflict(workspace_term_id,notice_type) do nothing;
  elsif v_period in ('days_30','annual') then
    insert into studioflow_commercial.subscription_notification_queue(owner_id,workspace_term_id,notice_type,scheduled_for)
    values
      (new.owner_id,new.id,'subscription_expiring_7_days',greatest(now(),new.ends_at-interval '7 days')),
      (new.owner_id,new.id,'subscription_expired',new.ends_at)
    on conflict(workspace_term_id,notice_type) do nothing;
  end if;
  return new;
end
$function$;

drop trigger if exists subscription_term_notifications on studioflow_commercial.workspace_terms;
create trigger subscription_term_notifications after insert on studioflow_commercial.workspace_terms
for each row execute function studioflow_commercial.schedule_subscription_term_notifications();

create or replace function studioflow_private.dispatch_subscription_notifications()
returns integer language plpgsql security definer set search_path to ''
as $function$
declare v_notice record; v_email text; v_title text; v_message text; v_count integer:=0;
begin
  for v_notice in
    select q.id,q.owner_id,q.workspace_term_id,q.notice_type,p.plan_key,t.ends_at
      from studioflow_commercial.subscription_notification_queue q
      join studioflow_commercial.workspace_terms t on t.id=q.workspace_term_id and t.owner_id=q.owner_id
      join studioflow_commercial.plan_versions p on p.id=t.plan_version_id
     where q.status in ('pending','failed') and q.scheduled_for<=now()
     order by q.scheduled_for
     limit 100
     for update of q skip locked
  loop
    select coalesce(u.email,'') into v_email from auth.users u where u.id=v_notice.owner_id;
    v_title:=case v_notice.notice_type
      when 'trial_expiring_3_days' then 'Your NEXORA trial ends in 3 days'
      when 'trial_expired' then 'Your NEXORA trial has ended'
      when 'subscription_expiring_7_days' then 'Your NEXORA subscription renews in 7 days'
      else 'Your NEXORA subscription has expired'
    end;
    v_message:=case v_notice.notice_type
      when 'trial_expiring_3_days' then 'Your '||upper(v_notice.plan_key)||' trial ends on '||to_char(v_notice.ends_at at time zone 'Asia/Kolkata','DD Mon YYYY')||'. Choose a paid plan to keep paid features.'
      when 'trial_expired' then 'Your trial has ended. Your account now uses its server-resolved post-trial entitlements. No automatic payment was taken.'
      when 'subscription_expiring_7_days' then 'Your '||upper(v_notice.plan_key)||' subscription reaches its term end on '||to_char(v_notice.ends_at at time zone 'Asia/Kolkata','DD Mon YYYY')||'. Renew or change your plan before expiry.'
      else 'Your subscription term has expired. Your access now follows the current server-resolved freemium entitlements.'
    end;
    insert into public.in_app_notifications(owner_id,user_email,title,message,is_read,created_at)
    values(v_notice.owner_id,v_email,v_title,v_message,false,now());
    update studioflow_commercial.subscription_notification_queue
       set status='sent',attempts=attempts+1,delivered_at=now(),last_error=null
     where id=v_notice.id;
    v_count:=v_count+1;
  end loop;
  return v_count;
end
$function$;

-- Owner billing RPC includes cancellation state, upcoming notifications, invoices, refunds and credit notes.
CREATE OR REPLACE FUNCTION studioflow_private.owner_billing()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare

    actor uuid := auth.uid();

    current_term jsonb;
    subscription_history jsonb;
    payment_history jsonb;
    billing_details jsonb;
    effective jsonb;

    active_staff integer;
    subscription_status text;

begin

    -- Only authenticated workspace owners.

    if actor is null
        or not public.studioflow_is_salon_owner(actor)
    then

        raise exception 'WORKSPACE_ACCESS_DENIED'
            using errcode = '42501';

    end if;


    -- Read current subscription.

    select jsonb_build_object(

        'id', t.id,

        'plan_key', p.plan_key,

        'version', p.version,

        'billing_period', p.billing_period,

        'price_paise', p.price_paise,

        'currency', p.currency,

        'starts_at', t.starts_at,

        'ends_at', t.ends_at,

        'remaining_days',

        case
            when t.ends_at is null
            then null

            else greatest(
                0,
                ceil(
                    extract(
                        epoch from (t.ends_at - now())
                    ) / 86400
                )
            )
        end

    )

    into current_term

    from studioflow_commercial.active_workspace_term(
        actor,
        now()
    ) t

    join studioflow_commercial.plan_versions p
        on p.id = t.plan_version_id;


    -- Resolve subscription status.

    if current_term is not null then

        subscription_status :=

            case

                when current_term->>'billing_period'
                    = 'trial'
                then 'trial'

                else 'active'

            end;

    elsif exists (

        select 1

        from studioflow_commercial.workspace_terms

        where owner_id = actor
          and starts_at <= now()

    ) then

        subscription_status := 'expired';

    else

        subscription_status := 'legacy';

    end if;


    -- Effective plan permissions.

    effective :=
        studioflow_commercial.effective_entitlements(
            actor
        );


    -- Read subscription history.

    select coalesce(

        jsonb_agg(
            to_jsonb(h)
            order by h.starts_at desc
        ),

        '[]'::jsonb

    )

    into subscription_history

    from (

        select

            t.id,
            p.plan_key,
            p.version,
            p.billing_period,
            p.price_paise,
            p.currency,
            t.starts_at,
            t.ends_at

        from studioflow_commercial.workspace_terms t

        join studioflow_commercial.plan_versions p
            on p.id = t.plan_version_id

        where t.owner_id = actor

        order by t.starts_at desc

        limit 100

    ) h;


    -- Verified subscription payment history.

    select coalesce(

        jsonb_agg(
            to_jsonb(h)
            order by h.verified_at desc, h.id desc
        ),

        '[]'::jsonb

    )

    into payment_history

    from (

        select

            e.id,

            e.provider,

            e.provider_reference,

            e.entry_kind,

            e.amount_paise,

            e.currency,

            e.verified_at,

            e.workspace_term_id,

            p.plan_key,

            p.billing_period

        from
            studioflow_commercial.subscription_payment_events e

        join studioflow_commercial.workspace_terms t

            on t.id = e.workspace_term_id

            and t.owner_id = e.owner_id

        join studioflow_commercial.plan_versions p

            on p.id = t.plan_version_id

        where e.owner_id = actor

        order by e.verified_at desc, e.id desc

        limit 100

    ) h;


    -- Current active employee usage.

    select count(*)

    into active_staff

    from public.studioflow_staff_members

    where owner_id = actor

      and user_id <> actor

      and is_active = true;


    -- Owner billing profile.

    select to_jsonb(b) - 'owner_id'

    into billing_details

    from studioflow_commercial.billing_profiles b

    where b.owner_id = actor;


    -- Return real database records.

    return jsonb_build_object(

        'status',
        subscription_status,

        'current_term',
        current_term,

        'entitlements',
        effective,

        'trial_eligible',
        studioflow_commercial.trial_eligible(actor),

        'history',
        subscription_history,

        'payments',
        payment_history,

        'billing_profile',
        billing_details,

        'usage',

        jsonb_build_object(

            'active_staff',
            active_staff,

            'staff_limit',

            effective
                -> 'limits'
                -> 'active_staff'
                -> 'maximum'

        ),

        'commission_bps',

        case
            when effective->>'commission_bps' = '0'
            then 0
            else null
        end

,
        'cancellation',
        (
          select jsonb_build_object(
            'requested_at', c.created_at,
            'effective_at', c.effective_at,
            'reason', c.reason
          )
          from studioflow_commercial.subscription_cancellation_events c
          where c.owner_id = actor
            and c.workspace_term_id = (current_term->>'id')::uuid
            and c.action = 'requested'
          order by c.created_at desc
          limit 1
        ),
        'upcoming_notifications',
        coalesce((
          select jsonb_agg(to_jsonb(q) order by q.scheduled_for)
          from (
            select n.id,n.notice_type,n.scheduled_for,n.status
            from studioflow_commercial.subscription_notification_queue n
            where n.owner_id = actor
              and n.status in ('pending','failed')
            order by n.scheduled_for
            limit 10
          ) q
        ), '[]'::jsonb),
        'invoices',
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id,
            'invoice_number', i.invoice_number,
            'invoice_type', i.invoice_type,
            'environment', i.environment,
            'gross_paise', i.gross_paise,
            'currency', i.currency,
            'issued_at', i.issued_at,
            'pdf_available', i.pdf_storage_path is not null
          ) order by i.issued_at desc)
          from (
            select id,invoice_number,invoice_type,environment,gross_paise,currency,issued_at,pdf_storage_path
            from studioflow_commercial.subscription_invoices
            where owner_id = actor
            order by issued_at desc
            limit 100
          ) i
        ), '[]'::jsonb),
        'credit_notes',
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id,
            'credit_note_number', c.credit_note_number,
            'invoice_id', c.invoice_id,
            'gross_paise', c.gross_paise,
            'issued_at', c.issued_at
          ) order by c.issued_at desc)
          from (
            select id,credit_note_number,invoice_id,gross_paise,issued_at
            from studioflow_commercial.subscription_credit_notes
            where owner_id = actor
            order by issued_at desc
            limit 100
          ) c
        ), '[]'::jsonb),
        'refunds',
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.id,
            'provider_refund_id', r.provider_refund_id,
            'status', r.status,
            'amount_paise', r.amount_paise,
            'created_at', r.created_at
          ) order by r.created_at desc)
          from (
            select id,provider_refund_id,status,amount_paise,created_at
            from studioflow_commercial.subscription_refunds
            where owner_id = actor
            order by created_at desc
            limit 100
          ) r
        ), '[]'::jsonb)    );

end;
$function$
;

-- Functions execute only through the intended service-role or authenticated-owner path.
revoke all on function studioflow_commercial.claim_subscription_webhook_event(text,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_payment_attempt(uuid,text,text,bigint,text,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_refund(text,text,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.reserve_subscription_invoice_number(text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_invoice(text,uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,text,text,text,integer,bigint,bigint,bigint,bigint,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_credit_note(text,uuid,uuid,text,bigint,bigint,bigint,bigint,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_private.request_subscription_cancellation(uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.studioflow_request_subscription_cancellation(uuid,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_private.dispatch_subscription_notifications() from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_subscription_term_event() from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.schedule_subscription_term_notifications() from public,anon,authenticated,service_role;

grant execute on function studioflow_commercial.claim_subscription_webhook_event(text,text,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_payment_attempt(uuid,text,text,bigint,text,text,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_refund(text,text,bigint,text,text) to service_role;
grant execute on function studioflow_commercial.reserve_subscription_invoice_number(text,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_invoice(text,uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,text,text,text,integer,bigint,bigint,bigint,bigint,bigint,text,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_credit_note(text,uuid,uuid,text,bigint,bigint,bigint,bigint,bigint,text,text) to service_role;
grant execute on function studioflow_private.request_subscription_cancellation(uuid,text) to authenticated,service_role;
grant execute on function public.studioflow_request_subscription_cancellation(uuid,text) to authenticated,service_role;
grant execute on function studioflow_private.dispatch_subscription_notifications() to service_role,postgres;
grant execute on function studioflow_commercial.record_subscription_term_event() to service_role;
grant execute on function studioflow_commercial.schedule_subscription_term_notifications() to service_role;

-- The notification dispatcher is database-local and contains no API secret.
do $$
begin
  begin
    perform cron.unschedule('studioflow-subscription-notifications');
  exception when others then
    null;
  end;
  perform cron.schedule('studioflow-subscription-notifications','*/15 * * * *',
    'select studioflow_private.dispatch_subscription_notifications()');
end
$$;

commit;
