begin;

-- Booking invoices are separate from StudioFlow subscription invoices. Records
-- are tenant-scoped, immutable, and accessible to the service-role Edge Function
-- only. The migration is intentionally not applied to the production project.
create table if not exists studioflow_commercial.booking_invoice_settings (
  owner_id uuid primary key references public.studioflow_accounts(user_id) on delete cascade,
  sac_code text,
  tax_rate_bps integer,
  prices_include_tax boolean,
  tax_details_confirmed boolean not null default false,
  auto_issue_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  check (sac_code is null or sac_code ~ '^[0-9]{6}$'),
  check (tax_rate_bps is null or tax_rate_bps between 1 and 10000)
);

create table if not exists studioflow_commercial.booking_invoice_preferences (
  owner_id uuid not null references public.studioflow_accounts(user_id) on delete cascade,
  booking_id uuid not null references public.studioflow_bookings(id) on delete cascade,
  auto_enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, booking_id)
);

create or replace function studioflow_commercial.seed_booking_invoice_preference()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_enabled boolean := false;
begin
  select coalesce(s.auto_issue_enabled,false) into v_enabled
    from studioflow_commercial.booking_invoice_settings s
   where s.owner_id = new.owner_id;
  if coalesce(v_enabled,false) then
    insert into studioflow_commercial.booking_invoice_preferences(owner_id,booking_id,auto_enabled)
    values(new.owner_id,new.id,true)
    on conflict(owner_id,booking_id) do nothing;
  end if;
  return new;
end;
$function$;

revoke all on function studioflow_commercial.seed_booking_invoice_preference() from public,anon,authenticated,service_role;
drop trigger if exists studioflow_seed_booking_invoice_preference on public.studioflow_bookings;
create trigger studioflow_seed_booking_invoice_preference
after insert on public.studioflow_bookings
for each row execute function studioflow_commercial.seed_booking_invoice_preference();

create table if not exists studioflow_commercial.booking_invoice_counters (
  owner_id uuid not null references public.studioflow_accounts(user_id) on delete cascade,
  document_prefix text not null check (document_prefix in ('E','I','C')),
  financial_year text not null check (financial_year ~ '^[0-9]{4}-[0-9]{2}$'),
  last_number bigint not null default 0 check (last_number >= 0),
  updated_at timestamptz not null default now(),
  primary key (owner_id, document_prefix, financial_year)
);

create table if not exists studioflow_commercial.booking_invoice_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  booking_id uuid not null references public.studioflow_bookings(id),
  document_type text not null check (document_type in ('proforma','tax_invoice','credit_note')),
  document_number text not null unique check (char_length(document_number) between 1 and 16),
  revision integer not null default 1 check (revision > 0),
  environment text not null check (environment = 'test'),
  original_document_id uuid references studioflow_commercial.booking_invoice_documents(id),
  refund_provider_id text,
  adjustment_reason text,
  issuer_snapshot jsonb not null check (jsonb_typeof(issuer_snapshot) = 'object'),
  recipient_snapshot jsonb not null check (jsonb_typeof(recipient_snapshot) = 'object'),
  line_items jsonb not null check (jsonb_typeof(line_items) = 'array'),
  tax_snapshot jsonb not null check (jsonb_typeof(tax_snapshot) = 'object'),
  payment_snapshot jsonb not null check (jsonb_typeof(payment_snapshot) = 'object'),
  taxable_paise bigint not null check (taxable_paise >= 0),
  cgst_paise bigint not null default 0 check (cgst_paise >= 0),
  sgst_paise bigint not null default 0 check (sgst_paise >= 0),
  igst_paise bigint not null default 0 check (igst_paise >= 0),
  gross_paise bigint not null check (gross_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  pdf_bucket text not null default 'studioflow-booking-invoices'
    check (pdf_bucket = 'studioflow-booking-invoices'),
  pdf_storage_path text not null,
  pdf_sha256 text not null check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint booking_invoice_totals_check
    check (gross_paise = taxable_paise + cgst_paise + sgst_paise + igst_paise),
  constraint booking_invoice_tax_split_check
    check (not (cgst_paise > 0 and igst_paise > 0)
       and not (sgst_paise > 0 and igst_paise > 0)),
  constraint booking_invoice_document_relationship_check
    check (
      (document_type = 'credit_note' and original_document_id is not null and refund_provider_id is not null)
      or (document_type <> 'credit_note' and original_document_id is null and refund_provider_id is null)
    )
);

create index if not exists booking_invoice_documents_owner_idx
  on studioflow_commercial.booking_invoice_documents(owner_id, issued_at desc);
create index if not exists booking_invoice_documents_booking_idx
  on studioflow_commercial.booking_invoice_documents(owner_id, booking_id, issued_at desc);
create unique index if not exists booking_invoice_one_estimate_per_booking
  on studioflow_commercial.booking_invoice_documents(owner_id, booking_id)
  where document_type = 'proforma';
create unique index if not exists booking_invoice_one_final_per_booking
  on studioflow_commercial.booking_invoice_documents(owner_id, booking_id)
  where document_type = 'tax_invoice';
create unique index if not exists booking_invoice_one_credit_note_per_refund
  on studioflow_commercial.booking_invoice_documents(owner_id, refund_provider_id)
  where document_type = 'credit_note';

drop trigger if exists booking_invoice_documents_immutable_row
  on studioflow_commercial.booking_invoice_documents;
create trigger booking_invoice_documents_immutable_row
  before update or delete on studioflow_commercial.booking_invoice_documents
  for each row execute function studioflow_commercial.reject_history_changes();
drop trigger if exists booking_invoice_documents_immutable_truncate
  on studioflow_commercial.booking_invoice_documents;
create trigger booking_invoice_documents_immutable_truncate
  before truncate on studioflow_commercial.booking_invoice_documents
  for each statement execute function studioflow_commercial.reject_history_changes();

-- Private bucket: only the trusted Edge Function creates PDFs and signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('studioflow-booking-invoices','studioflow-booking-invoices',false,5242880,array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function studioflow_commercial.get_booking_invoice_context(
  p_owner_id uuid, p_booking_id uuid
) returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_booking public.studioflow_bookings%rowtype;
  v_draft jsonb;
  v_profile jsonb;
  v_settings jsonb;
  v_preference jsonb;
  v_documents jsonb;
  v_order jsonb;
  v_refunds jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;
  select * into v_booking from public.studioflow_bookings
   where id = p_booking_id and owner_id = p_owner_id;
  if not found then raise exception 'BOOKING_NOT_FOUND' using errcode = 'P0002'; end if;

  select draft into v_draft from public.studioflow_accounts where user_id = p_owner_id;
  select to_jsonb(b) - 'owner_id' into v_profile
    from studioflow_commercial.billing_profiles b where b.owner_id = p_owner_id;
  select to_jsonb(s) - 'owner_id' into v_settings
    from studioflow_commercial.booking_invoice_settings s where s.owner_id = p_owner_id;
  select to_jsonb(p) - 'owner_id' - 'booking_id' into v_preference
    from studioflow_commercial.booking_invoice_preferences p
   where p.owner_id = p_owner_id and p.booking_id = p_booking_id;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',d.id,'document_type',d.document_type,'document_number',d.document_number,
    'revision',d.revision,'environment',d.environment,'gross_paise',d.gross_paise,
    'original_document_id',d.original_document_id,'refund_provider_id',d.refund_provider_id,
    'issued_at',d.issued_at,'pdf_bucket',d.pdf_bucket,'pdf_storage_path',d.pdf_storage_path
  ) order by d.issued_at desc),'[]'::jsonb)
    into v_documents
    from studioflow_commercial.booking_invoice_documents d
   where d.owner_id = p_owner_id and d.booking_id = p_booking_id;

  select case when o.booking_id is null then null else jsonb_build_object(
    'status',o.status,'verified_at',o.verified_at,'amount_paise',o.amount_paise,
    'refunded_amount_paise',o.refunded_amount_paise,'refund_status',o.refund_status
  ) end into v_order
    from public.studioflow_payment_orders o where o.booking_id = p_booking_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'provider_refund_id',r.provider_refund_id,
    'amount_paise',r.amount_paise,
    'processed_at',r.updated_at
  ) order by r.updated_at desc),'[]'::jsonb)
    into v_refunds
    from public.studioflow_refund_events r
    join public.studioflow_payment_orders o
      on o.order_id=r.order_id and o.payment_id=r.payment_id
   where o.booking_id=p_booking_id and r.status='processed';

  return jsonb_build_object(
    'booking',to_jsonb(v_booking),
    'workspace_draft',coalesce(v_draft,'{}'::jsonb),
    'billing_profile',v_profile,
    'invoice_settings',v_settings,
    'preference',v_preference,
    'documents',v_documents,
    'provider_order',v_order,
    'processed_refunds',coalesce(v_refunds,'[]'::jsonb)
  );
end;
$function$;

create or replace function studioflow_commercial.get_booking_invoice_original(
  p_owner_id uuid,p_booking_id uuid
) returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare v_document studioflow_commercial.booking_invoice_documents%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode='42501';
  end if;
  select * into v_document from studioflow_commercial.booking_invoice_documents
   where owner_id=p_owner_id and booking_id=p_booking_id and document_type='tax_invoice';
  if not found then raise exception 'ORIGINAL_TAX_INVOICE_NOT_FOUND' using errcode='P0002'; end if;
  return to_jsonb(v_document)-'owner_id';
end;
$function$;

create or replace function studioflow_commercial.save_booking_invoice_settings(
  p_owner_id uuid, p_legal_name text, p_gstin text, p_billing_address text,
  p_state_code text, p_postal_code text, p_sac_code text,
  p_tax_rate_bps integer, p_prices_include_tax boolean, p_auto_issue_enabled boolean,
  p_tax_details_confirmed boolean
) returns jsonb
language plpgsql security definer set search_path to ''
as $function$
declare
  v_gstin text := nullif(upper(btrim(coalesce(p_gstin,''))),'');
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_legal_name,''))) < 2
     or length(btrim(coalesce(p_billing_address,''))) < 5
     or p_state_code !~ '^[0-9]{2}$'
     or p_postal_code !~ '^[1-9][0-9]{5}$'
     or (nullif(p_sac_code,'') is not null and p_sac_code !~ '^[0-9]{6}$')
     or (p_tax_rate_bps is not null and p_tax_rate_bps not between 1 and 10000)
     or p_prices_include_tax is distinct from true
     or (p_tax_details_confirmed is true and (v_gstin is null or v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
         or left(v_gstin,2) <> p_state_code or nullif(p_sac_code,'') is null or p_tax_rate_bps is null)) then
    raise exception 'INVALID_BOOKING_INVOICE_SETTINGS' using errcode = '22023';
  end if;

  insert into studioflow_commercial.billing_profiles(
    owner_id,legal_name,gstin,billing_address,state_code,postal_code,updated_at
  ) values (
    p_owner_id,btrim(p_legal_name),v_gstin,btrim(p_billing_address),p_state_code,p_postal_code,now()
  )
  on conflict (owner_id) do update set
    legal_name=excluded.legal_name,gstin=excluded.gstin,
    billing_address=excluded.billing_address,state_code=excluded.state_code,
    postal_code=excluded.postal_code,updated_at=now();

  insert into studioflow_commercial.booking_invoice_settings(
    owner_id,sac_code,tax_rate_bps,prices_include_tax,tax_details_confirmed,auto_issue_enabled,updated_at
  ) values (
    p_owner_id,nullif(p_sac_code,''),p_tax_rate_bps,p_prices_include_tax,coalesce(p_tax_details_confirmed,false),coalesce(p_auto_issue_enabled,false),now()
  )
  on conflict (owner_id) do update set
    sac_code=excluded.sac_code,tax_rate_bps=excluded.tax_rate_bps,
    prices_include_tax=excluded.prices_include_tax,
    tax_details_confirmed=excluded.tax_details_confirmed,
    auto_issue_enabled=excluded.auto_issue_enabled,updated_at=now();

  if p_auto_issue_enabled is distinct from true then
    update studioflow_commercial.booking_invoice_preferences
       set auto_enabled=false,updated_at=now()
     where owner_id=p_owner_id and auto_enabled=true;
  end if;

  return jsonb_build_object('saved',true);
end;
$function$;

create or replace function studioflow_commercial.set_booking_invoice_auto(
  p_owner_id uuid, p_booking_id uuid, p_enabled boolean
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;
  if not exists(select 1 from public.studioflow_bookings where id=p_booking_id and owner_id=p_owner_id) then
    raise exception 'BOOKING_NOT_FOUND' using errcode = 'P0002';
  end if;
  insert into studioflow_commercial.booking_invoice_preferences(owner_id,booking_id,auto_enabled,updated_at)
  values(p_owner_id,p_booking_id,p_enabled,now())
  on conflict(owner_id,booking_id) do update set auto_enabled=excluded.auto_enabled,updated_at=now();
  return true;
end;
$function$;

create or replace function studioflow_commercial.reserve_booking_invoice_number(
  p_owner_id uuid, p_document_type text
) returns text
language plpgsql security definer set search_path to ''
as $function$
declare
  v_prefix text;
  v_fy text;
  v_counter bigint;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;
  v_prefix := case p_document_type when 'proforma' then 'E' when 'tax_invoice' then 'I' when 'credit_note' then 'C' else null end;
  if v_prefix is null then raise exception 'INVALID_BOOKING_DOCUMENT_TYPE' using errcode = '22023'; end if;
  v_fy := case when extract(month from (now() at time zone 'Asia/Kolkata')) >= 4
    then to_char(now() at time zone 'Asia/Kolkata','YYYY') || '-' ||
         right((extract(year from (now() at time zone 'Asia/Kolkata'))::integer + 1)::text,2)
    else (extract(year from (now() at time zone 'Asia/Kolkata'))::integer - 1)::text || '-' ||
         right(extract(year from (now() at time zone 'Asia/Kolkata'))::integer::text,2) end;
  insert into studioflow_commercial.booking_invoice_counters(owner_id,document_prefix,financial_year,last_number)
  values(p_owner_id,v_prefix,v_fy,1)
  on conflict(owner_id,document_prefix,financial_year) do update set
    last_number=studioflow_commercial.booking_invoice_counters.last_number+1,updated_at=now()
  returning last_number into v_counter;
  return v_prefix||substr(v_fy,3)||'/'||lpad(v_counter::text,6,'0');
end;
$function$;

create or replace function studioflow_commercial.record_booking_invoice(
  p_document jsonb
) returns jsonb
language plpgsql security definer set search_path to ''
as $function$
declare
  v_owner uuid := (p_document->>'owner_id')::uuid;
  v_booking uuid := (p_document->>'booking_id')::uuid;
  v_type text := p_document->>'document_type';
  v_booking_row public.studioflow_bookings%rowtype;
  v_row studioflow_commercial.booking_invoice_documents%rowtype;
  v_existing studioflow_commercial.booking_invoice_documents%rowtype;
  v_gross bigint := (p_document->>'gross_paise')::bigint;
  v_taxable bigint := (p_document->>'taxable_paise')::bigint;
  v_cgst bigint := coalesce((p_document->>'cgst_paise')::bigint,0);
  v_sgst bigint := coalesce((p_document->>'sgst_paise')::bigint,0);
  v_igst bigint := coalesce((p_document->>'igst_paise')::bigint,0);
  v_rate_bps integer;
  v_config_sac text;
  v_tax_confirmed boolean;
  v_prices_include_tax boolean;
  v_supplier_state text;
  v_supplier_gstin text;
  v_customer_state text;
  v_supply_kind text;
  v_expected_taxable bigint;
  v_expected_tax bigint;
  v_original studioflow_commercial.booking_invoice_documents%rowtype;
  v_refund public.studioflow_refund_events%rowtype;
  v_refund_order public.studioflow_payment_orders%rowtype;
  v_credit_notes_before bigint := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;
  if v_owner is null or v_booking is null
     or v_type not in ('proforma','tax_invoice','credit_note')
     or p_document->>'environment' <> 'test'
     or p_document->>'pdf_bucket' <> 'studioflow-booking-invoices'
     or p_document->>'pdf_storage_path' !~ ('^test/'||v_owner::text||'/[A-Z0-9-]+\.pdf$')
     or p_document->>'pdf_sha256' !~ '^[0-9a-f]{64}$'
     or jsonb_typeof(p_document->'issuer_snapshot') <> 'object'
     or jsonb_typeof(p_document->'recipient_snapshot') <> 'object'
     or jsonb_typeof(p_document->'line_items') <> 'array'
     or jsonb_typeof(p_document->'tax_snapshot') <> 'object'
     or jsonb_typeof(p_document->'payment_snapshot') <> 'object'
     or v_gross is null or v_gross <= 0 or v_taxable is null or v_taxable < 0
     or v_cgst < 0 or v_sgst < 0 or v_igst < 0
     or v_taxable+v_cgst+v_sgst+v_igst <> v_gross then
    raise exception 'INVALID_BOOKING_INVOICE_DOCUMENT' using errcode = '22023';
  end if;

  select * into v_booking_row from public.studioflow_bookings
   where id=v_booking and owner_id=v_owner for update;
  if not found or coalesce(v_booking_row.payload->>'demo','false')='true'
     or (v_booking_row.status='cancelled' and v_type<>'credit_note') then
    raise exception 'BOOKING_NOT_INVOICE_ELIGIBLE' using errcode = '42501';
  end if;

  if v_type <> 'credit_note' and v_gross <> round(v_booking_row.total_amount * 100)::bigint then
    raise exception 'INVOICE_TOTAL_DOES_NOT_MATCH_BOOKING' using errcode = '23514';
  end if;
  if coalesce((
    select sum((item->>'amount_paise')::bigint)
      from jsonb_array_elements(p_document->'line_items') item
  ),0) <> v_gross then
    raise exception 'INVOICE_LINE_ITEM_TOTAL_MISMATCH' using errcode = '23514';
  end if;
  if coalesce((p_document->'payment_snapshot'->>'total_paise')::bigint,-1)
       <> round(v_booking_row.total_amount * 100)::bigint
     or coalesce((p_document->'payment_snapshot'->>'paid_paise')::bigint,-1)
       <> round(v_booking_row.paid_amount * 100)::bigint
     or coalesce((p_document->'payment_snapshot'->>'balance_paise')::bigint,-1)
       <> round(v_booking_row.remaining_amount * 100)::bigint then
    raise exception 'INVOICE_PAYMENT_SNAPSHOT_MISMATCH' using errcode = '23514';
  end if;

  select * into v_existing from studioflow_commercial.booking_invoice_documents
   where owner_id=v_owner and booking_id=v_booking and document_type=v_type
     and (v_type<>'credit_note' or refund_provider_id=p_document->>'refund_provider_id');
  if found then
    return jsonb_build_object('id',v_existing.id,'document_number',v_existing.document_number,'already_issued',true);
  end if;

  if v_type='tax_invoice' then
    if v_booking_row.payment_status <> 'paid_full'
       or v_booking_row.remaining_amount <> 0
       or v_booking_row.paid_amount < v_booking_row.total_amount
       or (v_booking_row.payload->>'refundedAmountPaise') ~ '^[1-9][0-9]*$'
       or exists (
         select 1 from public.studioflow_payment_orders o
          where o.booking_id=v_booking and (
            o.status in ('refund_required','refunding','refund_failed','refunded')
            or o.refund_status in ('required','pending','partial','processed','failed')
            or o.refunded_amount_paise > 0
          )
       ) then
      raise exception 'FULL_PAYMENT_AND_NO_REFUND_REQUIRED' using errcode = '23514';
    end if;
    select s.tax_rate_bps,s.sac_code,s.tax_details_confirmed,s.prices_include_tax
      into v_rate_bps,v_config_sac,v_tax_confirmed,v_prices_include_tax
      from studioflow_commercial.booking_invoice_settings s where s.owner_id=v_owner;
    select b.state_code,b.gstin into v_supplier_state,v_supplier_gstin
      from studioflow_commercial.billing_profiles b where b.owner_id=v_owner;
    v_customer_state := p_document->'recipient_snapshot'->>'state_code';
    v_supply_kind := p_document->'tax_snapshot'->>'supply_kind';

    if v_cgst+v_sgst+v_igst=0
       or v_tax_confirmed is distinct from true
       or v_prices_include_tax is distinct from true
       or v_rate_bps is null or v_rate_bps <= 0 or v_rate_bps > 10000
       or v_config_sac is null or v_config_sac !~ '^[0-9]{6}
  elsif v_type='proforma' then
    if v_booking_row.total_amount <= 0 then
      raise exception 'POSITIVE_BOOKING_TOTAL_REQUIRED' using errcode = '23514';
    end if;
    if v_booking_row.payment_status='paid_full' then
      raise exception 'PROFORMA_ONLY_WHILE_UNPAID' using errcode = '23514';
    end if;
  elsif v_type='credit_note' then
    select * into v_original
      from studioflow_commercial.booking_invoice_documents
     where id=nullif(p_document->>'original_document_id','')::uuid
       and owner_id=v_owner and booking_id=v_booking and document_type='tax_invoice'
     for update;
    if not found then
      raise exception 'ORIGINAL_TAX_INVOICE_NOT_FOUND' using errcode = '23514';
    end if;

    select * into v_refund
      from public.studioflow_refund_events
     where provider_refund_id=p_document->>'refund_provider_id'
       and status='processed';
    if not found then
      raise exception 'PROCESSED_REFUND_EVENT_REQUIRED' using errcode = '23514';
    end if;

    select * into v_refund_order
      from public.studioflow_payment_orders
     where booking_id=v_booking
       and order_id=v_refund.order_id
       and payment_id=v_refund.payment_id
     for update;
    if not found or coalesce(v_refund_order.refunded_amount_paise,0)<v_refund.amount_paise then
      raise exception 'REFUND_DOES_NOT_MATCH_BOOKING_PAYMENT' using errcode = '23514';
    end if;

    select coalesce(sum(d.gross_paise),0) into v_credit_notes_before
      from studioflow_commercial.booking_invoice_documents d
     where d.owner_id=v_owner and d.booking_id=v_booking
       and d.document_type='credit_note' and d.original_document_id=v_original.id;

    if length(btrim(coalesce(p_document->>'adjustment_reason',''))) < 3
       or v_gross <> v_refund.amount_paise
       or v_credit_notes_before+v_gross > v_original.gross_paise
       or p_document->'issuer_snapshot' <> v_original.issuer_snapshot
       or p_document->'recipient_snapshot' <> v_original.recipient_snapshot
       or p_document->'tax_snapshot'->>'sac_code' is distinct from v_original.tax_snapshot->>'sac_code'
       or p_document->'tax_snapshot'->>'rate_bps' is distinct from v_original.tax_snapshot->>'rate_bps'
       or p_document->'tax_snapshot'->>'supply_kind' is distinct from v_original.tax_snapshot->>'supply_kind'
       or p_document->'tax_snapshot'->>'place_of_supply_state_code' is distinct from v_original.tax_snapshot->>'place_of_supply_state_code' then
      raise exception 'CREDIT_NOTE_DATA_DOES_NOT_MATCH_REFUND_ORIGINAL' using errcode = '23514';
    end if;

    v_rate_bps := (v_original.tax_snapshot->>'rate_bps')::integer;
    v_expected_taxable := round((v_gross::numeric*10000)/(10000+v_rate_bps))::bigint;
    v_expected_tax := v_gross-v_expected_taxable;
    if v_taxable <> v_expected_taxable then
      raise exception 'CREDIT_NOTE_TAXABLE_AMOUNT_MISMATCH' using errcode='23514';
    end if;
    if v_original.tax_snapshot->>'supply_kind'='intra_state' then
      if v_igst<>0 or v_cgst<>floor(v_expected_tax::numeric/2)::bigint
         or v_sgst<>(v_expected_tax-floor(v_expected_tax::numeric/2)::bigint) then
        raise exception 'CREDIT_NOTE_GST_SPLIT_MISMATCH' using errcode='23514';
      end if;
    elsif v_original.tax_snapshot->>'supply_kind'='inter_state' then
      if v_cgst<>0 or v_sgst<>0 or v_igst<>v_expected_tax then
        raise exception 'CREDIT_NOTE_GST_SPLIT_MISMATCH' using errcode='23514';
      end if;
    else
      raise exception 'CREDIT_NOTE_SUPPLY_KIND_INVALID' using errcode='23514';
    end if;
  end if;

  insert into studioflow_commercial.booking_invoice_documents(
    owner_id,booking_id,document_type,document_number,revision,environment,
    issuer_snapshot,recipient_snapshot,line_items,tax_snapshot,payment_snapshot,
    taxable_paise,cgst_paise,sgst_paise,igst_paise,gross_paise,
    pdf_bucket,pdf_storage_path,pdf_sha256,original_document_id,refund_provider_id,adjustment_reason
  ) values (
    v_owner,v_booking,v_type,p_document->>'document_number',
    coalesce((p_document->>'revision')::integer,1),'test',
    p_document->'issuer_snapshot',p_document->'recipient_snapshot',
    p_document->'line_items',p_document->'tax_snapshot',p_document->'payment_snapshot',
    v_taxable,v_cgst,v_sgst,v_igst,v_gross,
    'studioflow-booking-invoices',p_document->>'pdf_storage_path',
    p_document->>'pdf_sha256',
    nullif(p_document->>'original_document_id','')::uuid,
    nullif(p_document->>'refund_provider_id',''),
    nullif(left(btrim(coalesce(p_document->>'adjustment_reason','')),300),'')
  ) returning * into v_row;
  return jsonb_build_object('id',v_row.id,'document_number',v_row.document_number,'issued_at',v_row.issued_at,'already_issued',false);
end;
$function$;

-- PostgREST wrappers are exposed in public but can only be executed by the
-- service-role Edge Function after it validates the caller's JWT and tenant.
create or replace function public.studioflow_get_booking_invoice_context(p_owner_id uuid,p_booking_id uuid)
returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.get_booking_invoice_context(p_owner_id,p_booking_id) $function$;
create or replace function public.studioflow_get_booking_invoice_original(p_owner_id uuid,p_booking_id uuid)
returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.get_booking_invoice_original(p_owner_id,p_booking_id) $function$;
create or replace function public.studioflow_save_booking_invoice_settings(
  p_owner_id uuid,p_legal_name text,p_gstin text,p_billing_address text,p_state_code text,
  p_postal_code text,p_sac_code text,p_tax_rate_bps integer,p_prices_include_tax boolean,p_auto_issue_enabled boolean,p_tax_details_confirmed boolean
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.save_booking_invoice_settings(
  p_owner_id,p_legal_name,p_gstin,p_billing_address,p_state_code,p_postal_code,
  p_sac_code,p_tax_rate_bps,p_prices_include_tax,p_auto_issue_enabled,p_tax_details_confirmed) $function$;
create or replace function public.studioflow_set_booking_invoice_auto(p_owner_id uuid,p_booking_id uuid,p_enabled boolean)
returns boolean language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.set_booking_invoice_auto(p_owner_id,p_booking_id,p_enabled) $function$;
create or replace function public.studioflow_reserve_booking_invoice_number(p_owner_id uuid,p_document_type text)
returns text language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.reserve_booking_invoice_number(p_owner_id,p_document_type) $function$;
create or replace function public.studioflow_record_booking_invoice(p_document jsonb)
returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.record_booking_invoice(p_document) $function$;

alter table studioflow_commercial.booking_invoice_settings enable row level security;
alter table studioflow_commercial.booking_invoice_preferences enable row level security;
alter table studioflow_commercial.booking_invoice_counters enable row level security;
alter table studioflow_commercial.booking_invoice_documents enable row level security;

do $$
declare t text;
begin
  foreach t in array array[
    'booking_invoice_settings','booking_invoice_preferences','booking_invoice_counters','booking_invoice_documents'
  ] loop
    execute format('revoke all on studioflow_commercial.%I from public,anon,authenticated,service_role',t);
    execute format('grant all on studioflow_commercial.%I to service_role',t);
    execute format('create policy booking_invoice_service_access on studioflow_commercial.%I for all to service_role using (true) with check (true)',t);
  end loop;
end;
$$;

revoke all on function studioflow_commercial.get_booking_invoice_context(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.get_booking_invoice_original(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.set_booking_invoice_auto(uuid,uuid,boolean) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.reserve_booking_invoice_number(uuid,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_booking_invoice(jsonb) from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.get_booking_invoice_context(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.get_booking_invoice_original(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) to service_role;
grant execute on function studioflow_commercial.set_booking_invoice_auto(uuid,uuid,boolean) to service_role;
grant execute on function studioflow_commercial.reserve_booking_invoice_number(uuid,text) to service_role;
grant execute on function studioflow_commercial.record_booking_invoice(jsonb) to service_role;

revoke all on function public.studioflow_get_booking_invoice_context(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_get_booking_invoice_original(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) from public,anon,authenticated;
revoke all on function public.studioflow_set_booking_invoice_auto(uuid,uuid,boolean) from public,anon,authenticated;
revoke all on function public.studioflow_reserve_booking_invoice_number(uuid,text) from public,anon,authenticated;
revoke all on function public.studioflow_record_booking_invoice(jsonb) from public,anon,authenticated;
grant execute on function public.studioflow_get_booking_invoice_context(uuid,uuid) to service_role;
grant execute on function public.studioflow_get_booking_invoice_original(uuid,uuid) to service_role;
grant execute on function public.studioflow_save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) to service_role;
grant execute on function public.studioflow_set_booking_invoice_auto(uuid,uuid,boolean) to service_role;
grant execute on function public.studioflow_reserve_booking_invoice_number(uuid,text) to service_role;
grant execute on function public.studioflow_record_booking_invoice(jsonb) to service_role;

commit;
       or p_document->'tax_snapshot'->>'sac_code' is distinct from v_config_sac
       or p_document->'tax_snapshot'->>'rate_bps' is distinct from v_rate_bps::text
       or p_document->'issuer_snapshot'->>'gstin' is distinct from v_supplier_gstin
       or p_document->'issuer_snapshot'->>'state_code' is distinct from v_supplier_state
       or v_customer_state is null or v_customer_state !~ '^[0-9]{2}
  elsif v_type='proforma' then
    if v_booking_row.total_amount <= 0 then
      raise exception 'POSITIVE_BOOKING_TOTAL_REQUIRED' using errcode = '23514';
    end if;
    if v_booking_row.payment_status='paid_full' then
      raise exception 'PROFORMA_ONLY_WHILE_UNPAID' using errcode = '23514';
    end if;
  end if;

  insert into studioflow_commercial.booking_invoice_documents(
    owner_id,booking_id,document_type,document_number,revision,environment,
    issuer_snapshot,recipient_snapshot,line_items,tax_snapshot,payment_snapshot,
    taxable_paise,cgst_paise,sgst_paise,igst_paise,gross_paise,
    pdf_bucket,pdf_storage_path,pdf_sha256,original_document_id,refund_provider_id,adjustment_reason
  ) values (
    v_owner,v_booking,v_type,p_document->>'document_number',
    coalesce((p_document->>'revision')::integer,1),'test',
    p_document->'issuer_snapshot',p_document->'recipient_snapshot',
    p_document->'line_items',p_document->'tax_snapshot',p_document->'payment_snapshot',
    v_taxable,v_cgst,v_sgst,v_igst,v_gross,
    'studioflow-booking-invoices',p_document->>'pdf_storage_path',
    p_document->>'pdf_sha256',
    nullif(p_document->>'original_document_id','')::uuid,
    nullif(p_document->>'refund_provider_id',''),
    nullif(left(btrim(coalesce(p_document->>'adjustment_reason','')),300),'')
  ) returning * into v_row;
  return jsonb_build_object('id',v_row.id,'document_number',v_row.document_number,'issued_at',v_row.issued_at,'already_issued',false);
end;
$function$;

-- PostgREST wrappers are exposed in public but can only be executed by the
-- service-role Edge Function after it validates the caller's JWT and tenant.
create or replace function public.studioflow_get_booking_invoice_context(p_owner_id uuid,p_booking_id uuid)
returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.get_booking_invoice_context(p_owner_id,p_booking_id) $function$;
create or replace function public.studioflow_save_booking_invoice_settings(
  p_owner_id uuid,p_legal_name text,p_gstin text,p_billing_address text,p_state_code text,
  p_postal_code text,p_sac_code text,p_tax_rate_bps integer,p_prices_include_tax boolean,p_auto_issue_enabled boolean,p_tax_details_confirmed boolean
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.save_booking_invoice_settings(
  p_owner_id,p_legal_name,p_gstin,p_billing_address,p_state_code,p_postal_code,
  p_sac_code,p_tax_rate_bps,p_prices_include_tax,p_auto_issue_enabled,p_tax_details_confirmed) $function$;
create or replace function public.studioflow_set_booking_invoice_auto(p_owner_id uuid,p_booking_id uuid,p_enabled boolean)
returns boolean language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.set_booking_invoice_auto(p_owner_id,p_booking_id,p_enabled) $function$;
create or replace function public.studioflow_reserve_booking_invoice_number(p_owner_id uuid,p_document_type text)
returns text language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.reserve_booking_invoice_number(p_owner_id,p_document_type) $function$;
create or replace function public.studioflow_record_booking_invoice(p_document jsonb)
returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.record_booking_invoice(p_document) $function$;

alter table studioflow_commercial.booking_invoice_settings enable row level security;
alter table studioflow_commercial.booking_invoice_preferences enable row level security;
alter table studioflow_commercial.booking_invoice_counters enable row level security;
alter table studioflow_commercial.booking_invoice_documents enable row level security;

do $$
declare t text;
begin
  foreach t in array array[
    'booking_invoice_settings','booking_invoice_preferences','booking_invoice_counters','booking_invoice_documents'
  ] loop
    execute format('revoke all on studioflow_commercial.%I from public,anon,authenticated,service_role',t);
    execute format('grant all on studioflow_commercial.%I to service_role',t);
    execute format('create policy booking_invoice_service_access on studioflow_commercial.%I for all to service_role using (true) with check (true)',t);
  end loop;
end;
$$;

revoke all on function studioflow_commercial.get_booking_invoice_context(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.set_booking_invoice_auto(uuid,uuid,boolean) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.reserve_booking_invoice_number(uuid,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_booking_invoice(jsonb) from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.get_booking_invoice_context(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) to service_role;
grant execute on function studioflow_commercial.set_booking_invoice_auto(uuid,uuid,boolean) to service_role;
grant execute on function studioflow_commercial.reserve_booking_invoice_number(uuid,text) to service_role;
grant execute on function studioflow_commercial.record_booking_invoice(jsonb) to service_role;

revoke all on function public.studioflow_get_booking_invoice_context(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) from public,anon,authenticated;
revoke all on function public.studioflow_set_booking_invoice_auto(uuid,uuid,boolean) from public,anon,authenticated;
revoke all on function public.studioflow_reserve_booking_invoice_number(uuid,text) from public,anon,authenticated;
revoke all on function public.studioflow_record_booking_invoice(jsonb) from public,anon,authenticated;
grant execute on function public.studioflow_get_booking_invoice_context(uuid,uuid) to service_role;
grant execute on function public.studioflow_save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) to service_role;
grant execute on function public.studioflow_set_booking_invoice_auto(uuid,uuid,boolean) to service_role;
grant execute on function public.studioflow_reserve_booking_invoice_number(uuid,text) to service_role;
grant execute on function public.studioflow_record_booking_invoice(jsonb) to service_role;

commit;
       or p_document->'tax_snapshot'->>'place_of_supply_state_code' is distinct from v_customer_state
       or v_supply_kind is distinct from case when v_customer_state=v_supplier_state then 'intra_state' else 'inter_state' end then
      raise exception 'VERIFIED_GST_PROFILE_REQUIRED' using errcode = '23514';
    end if;

    v_expected_taxable := round((v_gross::numeric * 10000) / (10000 + v_rate_bps))::bigint;
    v_expected_tax := v_gross - v_expected_taxable;
    if v_taxable <> v_expected_taxable then
      raise exception 'INVOICE_TAXABLE_AMOUNT_MISMATCH' using errcode = '23514';
    end if;
    if v_supply_kind='intra_state' then
      if v_igst <> 0 or v_cgst <> floor(v_expected_tax::numeric/2)::bigint
         or v_sgst <> (v_expected_tax-floor(v_expected_tax::numeric/2)::bigint) then
        raise exception 'INVOICE_GST_SPLIT_MISMATCH' using errcode = '23514';
      end if;
    elsif v_supply_kind='inter_state' then
      if v_cgst <> 0 or v_sgst <> 0 or v_igst <> v_expected_tax then
        raise exception 'INVOICE_GST_SPLIT_MISMATCH' using errcode = '23514';
      end if;
    else
      raise exception 'INVALID_SUPPLY_KIND' using errcode = '23514';
    end if;
  elsif v_type='proforma' then
    if v_booking_row.total_amount <= 0 then
      raise exception 'POSITIVE_BOOKING_TOTAL_REQUIRED' using errcode = '23514';
    end if;
    if v_booking_row.payment_status='paid_full' then
      raise exception 'PROFORMA_ONLY_WHILE_UNPAID' using errcode = '23514';
    end if;
  end if;

  insert into studioflow_commercial.booking_invoice_documents(
    owner_id,booking_id,document_type,document_number,revision,environment,
    issuer_snapshot,recipient_snapshot,line_items,tax_snapshot,payment_snapshot,
    taxable_paise,cgst_paise,sgst_paise,igst_paise,gross_paise,
    pdf_bucket,pdf_storage_path,pdf_sha256,original_document_id,refund_provider_id,adjustment_reason
  ) values (
    v_owner,v_booking,v_type,p_document->>'document_number',
    coalesce((p_document->>'revision')::integer,1),'test',
    p_document->'issuer_snapshot',p_document->'recipient_snapshot',
    p_document->'line_items',p_document->'tax_snapshot',p_document->'payment_snapshot',
    v_taxable,v_cgst,v_sgst,v_igst,v_gross,
    'studioflow-booking-invoices',p_document->>'pdf_storage_path',
    p_document->>'pdf_sha256',
    nullif(p_document->>'original_document_id','')::uuid,
    nullif(p_document->>'refund_provider_id',''),
    nullif(left(btrim(coalesce(p_document->>'adjustment_reason','')),300),'')
  ) returning * into v_row;
  return jsonb_build_object('id',v_row.id,'document_number',v_row.document_number,'issued_at',v_row.issued_at,'already_issued',false);
end;
$function$;

-- PostgREST wrappers are exposed in public but can only be executed by the
-- service-role Edge Function after it validates the caller's JWT and tenant.
create or replace function public.studioflow_get_booking_invoice_context(p_owner_id uuid,p_booking_id uuid)
returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.get_booking_invoice_context(p_owner_id,p_booking_id) $function$;
create or replace function public.studioflow_save_booking_invoice_settings(
  p_owner_id uuid,p_legal_name text,p_gstin text,p_billing_address text,p_state_code text,
  p_postal_code text,p_sac_code text,p_tax_rate_bps integer,p_prices_include_tax boolean,p_auto_issue_enabled boolean,p_tax_details_confirmed boolean
) returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.save_booking_invoice_settings(
  p_owner_id,p_legal_name,p_gstin,p_billing_address,p_state_code,p_postal_code,
  p_sac_code,p_tax_rate_bps,p_prices_include_tax,p_auto_issue_enabled,p_tax_details_confirmed) $function$;
create or replace function public.studioflow_set_booking_invoice_auto(p_owner_id uuid,p_booking_id uuid,p_enabled boolean)
returns boolean language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.set_booking_invoice_auto(p_owner_id,p_booking_id,p_enabled) $function$;
create or replace function public.studioflow_reserve_booking_invoice_number(p_owner_id uuid,p_document_type text)
returns text language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.reserve_booking_invoice_number(p_owner_id,p_document_type) $function$;
create or replace function public.studioflow_record_booking_invoice(p_document jsonb)
returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.record_booking_invoice(p_document) $function$;

alter table studioflow_commercial.booking_invoice_settings enable row level security;
alter table studioflow_commercial.booking_invoice_preferences enable row level security;
alter table studioflow_commercial.booking_invoice_counters enable row level security;
alter table studioflow_commercial.booking_invoice_documents enable row level security;

do $$
declare t text;
begin
  foreach t in array array[
    'booking_invoice_settings','booking_invoice_preferences','booking_invoice_counters','booking_invoice_documents'
  ] loop
    execute format('revoke all on studioflow_commercial.%I from public,anon,authenticated,service_role',t);
    execute format('grant all on studioflow_commercial.%I to service_role',t);
    execute format('create policy booking_invoice_service_access on studioflow_commercial.%I for all to service_role using (true) with check (true)',t);
  end loop;
end;
$$;

revoke all on function studioflow_commercial.get_booking_invoice_context(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.set_booking_invoice_auto(uuid,uuid,boolean) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.reserve_booking_invoice_number(uuid,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.record_booking_invoice(jsonb) from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.get_booking_invoice_context(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) to service_role;
grant execute on function studioflow_commercial.set_booking_invoice_auto(uuid,uuid,boolean) to service_role;
grant execute on function studioflow_commercial.reserve_booking_invoice_number(uuid,text) to service_role;
grant execute on function studioflow_commercial.record_booking_invoice(jsonb) to service_role;

revoke all on function public.studioflow_get_booking_invoice_context(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) from public,anon,authenticated;
revoke all on function public.studioflow_set_booking_invoice_auto(uuid,uuid,boolean) from public,anon,authenticated;
revoke all on function public.studioflow_reserve_booking_invoice_number(uuid,text) from public,anon,authenticated;
revoke all on function public.studioflow_record_booking_invoice(jsonb) from public,anon,authenticated;
grant execute on function public.studioflow_get_booking_invoice_context(uuid,uuid) to service_role;
grant execute on function public.studioflow_save_booking_invoice_settings(uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean) to service_role;
grant execute on function public.studioflow_set_booking_invoice_auto(uuid,uuid,boolean) to service_role;
grant execute on function public.studioflow_reserve_booking_invoice_number(uuid,text) to service_role;
grant execute on function public.studioflow_record_booking_invoice(jsonb) to service_role;

commit;