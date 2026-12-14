begin;

alter table public.in_app_notifications
  add column if not exists type text,
  add column if not exists link text,
  add column if not exists booking_id uuid,
  add column if not exists dedupe_key text,
  add column if not exists read_at timestamptz;

-- Preserve the existing subscription writer while removing its legacy columns.
do $migration$
declare
  definition text := pg_get_functiondef(
    'studioflow_private.dispatch_subscription_notifications()'::regprocedure
  );
  old_insert constant text :=
    'insert into public.in_app_notifications(owner_id,user_email,title,message,is_read,created_at)';
  old_values constant text :=
    'values(v_notice.owner_id,v_email,v_title,v_message,false,now());';
  new_insert constant text :=
    'insert into public.in_app_notifications(owner_id,title,message,created_at)';
  new_values constant text :=
    'values(v_notice.owner_id,v_title,v_message,now());';
begin
  if strpos(definition, old_insert) > 0 and strpos(definition, old_values) > 0 then
    execute replace(replace(definition, old_insert, new_insert), old_values, new_values);
  elsif strpos(definition, new_insert) = 0 or strpos(definition, new_values) = 0 then
    raise exception 'Unexpected subscription inbox writer definition';
  end if;

  if exists (
    select 1 from pg_attribute
    where attrelid = 'public.in_app_notifications'::regclass
      and attname = 'is_read' and not attisdropped
  ) then
    update public.in_app_notifications
       set read_at = coalesce(created_at, now())
     where is_read is true and read_at is null;
  end if;
end;
$migration$;

update public.in_app_notifications set created_at = now() where created_at is null;

drop policy if exists notifications_insert_owner on public.in_app_notifications;
drop policy if exists notifications_delete_owner on public.in_app_notifications;
drop policy if exists notifications_select_owner on public.in_app_notifications;
drop policy if exists notifications_update_owner on public.in_app_notifications;

alter table public.in_app_notifications
  drop column if exists user_email,
  drop column if exists is_read,
  alter column owner_id set not null,
  alter column title set not null,
  alter column message set not null,
  alter column created_at set not null,
  drop constraint if exists in_app_notifications_booking_type_check,
  drop constraint if exists in_app_notifications_internal_link_check;

alter table public.in_app_notifications
  add constraint in_app_notifications_booking_type_check check (
    (type is null and booking_id is null and link is null and dedupe_key is null)
    or (
      type is not null and type in (
        'salon_booking_confirmed',
        'customer_booking_confirmed',
        'customer_booking_rescheduled',
        'customer_booking_cancelled',
        'salon_booking_cancelled'
      ) and booking_id is not null
    )
  ),
  add constraint in_app_notifications_internal_link_check check (
    link is null or (
      left(link, 1) = '/' and left(link, 2) <> '//'
      and strpos(link, chr(92)) = 0 and link !~ '[[:space:][:cntrl:]]'
    )
  ),
  enable row level security;

drop index if exists public.idx_in_app_notifications_owner_id;
create index if not exists idx_in_app_notifications_owner_created
  on public.in_app_notifications (owner_id, created_at desc);
create index if not exists idx_in_app_notifications_owner_unread
  on public.in_app_notifications (owner_id) where read_at is null;
create unique index if not exists idx_in_app_notifications_owner_dedupe
  on public.in_app_notifications (owner_id, dedupe_key) where dedupe_key is not null;

revoke all on public.in_app_notifications from public, anon, authenticated;
revoke all (id, owner_id, type, title, message, link, booking_id, dedupe_key, read_at, created_at)
  on public.in_app_notifications from public, anon, authenticated;
grant select on public.in_app_notifications to authenticated;
grant update (read_at) on public.in_app_notifications to authenticated;

create policy notifications_select_owner on public.in_app_notifications
  for select to authenticated using (owner_id = (select auth.uid()));
create policy notifications_update_owner on public.in_app_notifications
  for update to authenticated
  using (owner_id = (select auth.uid()) and read_at is null)
  with check (owner_id = (select auth.uid()) and read_at is not null);

commit;
