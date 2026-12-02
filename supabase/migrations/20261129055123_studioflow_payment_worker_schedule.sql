create schema if not exists studioflow_private;
-- Same rule as 20261129120000: this file is recorded as applied by production
-- and must stay safe to replay, so it never drops the browser-role USAGE that
-- the invoker-security public wrappers depend on.
do $$
begin
  if not has_schema_privilege('authenticated', 'studioflow_private', 'USAGE') then
    execute 'grant usage on schema studioflow_private to authenticated';
  end if;
end $$;
grant usage on schema studioflow_private to service_role;

create table if not exists studioflow_private.payment_worker (
  id boolean primary key default true check (id),
  secret_id uuid not null,
  token_hash text not null
);
alter table studioflow_private.payment_worker enable row level security;
revoke all on studioflow_private.payment_worker from public, anon, authenticated;
grant all on studioflow_private.payment_worker to service_role;

do $$
declare
  token text := encode(extensions.gen_random_bytes(32), 'hex');
  secret_id uuid;
begin
  if not exists (select 1 from studioflow_private.payment_worker) then
    select vault.create_secret(token, 'studioflow_payment_refund_worker',
      'Private payment refund worker authentication') into secret_id;
    insert into studioflow_private.payment_worker (secret_id, token_hash)
    values (secret_id, encode(extensions.digest(token, 'sha256'), 'hex'));
  end if;
end $$;

create or replace function public.studioflow_payments_verify_worker(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select length(coalesce(p_token, '')) = 64 and exists (
    select 1 from studioflow_private.payment_worker
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  )
$$;

create or replace function public.studioflow_payment_health()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'agedCreatedOrders', (select count(*) from public.studioflow_payment_orders
      where status = 'created' and created_at < now() - interval '60 minutes'),
    'agedRefundRequired', (select count(*) from public.studioflow_payment_orders
      where status = 'refund_required' and created_at < now() - interval '15 minutes'),
    'agedRefunding', (select count(*) from public.studioflow_payment_orders
      where status = 'refunding' and created_at < now() - interval '15 minutes')
  )
$$;

create or replace function studioflow_private.dispatch_payment_worker()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text;
  request_id bigint;
begin
  select v.decrypted_secret into token
  from vault.decrypted_secrets v
  join studioflow_private.payment_worker c on c.secret_id = v.id;
  if token is null then
    return null;
  end if;
  select net.http_post(
    url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-payments',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-token', token),
    body := '{"action":"workerTick"}'::jsonb,
    timeout_milliseconds := 30000
  ) into request_id;
  return request_id;
end $$;

revoke all on function public.studioflow_payments_verify_worker(text),
  public.studioflow_payment_health(), studioflow_private.dispatch_payment_worker()
  from public, anon, authenticated;
grant execute on function public.studioflow_payments_verify_worker(text),
  public.studioflow_payment_health(), studioflow_private.dispatch_payment_worker()
  to service_role;

do $$
begin
  perform cron.unschedule('studioflow-payment-worker');
exception when others then
  null;
end $$;
select cron.schedule('studioflow-payment-worker', '* * * * *',
  'select studioflow_private.dispatch_payment_worker()');
