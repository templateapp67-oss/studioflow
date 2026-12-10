import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const migration=readFileSync('supabase/migrations/20261122045445_studioflow_refund_queue_rpc.sql','utf8'),payment=readFileSync('supabase/functions/studioflow-payments/index.ts','utf8'),lower=migration.toLowerCase();
for(const p of [/create or replace function public\.studioflow_expire_unpaid_holds\s*\(/i,/create or replace function public\.studioflow_claim_refunds\s*\(/i,/security definer[\s\S]*?set search_path to ''/i,/auth\.role\(\) is distinct from 'service_role'/i,/for update skip locked/i,/refund_required/i])assert.match(migration,p);
for(const p of [/studioflow_record_refund_event/,/studioflow_prepare_refund_request/,/studioflow_claim_refunds/,/studioflow_note_refund_worker_failure/,/X-Refund-Idempotency/,/refunds\?count=100/])assert.match(payment,p);
assert.doesNotMatch(payment,/requeueForReconciliation|retryQueued:queued|error:ledgerError/);
assert.doesNotMatch(lower,/\bcreate\s+table\b|\balter\s+table\b|\b(drop|create)\s+policy\b/);
console.log('PASS: current service-role refund worker and persisted idempotency contract.');
