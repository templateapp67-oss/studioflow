import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
try {
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create table public.studioflow_accounts(user_id uuid primary key,template_id text,draft jsonb not null,revision integer not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
 insert into public.studioflow_accounts(user_id,template_id,draft,revision) values('11111111-1111-4111-8111-111111111111','test','{}',1);
 `);
 const sql=readFileSync('supabase/migrations/20261226074523_studioflow_accounts_backup_dependency_repair.sql','utf8');
 await db.exec(sql);await db.exec(sql);
 assert.equal((await db.query('select count(*)::int n from public.studioflow_accounts_backup')).rows[0].n,0,'provisioning must not copy accounts');
 const account='11111111-1111-4111-8111-111111111111';
 for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);
   await assert.rejects(db.query('select * from public.studioflow_accounts_backup'),/permission denied/);
   await assert.rejects(db.query("insert into public.studioflow_accounts_backup(user_id,draft,revision) values($1,'{}',1)",[account]),/permission denied/);
   await db.exec('reset role');
 }
 await db.exec('set role service_role');
 await db.query("insert into public.studioflow_accounts_backup(user_id,template_id,draft,revision,snapshot_date) values($1,'test','{}',1,'2026-01-01'),($1,'test','{}',2,'2026-01-02')",[account]);
 assert.equal((await db.query('select count(*)::int n from public.studioflow_accounts_backup')).rows[0].n,2,'separate snapshots of the same account are allowed');
 await assert.rejects(db.query("insert into public.studioflow_accounts_backup(user_id,draft,revision,snapshot_date) values($1,'{}',1,'2026-01-01')",[account]),/duplicate key/);
 await assert.rejects(db.query('delete from public.studioflow_accounts_backup'),/permission denied/);
 await assert.rejects(db.query("update public.studioflow_accounts_backup set revision=99"),/permission denied/);
 await db.exec('reset role');await db.exec(sql);
 assert.equal((await db.query('select count(*)::int n from public.studioflow_accounts_backup')).rows[0].n,2);
 console.log('PASS: empty provisioned backup target, append-only multiple snapshots per account, service-only access, no scheduler or copy, idempotent migration.');
} finally {await db.close();}
