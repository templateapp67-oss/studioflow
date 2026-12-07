begin;

alter table studioflow_commercial.booking_invoice_preferences
  add column if not exists recipient_legal_name text,
  add column if not exists recipient_gstin text,
  add column if not exists recipient_address text,
  add column if not exists recipient_state_code text,
  add column if not exists recipient_postal_code text,
  add column if not exists recipient_email text,
  add column if not exists recipient_phone text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid='studioflow_commercial.booking_invoice_preferences'::regclass
       and conname='booking_invoice_recipient_gstin_check'
  ) then
    alter table studioflow_commercial.booking_invoice_preferences
      add constraint booking_invoice_recipient_gstin_check
      check (recipient_gstin is null or recipient_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid='studioflow_commercial.booking_invoice_preferences'::regclass
       and conname='booking_invoice_recipient_state_check'
  ) then
    alter table studioflow_commercial.booking_invoice_preferences
      add constraint booking_invoice_recipient_state_check
      check (recipient_state_code is null or recipient_state_code ~ '^[0-9]{2}$');
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid='studioflow_commercial.booking_invoice_preferences'::regclass
       and conname='booking_invoice_recipient_postal_check'
  ) then
    alter table studioflow_commercial.booking_invoice_preferences
      add constraint booking_invoice_recipient_postal_check
      check (recipient_postal_code is null or recipient_postal_code ~ '^[1-9][0-9]{5}$');
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid='studioflow_commercial.booking_invoice_preferences'::regclass
       and conname='booking_invoice_recipient_gstin_state_check'
  ) then
    alter table studioflow_commercial.booking_invoice_preferences
      add constraint booking_invoice_recipient_gstin_state_check
      check (recipient_gstin is null or (
        recipient_state_code is not null and left(recipient_gstin,2)=recipient_state_code
      ));
  end if;
end;
$$;

create or replace function studioflow_commercial.save_booking_invoice_recipient(
  p_owner_id uuid,
  p_booking_id uuid,
  p_legal_name text,
  p_gstin text,
  p_address text,
  p_state_code text,
  p_postal_code text,
  p_email text,
  p_phone text
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_name text := btrim(coalesce(p_legal_name,''));
  v_gstin text := nullif(upper(btrim(coalesce(p_gstin,''))),'');
  v_address text := btrim(coalesce(p_address,''));
  v_state text := btrim(coalesce(p_state_code,''));
  v_postal text := btrim(coalesce(p_postal_code,''));
  v_email text := nullif(lower(btrim(coalesce(p_email,''))),'');
  v_phone text := nullif(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),'');
  v_auto boolean := false;
  v_payment_status text;
  v_booking_status text;
  v_tax_ready boolean := false;
  v_queued boolean := false;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode='42501';
  end if;

  if length(v_name) not between 2 and 180
     or length(v_address) not between 5 and 500
     or v_state !~ '^[0-9]{2}$'
     or v_postal !~ '^[1-9][0-9]{5}$'
     or (v_gstin is not null and (
       v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
       or left(v_gstin,2) <> v_state
     ))
     or (v_email is not null and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
     or (v_phone is not null and length(v_phone) not between 10 and 15) then
    raise exception 'INVALID_BOOKING_INVOICE_RECIPIENT' using errcode='22023';
  end if;

  select b.payment_status,b.status into v_payment_status,v_booking_status
    from public.studioflow_bookings b
   where b.id=p_booking_id and b.owner_id=p_owner_id;
  if not found then raise exception 'BOOKING_NOT_FOUND' using errcode='P0002'; end if;

  if exists (
    select 1 from studioflow_commercial.booking_invoice_documents d
     where d.owner_id=p_owner_id and d.booking_id=p_booking_id and d.document_type='tax_invoice'
  ) then
    raise exception 'FINAL_TAX_INVOICE_ALREADY_ISSUED' using errcode='23514';
  end if;

  select coalesce(p.auto_enabled,false) into v_auto
    from studioflow_commercial.booking_invoice_preferences p
   where p.owner_id=p_owner_id and p.booking_id=p_booking_id;

  insert into studioflow_commercial.booking_invoice_preferences(
    owner_id,booking_id,auto_enabled,
    recipient_legal_name,recipient_gstin,recipient_address,
    recipient_state_code,recipient_postal_code,recipient_email,recipient_phone,updated_at
  ) values (
    p_owner_id,p_booking_id,coalesce(v_auto,false),
    v_name,v_gstin,v_address,v_state,v_postal,v_email,v_phone,now()
  )
  on conflict(owner_id,booking_id) do update set
    recipient_legal_name=excluded.recipient_legal_name,
    recipient_gstin=excluded.recipient_gstin,
    recipient_address=excluded.recipient_address,
    recipient_state_code=excluded.recipient_state_code,
    recipient_postal_code=excluded.recipient_postal_code,
    recipient_email=excluded.recipient_email,
    recipient_phone=excluded.recipient_phone,
    updated_at=now();

  select coalesce(s.tax_details_confirmed,false) into v_tax_ready
    from studioflow_commercial.booking_invoice_settings s
   where s.owner_id=p_owner_id;

  if coalesce(v_auto,false) and v_payment_status='paid_full'
     and v_booking_status<>'cancelled' and coalesce(v_tax_ready,false) then
    perform studioflow_commercial.enqueue_booking_invoice_job(p_owner_id,p_booking_id,'tax_invoice');
    v_queued := true;
  end if;

  return jsonb_build_object('saved',true,'final_invoice_queued',v_queued);
end;
$function$;

create or replace function public.studioflow_save_booking_invoice_recipient(
  p_owner_id uuid,p_booking_id uuid,p_legal_name text,p_gstin text,p_address text,
  p_state_code text,p_postal_code text,p_email text,p_phone text
) returns jsonb
language sql
security invoker
set search_path to ''
as $function$
  select studioflow_commercial.save_booking_invoice_recipient(
    p_owner_id,p_booking_id,p_legal_name,p_gstin,p_address,p_state_code,p_postal_code,p_email,p_phone
  )
$function$;

revoke all on function studioflow_commercial.save_booking_invoice_recipient(uuid,uuid,text,text,text,text,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.save_booking_invoice_recipient(uuid,uuid,text,text,text,text,text,text,text)
  to service_role;
revoke all on function public.studioflow_save_booking_invoice_recipient(uuid,uuid,text,text,text,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.studioflow_save_booking_invoice_recipient(uuid,uuid,text,text,text,text,text,text,text)
  to service_role;

commit;
