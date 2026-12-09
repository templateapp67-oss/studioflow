import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync('supabase/migrations/20261208180000_marketplace_route_preparation.sql','utf8').replace(/\r\n/g, '\n');
const edge=readFileSync('supabase/functions/studioflow-payments/index.ts','utf8');
assert.match(sql,/primary key\(owner_id,environment\)/);
assert.match(sql,/idempotency_key text not null unique/);
assert.match(sql,/on conflict\(booking_id\) do nothing/);
assert.match(sql,/s.owner_id=auth.uid\(\)/);
assert.match(sql,/status='review_required'/);
assert.match(sql,/Asia\/Kolkata/);
assert.match(edge,/creds.mode==='test' && env\('ENABLE_LIVE_RAZORPAY_ROUTE'\)!=='true'/);
console.log('PASS: static Route preparation safety contracts (not provider integration).');


const entry=readFileSync('src/components/nexora-landing/sections/EntryPricingSection.tsx','utf8');
assert.match(entry,/disabled>Coming Soon/);
assert.doesNotMatch(entry,/studioflow_request_marketplace_partner/);
assert.match(sql,/MARKETPLACE_PARTNER_COMING_SOON/);

assert.match(sql,/as \$route_enrollment\$\n/);
assert.match(sql,/end \$route_enrollment\$;/);
