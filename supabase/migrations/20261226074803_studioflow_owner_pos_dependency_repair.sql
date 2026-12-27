-- Forward-only POS restoration. Do not replay the old refund/payment helpers,
-- which have since been superseded; retain existing plan, RLS, booking conflict,
-- pass/reference, receipt and structured payment triggers.
begin;
alter table public.studioflow_bookings alter column customer_id drop not null;
alter table public.studioflow_bookings drop constraint if exists studioflow_bookings_guest_pos_only;
alter table public.studioflow_bookings add constraint studioflow_bookings_guest_pos_only
 check (customer_id is not null or (booking_source='manual' and coalesce(payload->>'origin','')='owner_pos'));

-- Both live customer device queues have NOT NULL recipient IDs. A guest
-- walk-in has no account; do not queue a fake recipient or abort the ticket.
-- Preserve the existing Nexora owner alerts, revision lifecycle, preferences
-- and unrelated growth-partner notifications by patching exact anchors only.
do $guest_push$
declare
 android text:=pg_get_functiondef('studioflow_android_private.enqueue()'::regprocedure);
 android_anchor constant text:=' if coalesce(current_setting(''studioflow.android_temporary_move'',true),'''')=''yes'' then return new;end if;';
 android_patch constant text:=' if new.customer_id is null then return new;end if;';
 nexora text:=pg_get_functiondef('nexora_push_private.enqueue()'::regprocedure);
 first_anchor constant text:='if new.status=''confirmed'' and (tg_op=''INSERT'' or old.status is distinct from new.status) then';
 first_patch constant text:='if new.customer_id is not null and new.status=''confirmed'' and (tg_op=''INSERT'' or old.status is distinct from new.status) then';
 revision_anchor constant text:='elsif new.status=''confirmed'' and old.slot_revision is distinct from new.slot_revision then';
 revision_patch constant text:='elsif new.customer_id is not null and new.status=''confirmed'' and old.slot_revision is distinct from new.slot_revision then';
begin
 if strpos(android,android_patch)=0 then
  if strpos(android,android_anchor)=0 or strpos(substring(android from strpos(android,android_anchor)+length(android_anchor)),android_anchor)>0 then
   raise exception 'Unexpected Android customer push definition; review before POS migration';
  end if;
  execute replace(android,android_anchor,android_patch||E'\n'||android_anchor);
 end if;
 if strpos(nexora,first_patch)=0 or strpos(nexora,revision_patch)=0 then
  if strpos(nexora,first_anchor)=0 or strpos(nexora,revision_anchor)=0
    or strpos(substring(nexora from strpos(nexora,first_anchor)+length(first_anchor)),first_anchor)>0
    or strpos(substring(nexora from strpos(nexora,revision_anchor)+length(revision_anchor)),revision_anchor)>0 then
   raise exception 'Unexpected Nexora customer push definition; review before POS migration';
  end if;
  execute replace(replace(nexora,first_anchor,first_patch),revision_anchor,revision_patch);
 end if;
end $guest_push$;


create or replace function studioflow_private.owner_walk_in(p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); w public.studioflow_websites; svc jsonb; staff jsonb; candidate jsonb;
 requested_branch uuid; branch uuid; old_branch text; booking_date date; booking_time time; start_time timestamptz; end_time timestamptz;
 bid uuid:=gen_random_uuid(); payload jsonb; method text; mode text; paid numeric; price numeric; deposit numeric;
 phone text; guest_name text; guest_email text; duration integer;
begin
 if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if not coalesce(studioflow_private.mfa_session_allowed(),false) then raise exception 'Verify your MFA session' using errcode='42501'; end if;
 if exists(select 1 from auth.users where id=actor and banned_until>now()) then raise exception 'Account unavailable' using errcode='42501'; end if;
 if jsonb_typeof(p_request) is distinct from 'object' then raise exception 'Invalid walk-in request'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'Appointment writes require READ COMMITTED isolation' using errcode='25001'; end if;
 select * into w from public.studioflow_websites where owner_id=actor and published_at<=now();
 if w.owner_id is null then raise exception 'Publish your salon website before accepting bookings.'; end if;
 -- Existing enforce_nexora_new_pos_ticket also checks this entitlement on insert.
 perform studioflow_commercial.assert_plan_feature(actor,'pos');
 if coalesce(p_request->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p_request->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Choose a valid booking date and time'; end if;
 booking_date:=(p_request->>'date')::date; booking_time:=(p_request->>'time')::time;
 if nullif(p_request->>'branchId','') is not null then
  if p_request->>'branchId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Choose a valid location'; end if;
  requested_branch:=(p_request->>'branchId')::uuid;
 end if;
 select s into svc from jsonb_array_elements(w.content->'services') s
 where s->>'id'=p_request->>'serviceId' and studioflow_private.booking_service_active(s);
 if svc is null then raise exception 'Choose a published service'; end if;
 if jsonb_typeof(svc->'price') is distinct from 'number' or (svc->>'price')::numeric not between 0 and 10000000 or (svc->>'price')::numeric<>round((svc->>'price')::numeric,2) then raise exception 'Invalid service price'; end if;
 duration:=studioflow_private.booking_duration(svc->>'durationMinutes');
 if duration is null or duration not between 1 and 720 then raise exception 'Invalid service duration'; end if;
 phone:=regexp_replace(coalesce(p_request->>'clientPhone',''),'[^0-9]','','g');
 if length(phone)=12 and left(phone,2)='91' then phone:=substring(phone from 3); end if;
 guest_name:=btrim(coalesce(p_request->>'clientName',''));guest_email:=lower(btrim(coalesce(p_request->>'clientEmail','')));
 if length(guest_name) not between 2 and 150 or phone !~ '^[6-9][0-9]{9}$' then raise exception 'Enter the guest name and a valid 10-digit Indian mobile number'; end if;
 if guest_email<>'' and (length(guest_email)>254 or guest_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then raise exception 'Enter a valid email address'; end if;
 mode:=coalesce(nullif(btrim(p_request->>'collectMode'),''),'none');
 method:=coalesce(nullif(btrim(p_request->>'posMethod'),''),'none');
 if mode not in ('none','deposit','full') or method not in ('cash','upi','card','none') then raise exception 'Choose a valid manual collection method'; end if;
 price:=(svc->>'price')::numeric;deposit:=studioflow_private.booking_advance_paise(price)::numeric/100;
 paid:=case mode when 'full' then price when 'deposit' then deposit else 0 end;
 if paid>0 and method='none' then raise exception 'Choose cash, UPI or card for the amount actually collected'; end if;
 if paid=0 then method:='none'; end if;
 -- Strict current availability, including IST, branch/service/staff scope and
 -- the normalized booking ledger. A client cannot choose the staff or price
 -- independently of the authoritative publication and available slot.
 select x into candidate from jsonb_array_elements(studioflow_private.booking_slots(w.slug,jsonb_build_array(svc->>'id'),booking_date,coalesce(nullif(p_request->>'stylistId',''),'any'),requested_branch)) x
 where x->>'time'=p_request->>'time' and x->'available'='true'::jsonb;
 if candidate is null or nullif(candidate->>'stylistId','') is null then raise exception 'This slot is unavailable. Choose another time.'; end if;
 branch:=nullif(candidate->>'branchId','')::uuid;
 if requested_branch is not null and branch is distinct from requested_branch then raise exception 'Selected location is unavailable'; end if;
 select s into staff from jsonb_array_elements(w.content->'stylists') s where s->>'id'=candidate->>'stylistId';
 if staff is null then raise exception 'Choose an available specialist'; end if;
 start_time:=(booking_date+booking_time) at time zone 'Asia/Kolkata';end_time:=start_time+make_interval(mins=>duration);
 perform pg_advisory_xact_lock(hashtextextended(actor::text||(staff->>'id'),0));
 perform pg_advisory_xact_lock_shared(hashtextextended('studioflow-cross-ledger:'||actor::text,0));
 -- Recheck the exact staff under the same locks as existing write guards.
 if not exists(select 1 from jsonb_array_elements(studioflow_private.booking_slots(w.slug,jsonb_build_array(svc->>'id'),booking_date,staff->>'id',branch)) x
  where x->>'time'=p_request->>'time' and x->'available'='true'::jsonb and x->>'stylistId'=staff->>'id' and nullif(x->>'branchId','')::uuid is not distinct from branch) then
  raise exception 'This slot has just been booked. Choose another time.' using errcode='23P01';
 end if;
 payload:=jsonb_build_object('id',bid,'clientName',guest_name,'clientPhone',phone,'clientEmail',guest_email,
 'serviceId',svc->>'id','serviceName',svc->>'name','servicePrice',price,
 'serviceItems',jsonb_build_array(jsonb_build_object('id',svc->>'id','name',svc->>'name','price',price,'durationMinutes',duration)),
 'stylistId',staff->>'id','stylistName',staff->>'name','date',p_request->>'date','time',p_request->>'time',
 'status','confirmed','paymentStatus',case when paid>=price then 'paid_full' when paid>0 then 'paid_deposit' else 'pay_at_salon' end,
 'amountPaid',paid,'createdAt',now(),'walkIn',true,'origin','owner_pos','posMethod',method);
 if branch is not null then payload:=payload||jsonb_build_object('branchId',branch,'branchName',candidate->>'branchName'); end if;
 -- Branch-aware legacy guards may inspect this transaction-local context.
 old_branch:=coalesce(current_setting('studioflow.branch_id',true),'');
 perform set_config('studioflow.branch_id',coalesce(branch::text,''),true);
 insert into public.studioflow_bookings(id,owner_id,customer_id,stylist_id,starts_at,ends_at,status,payload,hold_expires_at,branch_id,booking_source)
 values(bid,actor,null,staff->>'id',start_time,end_time,'confirmed',payload,null,branch,'manual')
 returning studioflow_bookings.payload into payload;
 perform set_config('studioflow.branch_id',old_branch,true);
 return payload;
end $$;
revoke all on function studioflow_private.owner_walk_in(jsonb) from public,anon,authenticated;
grant execute on function studioflow_private.owner_walk_in(jsonb) to authenticated;
create or replace function public.studioflow_owner_walk_in(p_request jsonb) returns jsonb language sql security invoker set search_path='' as $$select studioflow_private.owner_walk_in(p_request)$$;
revoke all on function public.studioflow_owner_walk_in(jsonb) from public,anon,authenticated;
grant execute on function public.studioflow_owner_walk_in(jsonb) to authenticated;
commit;
