// Direct, certificate-verified PostgreSQL writes for the manually approved
// empty OTP Preview. The Management API db-query route may be read-only even
// when the distinct database password has the authorized migration access.
import assert from 'node:assert/strict';
import pg from 'pg';
import { discoverSupabaseSessionPoolerUri } from './supabaseProductionConnection.mjs';
import { validateSupabaseDatabaseTarget } from './supabaseDatabaseTarget.mjs';
import { supabaseDatabaseTlsOptions } from './supabaseDatabaseTls.mjs';
import { previewReplayTransaction } from './previewReplayTransaction.mjs';
import { readFileSync } from 'node:fs';

const TARGET='jocmdjrqdhesvbmrlnko';
export async function openRegistrationPreviewWriter(env, versions, {
  discover=discoverSupabaseSessionPoolerUri,
  makeClient=config=>new pg.Client(config),
}={}) {
  assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(env.GITHUB_REPOSITORY,'templateapp67-oss/studioflow');
  assert.equal(env.GITHUB_REF,'refs/heads/feat/openwa-registration-otp');
  assert.equal(env.PREVIEW_MODE,'initialize_studioflow_preview');
  assert.equal(env.PREVIEW_AVAILABLE,'true');
  assert.equal(env.SUPABASE_PREVIEW_PROJECT_REF,TARGET);
  assert.ok(env.SUPABASE_ACCESS_TOKEN && env.SUPABASE_DB_PASSWORD);
  const connectionString=await discover({projectRef:TARGET,
    accessToken:env.SUPABASE_ACCESS_TOKEN,password:env.SUPABASE_DB_PASSWORD});
  const target=validateSupabaseDatabaseTarget(connectionString,TARGET);
  assert.ok(target.ok && target.mode==='session-pooler','Unexpected Preview database target');
  const client=makeClient({connectionString,ssl:supabaseDatabaseTlsOptions(),
    connectionTimeoutMillis:15000,application_name:'studioflow-registration-preview'});
  async function preflight(){
    const info=(await client.query(`select current_database() db,current_user db_role,
      current_setting('transaction_read_only') read_only,
      (select count(*)::integer from auth.users) users`)).rows[0];
    assert.deepEqual(info,{db:'postgres',db_role:'postgres',read_only:'off',users:0},
      'Preview writer is not the authorized writable, empty PostgreSQL database');
    const got=(await client.query('select version from supabase_migrations.schema_migrations order by version')).rows.map(x=>x.version);
    assert.ok(got.length>=35 && got.every((v,i)=>v===versions[i]),
      'Preview database ledger is not the reviewed migration prefix');
  }
  try{
    await client.connect();
    await preflight();
    const lock=await client.query('select pg_try_advisory_lock(410,4179) as locked');
    assert.equal(lock.rows[0]?.locked,true,'Another Preview replay is running');
  }catch(error){
    await client.end().catch(()=>{});
    throw error;
  }
  const replay=previewReplayTransaction(client,readFileSync(new URL('../preview-registration-isolation.sql',import.meta.url),'utf8'));
  return {
    async initialize(){await preflight();await replay.initialize();},
    async prerequisite(sql,label){await preflight();await replay.prerequisite(sql,label);},
    async apply(file,sql,previous){await preflight();await replay.apply(file,sql,previous);},
    async verify(){await preflight();await replay.verify();},
    close:()=>client.end(),
  };
}
