import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema studioflow_private;
    create function studioflow_private.availability(text, text, date, text) returns jsonb
      language sql security definer set search_path = ''
      return jsonb_build_array(jsonb_build_object('service', $2));
    create function studioflow_private.branch_slots(text, jsonb, date, text, uuid) returns jsonb
      language sql security definer set search_path = ''
      return jsonb_build_array(
        jsonb_build_object('time', '10:30', 'available', true, 'services', $2),
        jsonb_build_object('time', '09:30', 'available', false),
        jsonb_build_object('time', '10:00', 'available', true)
      );
    revoke all on all functions in schema studioflow_private from public;
    grant execute on function studioflow_private.availability(text, text, date, text),
      studioflow_private.branch_slots(text, jsonb, date, text, uuid) to anon, authenticated;
    create function public.studioflow_available_slots(p_slug text, p_service_id text, p_date date, p_stylist_id text)
      returns jsonb language sql stable security invoker set search_path = ''
      as 'select studioflow_private.availability($1, $2, $3, $4)';
  `);
  const single = "select public.studioflow_available_slots('salon', 'cut', date '2026-12-04', 'any') as slots";
  await db.exec('set role anon');
  await assert.rejects(db.query(single), { code: '42501' });
  await db.exec('reset role');
  const migration = readFileSync('supabase/migrations/20261204060000_fix_public_booking_slot_permissions.sql', 'utf8');
  await db.exec(migration);

  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    assert.deepEqual((await db.query(single)).rows[0].slots, [{ service: 'cut' }]);
    const branch = "'00000000-0000-4000-8000-000000000001'::uuid";
    const branchSingle = await db.query(`select public.studioflow_branch_available_slots('salon', 'cut', date '2026-12-04', 'any', ${branch}) as slots`);
    assert.deepEqual(branchSingle.rows[0].slots[0].services, ['cut']);
    const bundle = await db.query(`select public.studioflow_branch_android_slots('salon', '["cut","colour"]'::jsonb, date '2026-12-04', 'any', ${branch}) as slots`);
    assert.deepEqual(bundle.rows[0].slots, [
      { time: '10:00', available: true },
      { time: '10:30', available: true, services: ['cut', 'colour'] },
    ]);
    await assert.rejects(db.query("select studioflow_private.availability('salon', 'cut', current_date, 'any')"), { code: '42501' });
    await db.exec('reset role');
  }
  console.log('PASS: guest and signed-in slot lookups work without private schema access.');
} finally {
  await db.close();
}
