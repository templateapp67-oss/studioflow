import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const social=readFileSync('supabase/migrations/20261210120300_harden_public_social_video_publication.sql','utf8');
const booking=readFileSync('supabase/migrations/20261127143001_booking_slot_availability_repair.sql','utf8');
assert.match(social,/\bbegin;[\s\S]*\bcommit;\s*$/i);
assert.match(social,/\$function\$\s*;\s*commit;\s*$/i,
  'the SQL function definition must terminate before COMMIT so production migration execution does not parse COMMIT as part of CREATE FUNCTION');
assert.match(social,/function public\.get_salon_social_videos\(p_slug text\)[\s\S]*?where w\.slug = p_slug\s+and w\.published_at is not null\s+and w\.published_at <= now\(\)\s+and v\.is_active/i);
assert.match(booking,/function public\.studioflow_branch_specialists\([\s\S]*?where slug=p_slug and published_at<=now\(\);\s*if w\.owner_id is null/i);
assert.match(booking,/function public\.studioflow_mens_slots\([\s\S]*?where w\.slug=p_slug and w\.published_at<=now\(\)/i);
assert.equal((social.match(/create or replace function public\./gi)||[]).length,1);
assert.doesNotMatch(social,/drop function|drop table|drop policy/i);
console.log('PASS: social video, branch specialist and men salon RPC publication guards preserved.');
