import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {preparePreviewMigration} from './previewMigrationStatements.mjs';

// The archived payment-order prerequisite contains a later 25%-advance guard
// that already occupies the same function/trigger names the original receipts
// migration creates. Only replace that exact bootstrap pair on the empty,
// isolated Preview, inside the SAME transaction as the original migration.
const RECEIPTS='20261127143000_studioflow_web_checkout_receipts.sql';
const records=JSON.parse(readFileSync(new URL('../../docs/integrations/staging-bootstrap-history.json',import.meta.url),'utf8')).migration_records;
const archive=records.find(r=>r.version==='20261202110156' && r.name==='staging_bootstrap_payment_orders_manual_table');
const archivedBody=archive?.statements[0].match(/create or replace function studioflow_private\.guard_web_checkout_order\(\)[\s\S]*?as \$function\$([\s\S]*?)\$function\$;/)?.[1];
assert.ok(archivedBody?.includes('Order does not match the 25%% booking advance checkout'));
assert.ok(!archivedBody.includes('$archived_checkout_body$'));
const prepareReceiptsReplacement=`do $preview_checkout$
declare f oid := to_regprocedure('studioflow_private.guard_web_checkout_order()'); t oid;
begin
  lock table public.studioflow_bookings,public.studioflow_payment_orders in access exclusive mode;
  if exists(select from auth.users) or exists(select from public.studioflow_bookings)
     or exists(select from public.studioflow_payment_orders) then
    raise exception 'Preview checkout replacement requires empty Auth/bookings/orders';
  end if;
  select oid into t from pg_trigger where tgrelid='public.studioflow_payment_orders'::regclass
    and tgname='studioflow_guard_web_checkout_order';
  if f is null and t is null then return; end if;
  if not exists(select from pg_proc p join pg_language l on l.oid=p.prolang
      where p.oid=f and p.prosrc=$archived_checkout_body$${archivedBody}$archived_checkout_body$
        and p.prosecdef and p.proconfig=array['search_path=""']::text[]
        and p.proowner=(select oid from pg_roles where rolname=current_user)
        and l.lanname='plpgsql' and p.prorettype='trigger'::regtype)
     or not exists(select from pg_trigger where oid=t and tgfoid=f and tgtype=7
        and tgenabled='O' and tgnargs=0 and tgqual is null and not tgisinternal)
     or (select count(*) from pg_trigger where tgfoid=f)<>1 then
    raise exception 'Unexpected Preview checkout guard; refusing to replace it';
  end if;
  drop trigger studioflow_guard_web_checkout_order on public.studioflow_payment_orders restrict;
  drop function studioflow_private.guard_web_checkout_order() restrict;
end $preview_checkout$;`;
const verifyReceiptsReplacement=`do $preview_checkout_verify$
begin
  if not exists(select from pg_trigger t join pg_proc p on p.oid=t.tgfoid
      where t.tgrelid='public.studioflow_payment_orders'::regclass
        and t.tgname='studioflow_guard_web_checkout_order' and t.tgtype=7
        and t.tgenabled='O' and p.oid=to_regprocedure('studioflow_private.guard_web_checkout_order()')
        and p.prosecdef and position('Order does not match the booking checkout' in p.prosrc)>0) then
    raise exception 'Original checkout guard was not installed';
  end if;
end $preview_checkout_verify$;`;

// A genuine ledger entry is inserted only after the original SQL executes,
// with the isolation assertion before commit. Canonical source is unchanged.
export function previewReplayTransaction(client,guardSql) {
  const single=sql=>client.query({text:sql,values:[],queryMode:'extended'});
  async function transact(work){
    await client.query('begin');
    try{await work();await client.query('commit');}
    catch(error){await client.query('rollback').catch(()=>{});throw error;}
  }
  async function guard(){await single(guardSql);}
  return {
    async initialize(){
      // Exercise the *actual* API on this project. No synthetic cron or HTTP
      // request can become visible: savepoint rolls both back before commit.
      await transact(async()=>{
        await single('create extension if not exists pg_cron');
        await single('create extension if not exists pg_net with schema extensions');
        const idle=await client.query('select (select count(*)::integer from cron.job where active) jobs,(select count(*)::integer from net.http_request_queue) queue');
        assert.deepEqual(idle.rows[0],{jobs:0,queue:0},'Preview must have no pre-existing active cron jobs or queued HTTP');
        await guard();
        await client.query('savepoint preview_isolation_probe');
        const {rows:[r]}=await client.query("select cron.schedule('studioflow-preview-isolation-test','* * * * *','select 1') as jid");
        await client.query('select cron.alter_job($1,active:=false)',[r.jid]);
        const job=await client.query('select active from cron.job where jobid=$1',[r.jid]);
        assert.equal(job.rows[0]?.active,false,'Managed cron API did not disable probe');
        await client.query("select net.http_post(url:='https://example.invalid/preview-isolation')");
        const queue=await client.query('select count(*)::integer n from net.http_request_queue');
        assert.equal(queue.rows[0]?.n,1,'pg_net probe not visible in current transaction');
        await client.query('rollback to savepoint preview_isolation_probe');
        await guard();
      });
    },
    async prerequisite(sql,label){
      const plan=preparePreviewMigration(sql,label);
      await transact(async()=>{for(const s of plan.executable)await single(s);await guard();});
    },
    async apply(file,sql,expectedPrevious){
      assert.match(file,/^\d{14}_[a-zA-Z0-9_-]+\.sql$/);
      const {statements,executable}=preparePreviewMigration(sql,file);
      const version=file.slice(0,14),name=file.slice(15,-4);
      await transact(async()=>{
        // No concurrent replay or false history: verify exact predecessor in
        // the same transaction and never use UPDATE, ON CONFLICT or repair.
        const got=(await client.query('select version from supabase_migrations.schema_migrations order by version')).rows.map(x=>x.version);
        assert.deepEqual(got,expectedPrevious,'Preview migration ledger changed');
        await guard();
        if(file===RECEIPTS)await single(prepareReceiptsReplacement);
        for(const s of executable)await single(s);
        if(file===RECEIPTS)await single(verifyReceiptsReplacement);
        await guard();
        await client.query('insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3::text[])',[version,name,statements]);
      });
    },
    async verify(){await transact(guard);},
  };
}
