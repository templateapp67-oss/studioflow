begin;

create or replace function public.studioflow_owner_subscription_test_receipts(
    p_provider_payment_id text default null
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_receipts jsonb;
begin
    if v_owner is null or not public.studioflow_is_salon_owner(v_owner) then
        raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
    end if;

    if p_provider_payment_id is not null and p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$' then
        raise exception 'INVALID_PAYMENT_REFERENCE' using errcode = '22023';
    end if;

    select coalesce(jsonb_agg(to_jsonb(receipt) order by receipt.paid_at desc, receipt.payment_id), '[]'::jsonb)
    into v_receipts
    from (
        select
            orders.provider_payment_id as payment_id,
            orders.provider_order_id as order_id,
            orders.amount_paise,
            orders.currency,
            orders.verified_at as paid_at,
            plan.plan_key,
            plan.billing_period
        from studioflow_commercial.subscription_test_orders orders
        join studioflow_commercial.plan_versions plan on plan.id = orders.plan_version_id
        where orders.owner_id = v_owner
          and orders.status = 'captured'
          and orders.provider_payment_id is not null
          and orders.provider_order_id is not null
          and orders.verified_at is not null
          and (p_provider_payment_id is null or orders.provider_payment_id = p_provider_payment_id)
        order by orders.verified_at desc, orders.provider_payment_id
        limit 100
    ) receipt;

    return v_receipts;
end;
$function$;

revoke all on function public.studioflow_owner_subscription_test_receipts(text) from public, anon, authenticated;
grant execute on function public.studioflow_owner_subscription_test_receipts(text) to authenticated;

commit;
