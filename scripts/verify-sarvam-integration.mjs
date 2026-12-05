import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const handler = read('server/sarvamVoice.ts');
const server = read('server.ts');
const env = read('.env.example');
const api = read('api/sarvam/[...path].ts');
const docs = read('docs/integrations/SARVAM-SAMVAAD.md');

assert.match(server, /app\.use\('\/api\/sarvam',\s*sarvamApiHandler\)/);
assert.match(server, /import \{ sarvamApiHandler \} from '\.\/server\/sarvamVoice'/);
assert.match(api, /sarvamApiHandler as default/);
assert.match(env, /SARVAM_API_KEY=/);
assert.match(env, /SARVAM_ORG_ID=/);
assert.match(env, /SARVAM_WORKSPACE_ID=/);
assert.match(env, /SARVAM_APP_ID=/);
assert.match(env, /SARVAM_TOOL_API_KEY=/);
assert.doesNotMatch(env, /VITE_SARVAM_/);

assert.match(handler, /https:\/\/apps\.sarvam\.ai\/api\/app-runtime\//);
assert.match(handler, /'X-API-Key': config\.apiKey/);
assert.match(handler, /'X-API-Key': config\\.apiKey/);
assert.doesNotMatch(handler, /apiKey:\\s*config\\.apiKey/);
assert.match(handler, /baseUrl: '\\/api\\/sarvam\\/'/i);
assert.match(docs, /apiKey: ''/);
assert.match(handler, /SARVAM_TOOL_API_KEY/);
assert.match(handler, /timingSafeEqual/);
assert.match(handler, /redirect: 'manual'/);
assert.match(handler, /studioflow-whatsapp-booking\/\s*\+ action|studioflow-whatsapp-booking.*action/s);
assert.match(handler, /calendarReserved: false/);
assert.match(handler, /paymentCreated: false/);
assert.match(handler, /live_action_disabled/);
assert.match(handler, /test-booking/);

assert.match(docs, /TEST ONLY/);
assert.match(docs, /does not create a row in `studioflow_bookings`/);
assert.match(docs, /never embed a Sarvam API key|never embed a Sarvam API key/i);
assert.match(docs, /Reschedule Appointment/);
assert.match(docs, /Cancel Appointment/);
assert.match(docs, /Send Reminder/);

console.log('PASS: Sarvam adapter keeps keys server-side and limits booking to the isolated TEST ledger.');
