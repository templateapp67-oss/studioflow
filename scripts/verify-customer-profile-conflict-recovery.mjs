import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { PGlite } from '@electric-sql/pglite';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [app, profileHook, profileUi, appointments, deepLink, legacyMigration, rlsMigration, recoveryMigration, phoneNormalizer] = await Promise.all([
  read('../src/components/CustomerApp.tsx'),
  read('../src/components/customer/useCustomerProfile.ts'),
  read('../src/components/customer/Profile.tsx'),
  read('../src/components/customer/Appointments.tsx'),
  read('../src/lib/bookingDeepLink.ts'),
  read('../supabase/migrations/20261218135542_allow_legacy_customer_contact_profile_hydration.sql'),
  read('../supabase/migrations/20261218135543_harden_customer_phone_conflict_inventory.sql'),
  read('../supabase/migrations/20261218135545_customer_profile_contact_conflict_recovery.sql'),
  read('../src/lib/customerPhoneIdentity.ts'),
]);

assert.match(profileHook, /export function isCustomerIdentityConflictError/);
assert.match(profileHook, /const result=await readCustomerProfile\(uid\)/,
  'the authenticated customer profile must be loaded independently from preferences');
assert.match(profileHook, /catch\(e\)\{preferencesError=message\(e\);\}/,
  'a preferences failure must not turn a successful own-profile read into account.failed');
assert.match(profileHook, /setState\(\{uid,\.\.\.result,identityConflict,contactConflict:false,preferences,loaded:true,failed:false\}\)/,
  'the profile state remains loaded after an independent preferences failure');
assert.match(profileHook, /if\(!isCustomerIdentityConflictError\(error\)\)throw error/);
assert.match(profileHook, /from\('studioflow_android_profiles'\)[\s\S]*eq\('customer_id',uid\)\.maybeSingle\(\)/,
  "conflict fallback must read only the current user's RLS-scoped row");
assert.doesNotMatch(profileHook, /code==='23505'\s*&&\s*\/phone\|whatsapp\|contact\|identity/,
  'unrelated unique violations must not be classified as contact conflicts');
assert.match(profileHook, /studioflow_customer_update_non_contact_details/);
assert.match(profileHook, /studioflow_customer_update_contact_details/);
const saveDetailsSource = profileHook.slice(
  profileHook.indexOf('async function saveDetails'),
  profileHook.indexOf('async function uploadPhoto'),
);
const activeUidCheck = saveDetailsSource.indexOf('if(current.current!==uid)');
const contactRpcCall = saveDetailsSource.indexOf("supabase.rpc(contactRpc");
assert.ok(activeUidCheck >= 0 && activeUidCheck < contactRpcCall,
  'the active Auth UID must be rechecked after the non-contact RPC and before the contact RPC');
assert.match(profileHook, /Your name and date of birth were saved/);

assert.match(app, /account\.loaded&&account\.failed&&tab!=='bookings'&&!account\.contactConflict/,
  'only unrecoverable profile failures outside My Bookings may use the full-page blocker');
const fullPageStart=app.indexOf("if(session&&account.loaded&&account.failed&&tab!=='bookings'&&!account.contactConflict)");
const bookingsBranch=app.indexOf(":tab==='bookings'?", fullPageStart);
assert.ok(fullPageStart>=0 && bookingsBranch>fullPageStart, 'full-page recovery guard must be found before tab rendering');
assert.doesNotMatch(
  app.slice(fullPageStart,bookingsBranch),
  /account\.identityConflict/,
  'contact ambiguity must not select the full-page error experience',
);

assert.match(profileUi, /account\.identityConflict&&<section/);
assert.match(profileUi, /Review phone \/ WhatsApp/);
assert.match(profileUi, /NEXORA_KNOWLEDGE_BASE_URL/);
assert.match(profileUi, /No accounts have been merged/);

assert.match(appointments, /resolveOwnedBooking\(bookings,linkedBooking,signedIn\)/,
  'deep links resolve only against already-authorized owned bookings');
assert.match(deepLink, /params\.get\('tab'\) !== 'bookings'/);
assert.match(legacyMigration, /legacy\.phone_e164 = r\.phone_e164/);
assert.match(legacyMigration, /new\.customer_id = any\(legacy\.customer_ids\)/);
assert.match(legacyMigration, /new\.id = any\(legacy\.customer_ids\)/);
assert.match(rlsMigration, /enable row level security/i);
assert.match(rlsMigration, /revoke all on table[\s\S]*public, anon, authenticated/i);
assert.match(rlsMigration, /grant select on table[\s\S]*service_role/i);

assert.match(phoneNormalizer, /0091\[6-9\]/);
assert.match(recoveryMigration, /normalize_phone_e164\(p_phone\)/);
assert.ok(recoveryMigration.includes("if v_digits ~ '^0091[6-9][0-9]{9}$'"),
  'the shared Auth/contact E.164 normalizer must canonicalize 0091 before any uniqueness guard');
assert.match(recoveryMigration, /create or replace function studioflow_android_private\.update_customer_non_contact_details/);
assert.match(recoveryMigration, /create or replace function studioflow_android_private\.update_customer_contact_details/);
assert.match(recoveryMigration, /after update of phone, whatsapp_number/i,
  'identity refresh should not run for name or date-of-birth-only changes');
assert.match(recoveryMigration, /studioflow\.customer_profile_minimal_write/,
  'minimal profile recovery must suppress identity rehydration side effects during the seed insert');
assert.match(recoveryMigration, /grant execute on function public\.studioflow_customer_update_non_contact_details/);
assert.match(recoveryMigration, /grant execute on function public\.studioflow_customer_update_contact_details/);

assert.doesNotMatch(app, /update\(['"]auth\.users['"]\)/,
  'no browser-side Auth identity merge or phone reassignment is permitted');

// Exercise the real compiled profile reader with the PostgREST responses from
// both the older production schema and the fully migrated schema.
const readerModule = { exports: {} };
let mockDb;
const dependencies = {
  react: {
    useCallback: callback => callback,
    useEffect() {},
    useRef: current => ({ current }),
    useState: initial => [initial, () => {}],
  },
  '../../lib/supabase': { get supabase() { return mockDb; } },
  '../../lib/asyncDeadline': { withTimeout: value => value },
  '../../lib/normalizeWorkspace': { isRecord: value => value !== null && typeof value === 'object' && !Array.isArray(value) },
};
runInNewContext(ts.transpileModule(profileHook, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: readerModule.exports, require: name => dependencies[name] ?? {} });
const { readCustomerProfile, isMissingCustomerProfileSaveRpc } = readerModule.exports;
for (const rpc of ['studioflow_customer_update_non_contact_details', 'studioflow_customer_update_contact_details']) {
  for (const code of ['PGRST202', '42883']) {
    assert.equal(isMissingCustomerProfileSaveRpc({ code, message: 'Could not find the function public.' + rpc + '(p_name)' }, rpc), true);
  }
  assert.equal(isMissingCustomerProfileSaveRpc({ code: 'PGRST202', message: 'Could not find unrelated function' }, rpc), false);
  assert.equal(isMissingCustomerProfileSaveRpc({ code: '42501', message: 'permission denied for function ' + rpc }, rpc), false);
}
assert.match(saveDetailsSource, /No changes were saved/);
assert.match(saveDetailsSource, /Your contact details were not changed/);
assert.doesNotMatch(saveDetailsSource, /studioflow_android_(?:save_profile|update_customer_details)/);

const uid = '00000000-0000-0000-0000-000000000001';
const coreRow = { customer_id: uid, full_name: 'Test customer', phone: '9876543210' };
const guarded = { code: '23505', message: 'This phone or WhatsApp number is already associated with another Nexora account' };
let selects;
function useResponses(result, ...rows) {
  selects = [];
  mockDb = {
    rpc: async name => { assert.equal(name, 'studioflow_android_profile'); return result; },
    from(table) {
      assert.equal(table, 'studioflow_android_profiles');
      return { select(fields) {
        selects.push(fields);
        return { eq(column, value) {
          assert.equal(column, 'customer_id');
          assert.equal(value, uid);
          return { maybeSingle: async () => {
            assert.ok(rows.length, 'unexpected own-profile query');
            return rows.shift();
          } };
        } };
      } };
    },
  };
}
for (const [code, field] of [['42703', 'verified_phone_e164'], ['42703', 'phone_identity_status'], ['PGRST204', 'phone_identity_conflict_count']]) {
  useResponses({ error: guarded }, { error: { code, message: 'Missing column ' + field } }, { data: coreRow });
  const recovered = await readCustomerProfile(uid);
  assert.equal(recovered.profile.full_name, 'Test customer');
  assert.equal(recovered.profile.verified_phone_e164, undefined);
  assert.equal(recovered.profile.phone_identity_conflict_count, 0);
  assert.equal(recovered.identityConflict, true);
  assert.equal(selects.length, 2);
  assert.match(selects[0], new RegExp(field));
  assert.doesNotMatch(selects[1], /verified_phone_e164|phone_identity/);
}
useResponses({ error: guarded }, { data: { ...coreRow, verified_phone_e164: null, phone_identity_conflict_count: null } });
assert.equal((await readCustomerProfile(uid)).profile.verified_phone_e164, undefined);
assert.equal(selects.length, 1, 'null is not a schema error');
useResponses({ data: { ...coreRow, verified_phone_e164: '+919876543210', phone_identity_status: 'verified' } });
const verified = await readCustomerProfile(uid);
assert.equal(verified.profile.verified_phone_e164, '+919876543210');
assert.equal(verified.profile.phone_identity_status, 'verified');
assert.equal(selects.length, 0);
for (const error of [{ code: '42501', message: 'permission denied' }, { code: '42703', message: 'column full_name does not exist' }]) {
  useResponses({ error: guarded }, { error });
  await assert.rejects(readCustomerProfile(uid), thrown => thrown === error);
  assert.equal(selects.length, 1, 'permissions and unrelated schema failures must not retry');
}

const nonContactRpc = 'studioflow_customer_update_non_contact_details';
const contactRpc = 'studioflow_customer_update_contact_details';
for (const [missingRpc, expectedMessage] of [
  [nonContactRpc, /No changes were saved/],
  [contactRpc, /Your name and date of birth were saved[\s\S]*Your contact details were not changed/],
]) {
  const calls = [];
  mockDb = {
    async rpc(name) {
      calls.push(name);
      if (name === missingRpc) return { error: { code: 'PGRST202', message: 'Could not find public.' + name } };
      if (name === 'studioflow_android_profile') return { data: coreRow };
      assert.equal(name, nonContactRpc, 'never fall back to an older write RPC');
      return {};
    },
    from(table) {
      assert.equal(table, 'studioflow_customer_preferences');
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) };
    },
  };
  const account = readerModule.exports.useCustomerProfile({ user: { id: uid } }, 0);
  await assert.rejects(account.saveDetails('Test customer', '9876543210', '9876543210', '1990-01-01'),
    error => expectedMessage.test(error.message));
  assert.deepEqual(calls, missingRpc === nonContactRpc ? [nonContactRpc]
    : [nonContactRpc, contactRpc, 'studioflow_android_profile']);
}

const compatSql = await read('../supabase/migrations/20261218135547_customer_profile_verified_phone_compat.sql');
assert.match(compatSql, /notify pgrst, 'reload schema'/i);
const db = new PGlite();
try {
  await db.exec("create table public.studioflow_android_profiles (customer_id uuid primary key, phone text not null);");
  await db.query("insert into public.studioflow_android_profiles values ($1, '9876543210')", [uid]);
  await db.exec(compatSql);
  const { rows } = await db.query('select verified_phone_e164 from public.studioflow_android_profiles');
  assert.deepEqual(rows, [{ verified_phone_e164: null }], 'the migration must not infer verification');
  await db.query("update public.studioflow_android_profiles set verified_phone_e164 = $1", ['+919876543210']);
  await db.exec(compatSql);
  assert.deepEqual((await db.query('select verified_phone_e164 from public.studioflow_android_profiles')).rows,
    [{ verified_phone_e164: '+919876543210' }], 'a repeated migration must preserve existing verified values');
} finally {
  await db.close();
}
console.log('PASS: old-schema own-profile retry, nullable identity fields, unchanged permission errors and idempotent SQL.');
console.log('PASS: non-blocking profile recovery, Auth-UID-only fallback, contact-only identity checks, independent non-contact saves, normalization parity, bookings ownership and conflict-inventory RLS.');
