import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

const filename='20261218131716_retire_duplicate_vijaysalonjaipur_publication.sql';
const source=readFileSync('supabase/migrations/'+filename,'utf8');
const evidence=JSON.parse(readFileSync('docs/integrations/observed-production-migration-applications.json','utf8')).migrations.find(row=>row.file===filename);
assert.equal(createHash('sha256').update(readFileSync(evidence.production_sql_archive)).digest('hex'),evidence.production_sql_sha256);
const setup=`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA studioflow_private;
CREATE TABLE public.studioflow_websites(slug text PRIMARY KEY,content jsonb,published_at timestamptz);
CREATE VIEW public.public_salon_websites AS SELECT * FROM public.studioflow_websites WHERE published_at<=now();`;
const seed=`INSERT INTO public.studioflow_websites VALUES
('vijaysalojaipur','{"profile":{"businessName":"NEXORA SALON"}}',now()),
('vijaysalonjaipur','{"profile":{"businessName":"Star Salon"}}',now());`;
for(const tenantExists of [false,true]){
 const db=new PGlite();
 try{
  await db.exec(setup);
  if(tenantExists) await db.exec(seed);
  await db.exec(source);
  await db.exec(source);
  if(!tenantExists) await db.exec(seed);
  assert.deepEqual((await db.query('SELECT slug FROM public.public_salon_websites ORDER BY slug')).rows,[{slug:'vijaysalojaipur'}]);
  await db.exec("UPDATE public.studioflow_websites SET published_at=now() WHERE slug='vijaysalonjaipur'");
  assert.deepEqual((await db.query('SELECT slug FROM public.public_salon_websites ORDER BY slug')).rows,[{slug:'vijaysalojaipur'}]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public.studioflow_websites')).rows[0].n,2);
  assert.equal((await db.query("SELECT has_function_privilege('anon','studioflow_private.keep_retired_vijaysalonjaipur_unpublished()','EXECUTE') AS permitted")).rows[0].permitted,false);
 }finally{await db.close();}
}
const db=new PGlite();
try{
 await db.exec(setup);
 await db.exec(seed);
 await db.exec("UPDATE public.studioflow_websites SET content='{}' WHERE slug='vijaysalonjaipur'");
 await assert.rejects(db.exec(source),/Retirement identity check failed/);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM public.public_salon_websites")).rows[0].n,2);
}finally{await db.close();}
console.log('PASS: retirement migration replay, existing and absent tenant, repeated migration, insert/update blocking, identity mismatch and function ACL; archived production source hash verified.');
