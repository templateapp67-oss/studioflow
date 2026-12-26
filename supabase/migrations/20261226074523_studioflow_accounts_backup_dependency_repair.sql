-- Restore the original snapshot-accounts target only. No account copies,
-- scheduling, retention changes or production data movement occur here.
begin;
create table if not exists public.studioflow_accounts_backup (
  like public.studioflow_accounts including defaults including constraints,
  snapshot_id bigint generated always as identity primary key,
  snapshot_date timestamptz not null default now()
);
comment on table public.studioflow_accounts_backup is
  'Service-only, append-only account snapshot target. Provisioning does not schedule or invoke snapshot-accounts.';
create unique index if not exists studioflow_accounts_backup_account_snapshot_idx
  on public.studioflow_accounts_backup(user_id,snapshot_date);
alter table public.studioflow_accounts_backup enable row level security;
revoke all on public.studioflow_accounts_backup from public,anon,authenticated,service_role;
grant select,insert on public.studioflow_accounts_backup to service_role;
revoke all on sequence public.studioflow_accounts_backup_snapshot_id_seq from public,anon,authenticated,service_role;
grant usage on sequence public.studioflow_accounts_backup_snapshot_id_seq to service_role;
drop policy if exists accounts_backup_service_read on public.studioflow_accounts_backup;
create policy accounts_backup_service_read on public.studioflow_accounts_backup
  for select to service_role using(true);
drop policy if exists accounts_backup_service_insert on public.studioflow_accounts_backup;
create policy accounts_backup_service_insert on public.studioflow_accounts_backup
  for insert to service_role with check(true);
commit;
