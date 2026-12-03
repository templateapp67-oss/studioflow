-- Enforce subscription seat limits at the database membership-admission boundary.
-- The owner row lock serializes invite acceptance with other admissions and
-- trial/paid term changes, preventing concurrent invitations from overbooking.
begin;

create or replace function public.studioflow_staff_invite_accept(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor uuid := (select auth.uid());
  actor_email text;
  invite public.studioflow_staff_invites;
  member public.studioflow_staff_members;
  claim public.studioflow_staff_invites;
  effective_branches text[];
  entitlements jsonb;
  staff_limit integer;
  active_staff integer;
begin
  if actor is null then
    raise exception 'Sign in or create your account to accept this invite.'
      using errcode = '42501';
  end if;
  if coalesce(btrim(p_token), '') = '' or length(btrim(p_token)) <> 64 then
    raise exception 'This invite link is not valid.';
  end if;

  select * into invite
  from public.studioflow_staff_invites i
  where i.token_hash = encode(extensions.digest(btrim(p_token), 'sha256'), 'hex');

  if not found then
    raise exception 'This invite link is not valid. Ask the salon owner to send a new invite.';
  end if;
  if invite.status = 'revoked' then
    raise exception 'This invite was cancelled by the salon owner. Ask for a new invite.';
  end if;
  if invite.status = 'accepted' then
    raise exception 'This invite has already been used. Sign in with your staff account instead.';
  end if;
  if invite.status <> 'pending' or invite.expires_at <= now() then
    raise exception 'This invite link has expired. Ask the salon owner to resend it.';
  end if;

  -- Bind the invite to the invited address.
  select lower(coalesce(u.email, '')) into actor_email
  from auth.users u where u.id = actor;
  if invite.email is not null and invite.email <> ''
     and actor_email <> '' and actor_email <> invite.email then
    raise exception
      'This invite was sent to %, but you are signed in as %. Sign in with the invited email, or ask the owner to re-send the invite to this address.',
      invite.email, actor_email;
  end if;

  -- Serialize admissions for this owner. Subscription activation/trial
  -- activation also locks studioflow_accounts, so the entitlement snapshot
  -- cannot be raced by simultaneous plan changes or another accepted invite.
  perform 1
  from public.studioflow_accounts a
  where a.user_id = invite.owner_id
  for update;
  if not found then
    raise exception 'The salon workspace for this invite is no longer available.'
      using errcode = '42501';
  end if;

  -- Legacy workspaces that predate subscription terms retain their existing
  -- staff behavior. Once a term exists, the commercial entitlement is
  -- authoritative; an expired term resolves to the Lite entitlement.
  entitlements := studioflow_commercial.effective_entitlements(invite.owner_id);
  if entitlements is not null then
    if nullif(entitlements #>> '{limits,active_staff,maximum}', '') is null then
      raise exception 'STAFF_ENTITLEMENT_UNAVAILABLE';
    end if;

    staff_limit := (entitlements #>> '{limits,active_staff,maximum}')::integer;
    if staff_limit < 0 then
      raise exception 'STAFF_ENTITLEMENT_UNAVAILABLE';
    end if;

    if exists (
      select 1
      from public.studioflow_staff_members m
      where m.owner_id = invite.owner_id
        and m.staff_id = invite.staff_id
        and m.is_active is true
    ) then
      raise exception 'This team member already has an active login. Change their role from Team instead.';
    end if;

    select count(*)::integer
    into active_staff
    from public.studioflow_staff_members m
    where m.owner_id = invite.owner_id
      and m.user_id <> invite.owner_id
      and m.is_active is true;

    if active_staff >= staff_limit then
      raise exception 'STAFF_QUOTA_REACHED: your current plan allows % active staff members.', staff_limit
        using errcode = '42501';
    end if;
  end if;

  effective_branches := case
    when invite.all_branches then '{}'
    else public.studioflow_active_branch_ids(invite.owner_id, invite.branch_ids)
  end;
  if not invite.all_branches and coalesce(cardinality(effective_branches), 0) = 0 then
    raise exception 'The branch for this invite is no longer active. Ask the salon owner to resend it.';
  end if;

  -- Claim atomically after all checks. Any later failure rolls this update back.
  update public.studioflow_staff_invites
  set status = 'accepted', accepted_by = actor, accepted_at = now(), updated_at = now()
  where id = invite.id and status = 'pending' and expires_at > now()
  returning * into claim;

  if not found then
    raise exception 'This invite was already used or has expired. Ask the salon owner to resend it.';
  end if;

  insert into public.studioflow_staff_members
    (owner_id, user_id, staff_id, role, branch_ids, all_branches, invite_id)
  values
    (claim.owner_id, actor, claim.staff_id, claim.role, effective_branches, claim.all_branches, claim.id)
  on conflict on constraint studioflow_staff_members_unique_staff do update
    set user_id = excluded.user_id,
        role = excluded.role,
        branch_ids = excluded.branch_ids,
        all_branches = excluded.all_branches,
        invite_id = excluded.invite_id,
        is_active = true,
        updated_at = now()
  returning * into member;

  return jsonb_build_object(
    'memberId', member.id,
    'ownerId', member.owner_id,
    'staffId', member.staff_id,
    'role', public.studioflow_normalize_staff_access_role(member.role),
    'branchIds', to_jsonb(member.branch_ids),
    'allBranches', member.all_branches,
    'redirectTo', '/staff'
  );
end
$function$;

revoke all on function public.studioflow_staff_invite_accept(text) from public, anon;
grant execute on function public.studioflow_staff_invite_accept(text) to authenticated, service_role;

commit;
