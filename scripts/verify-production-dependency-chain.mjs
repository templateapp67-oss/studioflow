// Full offline application harness plus the seven forward repairs in exact order.
// Historical offline harness includes optional draft fixtures unlike production.
// This never touches a hosted database, creates an actual backup, or enables a schedule.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createOfflineMigratedDb} from './lib/offline-migrated-db.mjs';
const {db}=await createOfflineMigratedDb({includeSubscriptions:true});
try {
 // Production has the applied canonical booking_source column/constraint; the
 // compact legacy harness does not. Apply those exact statements, not a shim.
 const baseline=readFileSync('supabase/migrations/20261116015750_nexora_whatsapp_booking_payment_engine.sql','utf8');
 await db.exec(baseline.slice(0,baseline.indexOf('alter table public.studioflow_payment_orders')));
 // The offline harness pre-installs the optional old backup draft; production
 // has no backup table. Only this throwaway database is adjusted to match.
 await db.exec('drop table if exists public.studioflow_accounts_backup');
 const inv=JSON.parse(readFileSync('scripts/fixtures/production-sourceless-migrations.json','utf8'));
 const files=readdirSync('supabase/migrations');
 const repairs=inv.dependency_repairs.map(repair=>({
  repair,file:files.find(file=>file.startsWith(repair.version+'_'))
 }));
 assert.equal(repairs.length,7);
 for(const {file} of repairs) {
   assert(file);
   try {await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));}
   catch(error){throw new Error('Forward dependency chain failed at '+file+': '+error.message,{cause:error});}
   console.log('PASS: combined migration '+file);
 }
 let verified=0;
 for(const {repair} of repairs) {
   for(const [signature,anon] of Object.entries(repair.rpcs??{})){
     const [proof]=(await db.query(`select p.oid is not null as present,
        has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
        has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
        exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl where acl.grantee=0 and acl.privilege_type='EXECUTE') as public_execute
        from pg_proc p where p.oid=to_regprocedure($1)`,['public.'+signature])).rows;
     assert.deepEqual(proof,{present:true,anon_execute:anon,authenticated_execute:true,public_execute:false},signature);
     verified++;
   }
   for(const [name,acl] of Object.entries(repair.tables??{})){
     const [proof]=(await db.query(`select c.relkind::text as kind,c.relrowsecurity as rls,
       array(select has_table_privilege('anon',c.oid,permission) from unnest(array['SELECT','INSERT','UPDATE','DELETE']) permission) as anon_acl,
       array(select has_table_privilege('authenticated',c.oid,permission) from unnest(array['SELECT','INSERT','UPDATE','DELETE']) permission) as authenticated_acl
       from pg_class c where c.oid=to_regclass($1)`,['public.'+name])).rows;
     assert.deepEqual(proof,{kind:'r',rls:true,anon_acl:[false,false,false,false],authenticated_acl:acl},name);
     verified++;
   }
 }
 assert.equal(verified,17);
 assert.equal((await db.query('select count(*)::int n from public.studioflow_accounts_backup')).rows[0].n,0);
 console.log('PASS: combined forward chain: 17/17 exact public dependencies and ACL/RLS contracts verified; empty backup target; no hosted data changed.');
} finally {await db.close();}
