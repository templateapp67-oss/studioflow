begin;

-- The API uses the verified owner's bearer token, never an owner ID from
-- the request body. Other plan features remain behind their own actions.
create function public.studioflow_can_generate_promotion(p_feature text)
returns boolean language sql stable security definer set search_path to '' as $$
  select case
    when p_feature in ('ai-offer','ai-poster') and public.studioflow_is_salon_owner(auth.uid())
    then coalesce(studioflow_commercial.effective_entitlements(auth.uid()) #>> array['feature_levels', p_feature]
      in ('included','limited','advanced'), false)
    else false
  end;
$$;

revoke all on function public.studioflow_can_generate_promotion(text) from public, anon;
grant execute on function public.studioflow_can_generate_promotion(text) to authenticated;

-- Gate new owner POS tickets at the booking write boundary, including
-- alternate callers of the private walk-in implementation. Existing visits
-- can still be completed or cancelled after a downgrade.
create function studioflow_commercial.guard_new_pos_ticket()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform studioflow_commercial.assert_plan_feature(new.owner_id, 'pos');
  return new;
end;
$$;

create trigger enforce_nexora_new_pos_ticket
before insert on public.studioflow_bookings
for each row when (new.customer_id is null and new.payload->>'origin' = 'owner_pos')
execute function studioflow_commercial.guard_new_pos_ticket();

revoke all on function studioflow_commercial.guard_new_pos_ticket() from public, anon, authenticated;

commit;
