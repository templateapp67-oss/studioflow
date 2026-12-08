import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const file='20261205090000_harden_public_trigger_function_acls.sql',sql=readFileSync('supabase/pending-features/'+file,'utf8');
for(const p of [/revoke execute on function public\.sync_owner_template_catalogue\(\)[\s\S]*?from public, anon/i,/grant execute on function public\.sync_owner_template_catalogue\(\)[\s\S]*?to authenticated, service_role/i,/revoke execute on function public\.check_max_salon_social_videos\(\)[\s\S]*?from public, anon/i,/grant execute on function public\.check_max_salon_social_videos\(\)[\s\S]*?to authenticated, service_role/i,/set search_path = ''/i])assert.match(sql,p);
const pending=JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json','utf8'));
assert.equal(pending.status,'pending_owner_review');assert.ok(pending.deferred_owner_review.some(x=>x.file===file && x.path==='supabase/pending-features/'+file));
assert.ok(!pending.migrations.some(x=>x.file===file));
console.log('PASS: original trigger ACL hardening draft preserved outside executable migrations, pending separate owner review.');
