import assert from 'node:assert/strict';
import {preparePreviewMigration} from './previewMigrationStatements.mjs';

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
        for(const s of executable)await single(s);
        await guard();
        await client.query('insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3::text[])',[version,name,statements]);
      });
    },
    async verify(){await transact(guard);},
  };
}
