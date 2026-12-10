import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const handler = read('server/sarvamVoice.ts');
const gateway = read('server/voiceToolGateway.ts');
const scope = read('server/voiceScope.ts');
const guard = read('server/voiceSessionGuard.ts');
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
assert.match(env, /NEXORA_VOICE_SARVAM_BROWSER_SDK_READY=false/);
assert.doesNotMatch(env, /VITE_SARVAM_/);

assert.match(handler, /https:\/\/apps\.sarvam\.ai\/api\/app-runtime\//);
assert.ok(handler.includes("'X-API-Key': config.apiKey"));
assert.ok(!handler.includes("apiKey: config.apiKey"));
assert.ok(handler.includes("baseUrl: '/api/sarvam/'"));
assert.ok(docs.includes("apiKey: ''"));
assert.match(handler, /SARVAM_TOOL_API_KEY/);
assert.match(handler, /timingSafeEqual/);
assert.match(handler, /redirect: 'manual'/);
assert.match(handler, /executeSarvamVoiceTool/);
assert.match(handler, /voice_scope_token/);
assert.match(handler, /tenant_override_rejected/);
assert.match(handler, /live_action_disabled/);
assert.match(handler, /test-booking/);

assert.match(scope, /createHmac\('sha256'/);
assert.match(scope, /expiresAt: issuedAt \+ 600/);
assert.match(scope, /isSarvamBrowserSdkReady/);
assert.match(gateway, /studioflow-whatsapp-booking/);
assert.match(gateway, /'catalogue' \| 'availability' \| 'test-booking'/);
assert.match(gateway, /verifyVoiceScopeToken/);
assert.match(gateway, /input\.scope\.salonSlug/);
assert.match(gateway, /calendarReserved: false/);
assert.match(gateway, /paymentCreated: false/);
assert.match(gateway, /live_action_disabled/);
assert.match(guard, /NEXORA_VOICE_TEST_MODE === 'true'/);
assert.match(guard, /NEXORA_VOICE_SARVAM_BROWSER_SDK_READY === 'true'/);

assert.match(docs, /TEST booking request/i);
assert.match(docs, /studioflow_whatsapp_test_bookings/);
assert.match(docs, /Reschedule, cancellation and reminder/);
assert.match(docs, /voice_scope_token/);
assert.match(docs, /sarvam-conv-ai-sdk/);

console.log('PASS: Sarvam proxy uses server-only credentials and signed tenant-scoped TEST tools only.');
