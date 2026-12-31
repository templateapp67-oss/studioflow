-- Fail-closed identity binding for staff invitations.
--
-- Staff login currently supports a confirmed email identity (email/password or
-- Google). WhatsApp is a delivery channel, not proof of a staff login identity.
-- Existing legacy rows are not destructively rewritten: new contact writes are
-- guarded, and acceptance rejects phone-only or unbound legacy rows explicitly.
-- The invite row lock and conditional pending update make acceptance a
-- single-winner operation; the owner lock retains subscription quota ordering.
begin;

create or replace function public.studioflow_staff_invite_identity_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_email text := lower(btrim(coalesce(new.email, '')));
  v_phone text := nullif(btrim(coalesce(new.phone, '')), '');
begin
  if v_email = '' then
    if v_phone is not null then
      raise exception 'Phone-only staff invites are not supported. Add an email address for the staff login; WhatsApp can remain a delivery contact.'
        using errcode = '23514';
    end if;
    raise exception 'Staff invite must have an email identity binding.'
      using errcode = '23514';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address for the staff invite.'
      using errcode = '23514';
  end if;

  -- Canonicalize direct SQL writes as well as the RPC creator. The phone is
  -- deliberately left unchanged because it is only a delivery contact here.
  new.email := v_email;
  return new;
end
$function$;

drop trigger if exists studioflow_staff_invite_identity_insert on public.studioflow_staff_invites;
create trigger studioflow_staff_invite_identity_insert
before insert on public.studioflow_staff_invites
for each row execute function public.studioflow_staff_invite_identity_guard();

drop trigger if exists studioflow_staff_invite_identity_contact_update on public.studioflow_staff_invites;
create trigger studioflow_staff_invite_identity_contact_update
before update of email, phone on public.studioflow_staff_invites
for each row execute function public.studioflow_staff_invite_identity_guard();

revoke all on function public.studioflow_staff_invite_identity_guard() from public, anon, authenticated;

-- Replace the current seven-argument creator. An email is required for the
-- staff login; phone remains optional secondary delivery contact information.
create or replace function public.studioflow_staff_invite_create(
  p_staff_id text,
  p_role text,
  p_branch_ids text[] default '{}',
  p_email text default null,
  p_phone text default null,
  p_expires_days integer default 7,
  p_all_branches boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor uuid := (select auth.uid());
  normalized_role text;
  staff_name text;
  new_token text;
  invite public.studioflow_staff_invites;
  clean_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  clean_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  days integer := least(greatest(coalesce(p_expires_days, 7), 1), 30);
  requested_branches text[] := coalesce(p_branch_ids, '{}');
  valid_branches text[];
  scope_all boolean := coalesce(p_all_branches, false);
begin
  if actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if coalesce(btrim(p_staff_id), '') = '' then
    raise exception 'Choose the staff member to invite.';
  end if;
  if clean_email is null then
    if clean_phone is not null then
      raise exception 'Phone-only staff invites are not supported. Add an email address for the staff login; WhatsApp can remain a delivery contact.'
        using errcode = '42501';
    end if;
    raise exception 'Add an email address for the staff invite. At least one verified login identity is required.'
      using errcode = '42501';
  end if;
  if clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address for the invite.';
  end if;
  if clean_phone is not null and clean_phone !~ '^\+?[0-9]{8,15}$' then
    raise exception 'Enter a valid phone number with country code for WhatsApp.';
  end if;

  select s->>'name' into staff_name
  from public.studioflow_accounts a, jsonb_array_elements(coalesce(a.draft->'stylists', '[]'::jsonb)) s
  where a.user_id = actor and s->>'id' = p_staff_id
  limit 1;
  if not found or staff_name is null then
    raise exception 'That team member was not found in your salon. Save the team list and retry.' using errcode = '42501';
  end if;

  normalized_role := public.studioflow_normalize_staff_access_role(p_role);

  valid_branches := public.studioflow_active_branch_ids(actor, requested_branches);
  if not scope_all and coalesce(cardinality(valid_branches), 0) = 0 then
    raise exception 'Select at least one active branch, or choose "All branches" for this invite.';
  end if;
  if scope_all then
    valid_branches := '{}';
  end if;

  if exists (
    select 1 from public.studioflow_staff_members m
    where m.owner_id = actor and m.staff_id = p_staff_id and m.is_active
  ) then
    raise exception 'This team member already has an active login. Change their role from Team instead.';
  end if;

  update public.studioflow_staff_invites
  set status = 'revoked', revoked_at = now(), updated_at = now()
  where owner_id = actor and staff_id = p_staff_id and status = 'pending';

  new_token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.studioflow_staff_invites
    (owner_id, staff_id, staff_name, email, phone, role, branch_ids, all_branches,
     token_hash, status, expires_at, created_by, last_sent_at)
  values
    (actor, p_staff_id, coalesce(staff_name, ''), clean_email, clean_phone, normalized_role,
     valid_branches, scope_all,
     encode(extensions.digest(new_token, 'sha256'), 'hex'),
     'pending', now() + make_interval(days => days), actor, now())
  returning * into invite;

  return jsonb_build_object(
    'inviteId', invite.id, 'token', new_token, 'staffId', invite.staff_id,
    'staffName', invite.staff_name, 'role', invite.role,
    'branchIds', to_jsonb(invite.branch_ids), 'allBranches', invite.all_branches,
    'email', invite.email, 'phone', invite.phone, 'status', invite.status,
    'expiresAt', invite.expires_at
  );
end
$function$;

create or replace function public.studioflow_staff_invite_accept(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor uuid := (select auth.uid());
  actor_email text;
  actor_email_confirmed timestamptz;
  invite_email text;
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

  -- Lock the invite before checking it. A competing accept waits, then sees
  -- the accepted row (or the rollback restores pending), so only one claimant
  -- can proceed. The conditional UPDATE below is a second line of defense.
  select * into invite
  from public.studioflow_staff_invites i
  where i.token_hash = encode(extensions.digest(btrim(p_token), 'sha256'), 'hex')
  for update;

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

  invite_email := lower(btrim(coalesce(invite.email, '')));
  if invite_email = '' then
    if nullif(btrim(coalesce(invite.phone, '')), '') is not null then
      raise exception 'Phone-only staff invites are not supported. Ask the salon owner to send an email-bound invite.'
        using errcode = '42501';
    end if;
    raise exception 'This invite has no identity binding. Ask the salon owner to send a new invite with an email address.'
      using errcode = '42501';
  end if;
  if invite_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'This invite has an invalid email identity. Ask the salon owner to send a new invite.'
      using errcode = '42501';
  end if;

  -- An email-bound invite requires an exact normalized match to a confirmed
  -- Auth email. Never accept an empty or unconfirmed actor email, and never
  -- substitute an unverified phone/WhatsApp contact for the email identity.
  select lower(btrim(coalesce(u.email, ''))), u.email_confirmed_at
  into actor_email, actor_email_confirmed
  from auth.users u where u.id = actor;
  if not found or actor_email = '' or actor_email_confirmed is null then
    raise exception 'Sign in with a confirmed email address to accept this invite.'
      using errcode = '42501';
  end if;
  if actor_email <> invite_email then
    raise exception 'This invite was sent to %, but you are signed in as %. Sign in with the invited email, or ask the owner to re-send the invite to this address.',
      invite_email, actor_email
      using errcode = '42501';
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

  -- This check applies even to legacy workspaces without a commercial term.
  -- It also prevents a second invite from replacing an active staff login.
  if exists (
    select 1
    from public.studioflow_staff_members m
    where m.owner_id = invite.owner_id
      and m.staff_id = invite.staff_id
      and m.is_active is true
  ) then
    raise exception 'This team member already has an active login. Change their role from Team instead.';
  end if;

  entitlements := studioflow_commercial.effective_entitlements(invite.owner_id);
  if entitlements is not null then
    if nullif(entitlements #>> '{limits,active_staff,maximum}', '') is null then
      raise exception 'STAFF_ENTITLEMENT_UNAVAILABLE';
    end if;

    staff_limit := (entitlements #>> '{limits,active_staff,maximum}')::integer;
    if staff_limit < 0 then
      raise exception 'STAFF_ENTITLEMENT_UNAVAILABLE';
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

  -- The row is already locked; this conditional update also protects against
  -- any future caller that removes the explicit lock. Later failures roll the
  -- claim back with the rest of this transaction.
  update public.studioflow_staff_invites
  set status = 'accepted', accepted_by = actor, accepted_at = now(), updated_at = now()
  where id = invite.id and status = 'pending' and expires_at > now()
  returning * into claim;

  if not found then
    raise exception 'This invite was already used or has expired. Ask the salon owner to resend it.';
  end if;

  -- Reactivate only an inactive staff record (or the same user). Never let an
  -- upsert overwrite a different active login if a race bypasses the check.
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
    where studioflow_staff_members.is_active = false
       or studioflow_staff_members.user_id = excluded.user_id
  returning * into member;

  if not found or member.id is null then
    raise exception 'This team member already has an active login. Change their role from Team instead.';
  end if;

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

-- Keep the anonymous lookup minimal while making legacy identity failures
-- visible before the browser offers a form that can never succeed.
create or replace function public.studioflow_staff_invite_lookup(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  invite public.studioflow_staff_invites;
  salon_name text;
  effective_status text;
  effective_branches text[];
begin
  if coalesce(btrim(p_token), '') = '' or length(btrim(p_token)) <> 64 then
    return jsonb_build_object('status', 'invalid');
  end if;

  select * into invite
  from public.studioflow_staff_invites i
  where i.token_hash = encode(extensions.digest(btrim(p_token), 'sha256'), 'hex');

  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;

  effective_status := case
    when invite.status = 'pending' and invite.expires_at <= now() then 'expired'
    else invite.status
  end;

  select coalesce(a.draft->'profile'->>'businessName', '') into salon_name
  from public.studioflow_accounts a where a.user_id = invite.owner_id;

  effective_branches := case
    when invite.all_branches then '{}'
    else public.studioflow_active_branch_ids(invite.owner_id, invite.branch_ids)
  end;

  return jsonb_build_object(
    'status', effective_status,
    'salonName', coalesce(salon_name, ''),
    'staffName', invite.staff_name,
    'role', public.studioflow_normalize_staff_access_role(invite.role),
    'permissions', to_jsonb(public.studioflow_staff_role_permissions(invite.role)),
    'branchIds', to_jsonb(effective_branches),
    'allBranches', invite.all_branches,
    'branchMissing', (not invite.all_branches and coalesce(cardinality(effective_branches), 0) = 0),
    'email', invite.email,
    'identityError', case
      when effective_status = 'pending' and lower(btrim(coalesce(invite.email, ''))) = '' then
        case when nullif(btrim(coalesce(invite.phone, '')), '') is not null then 'phone_only' else 'missing' end
      else null
    end,
    'expiresAt', invite.expires_at
  );
end
$function$;

revoke all on function public.studioflow_staff_invite_create(text, text, text[], text, text, integer, boolean) from public, anon;
grant execute on function public.studioflow_staff_invite_create(text, text, text[], text, text, integer, boolean) to authenticated, service_role;
revoke all on function public.studioflow_staff_invite_accept(text) from public, anon;
grant execute on function public.studioflow_staff_invite_accept(text) to authenticated, service_role;
revoke all on function public.studioflow_staff_invite_lookup(text) from public, anon, authenticated;
grant execute on function public.studioflow_staff_invite_lookup(text) to anon, authenticated, service_role;

commit;
