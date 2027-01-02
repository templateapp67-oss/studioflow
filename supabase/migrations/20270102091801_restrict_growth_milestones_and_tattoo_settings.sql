
begin;

-- Growth-partner milestone configuration is visible to active Growth Partners,
-- not every authenticated Nexora account.
drop policy if exists gp_milestones_read on public.growth_partner_reward_milestones;
create policy gp_milestones_read
  on public.growth_partner_reward_milestones
  for select to authenticated
  using (
    exists (
      select 1
      from public.growth_partners gp
      where gp.user_id = (select auth.uid())
        and gp.is_active is true
        and nullif(to_jsonb(gp)->>'deleted_at','') is null
        and nullif(to_jsonb(gp)->>'banned_at','') is null
        and nullif(to_jsonb(gp)->>'disabled_at','') is null
        and (not (to_jsonb(gp) ? 'status') or to_jsonb(gp)->>'status' = 'approved')
    )
  );

-- The public API must not select every column from this owner settings table.
-- Published website content is served only through a SECURITY DEFINER RPC with
-- a deliberately explicit public projection; authenticated owners retain ALL.
drop policy if exists ink_settings_public_read on public.ink_studio_settings;
revoke select on table public.ink_studio_settings from anon;

commit;
