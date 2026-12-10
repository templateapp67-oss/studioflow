import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const OWNER = 'd9a00100-0000-4000-8000-000000000001';
const CUSTOMER = 'd9a00200-0000-4000-8000-000000000002';
const NEXT_CUSTOMER = 'd9a00300-0000-4000-8000-000000000003';
const BOOKING = 'd9a00400-0000-4000-8000-000000000004';
const DEMO = 'd9a00500-0000-4000-8000-000000000005';

export async function verifyPhase02BookingSlotPass(db) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const hours = days.map(day => ({day, enabled: true, fromTime: '09:00', toTime: '20:00'}));
  const content = {
    profile: {businessName: 'Phase 02 Slot Pass', businessType: 'barber'},
    stylists: [{id: 'phase02-stylist', name: 'Phase 02 Stylist', role: 'Stylist', status: 'Available', schedule: hours}],
  };
  await db.query('insert into auth.users(id) values ($1), ($2), ($3)', [OWNER, CUSTOMER, NEXT_CUSTOMER]);
  await db.query('insert into public.studioflow_accounts(user_id, draft) values ($1, $2)', [OWNER, content]);
  await db.query(
    'insert into public.studioflow_websites(owner_id, slug, content) values ($1, $2, $3)',
    [OWNER, 'phase02-slot-pass-fixture', content]
  );
  const {rows: [{id: branch}]} = await db.query(
    'insert into public.branches(site_id, name, operating_hours) values ($1, $2, $3) returning id',
    [OWNER, 'Phase 02 Branch', JSON.stringify(hours)]
  );
  await db.query(
    `insert into public.studioflow_staff_branch_schedules
       (site_id, branch_id, staff_id, day_of_week, starts_at, ends_at, is_active)
     select $1, $2, 'phase02-stylist', day, '09:00', '20:00', true
     from unnest($3::text[]) as days(day)`,
    [OWNER, branch, days]
  );

  const insertBooking = (id, status, payload, day) => db.query(
    `insert into public.studioflow_bookings
       (id, owner_id, customer_id, branch_id, stylist_id, status, starts_at, ends_at, total_amount, payload)
     values ($1, $2, $3, $4, 'phase02-stylist', $5,
       ($6::date + time '10:00') at time zone 'UTC',
       ($6::date + time '11:00') at time zone 'UTC', 800, $7)`,
    [id, OWNER, CUSTOMER, branch, status, day, JSON.stringify(payload)]
  );
  const readBooking = async () => (await db.query(
    'select booking_reference, slot_pass_code from public.studioflow_bookings where id = $1',
    [BOOKING]
  )).rows[0];
  const readHistory = async (id = BOOKING) => (await db.query(
    `select revision, code, owner_id_at_issue, customer_id_at_issue, invalidated_reason
     from public.studioflow_booking_slot_passes where booking_id = $1 order by revision`,
    [id]
  )).rows;

  await insertBooking(BOOKING, 'pending', {}, '2030-01-02');
  const original = await readBooking();
  assert.ok(original.booking_reference, 'pending booking has a stable reference');
  assert.equal(original.slot_pass_code, null);
  assert.deepEqual(await readHistory(), []);
  await insertBooking(DEMO, 'confirmed', {demo: true}, '2030-01-03');
  assert.deepEqual(await readHistory(DEMO), [], 'demo bookings do not get a pass');

  await db.query("update public.studioflow_bookings set status = 'confirmed' where id = $1", [BOOKING]);
  const first = {
    revision: 1,
    code: (await readBooking()).slot_pass_code,
    owner_id_at_issue: OWNER,
    customer_id_at_issue: CUSTOMER,
    invalidated_reason: null,
  };
  assert.match(first.code, /^NX-.+-R1$/);
  assert.deepEqual(await readHistory(), [first]);
  assert.equal((await readBooking()).booking_reference, original.booking_reference);

  const migration = readFileSync('supabase/migrations/20261210120500_studioflow_slot_pass_ownership_history.sql', 'utf8');
  await db.query(
    `update public.studioflow_booking_slot_passes
     set owner_id_at_issue = null, customer_id_at_issue = null where booking_id = $1`,
    [BOOKING]
  );
  await db.exec(migration);
  assert.deepEqual(await readHistory(), [first], 'migration backfills preexisting passes');

  await db.query('update public.studioflow_bookings set customer_id = $2 where id = $1', [BOOKING, NEXT_CUSTOMER]);
  await db.exec(migration);
  assert.deepEqual(await readHistory(), [first], 'customer reassignment and migration replay leave the snapshot intact');

  await db.query(
    `update public.studioflow_bookings
     set starts_at = starts_at + interval '2 hours', ends_at = ends_at + interval '2 hours'
     where id = $1`,
    [BOOKING]
  );
  const second = {
    revision: 2,
    code: (await readBooking()).slot_pass_code,
    owner_id_at_issue: OWNER,
    customer_id_at_issue: NEXT_CUSTOMER,
    invalidated_reason: null,
  };
  assert.match(second.code, /^NX-.+-R2$/);
  assert.notEqual(second.code, first.code);
  assert.deepEqual(await readHistory(), [{...first, invalidated_reason: 'rescheduled'}, second]);

  await db.query("update public.studioflow_bookings set status = 'cancelled' where id = $1", [BOOKING]);
  assert.deepEqual(await readBooking(), {booking_reference: original.booking_reference, slot_pass_code: null});
  assert.deepEqual(await readHistory(), [
    {...first, invalidated_reason: 'rescheduled'},
    {...second, invalidated_reason: 'cancelled'},
  ]);

  for (const role of ['anon', 'authenticated']) {
    const {rows: [privileges]} = await db.query(
      `select has_table_privilege($1, 'public.studioflow_booking_slot_passes', 'SELECT, INSERT, UPDATE, DELETE') as history,
              has_function_privilege($1, 'studioflow_private.capture_booking_pass_ownership()', 'EXECUTE') as capture`,
      [role]
    );
    assert.deepEqual(privileges, {history: false, capture: false});
  }
  console.log('PASS: canonical slot passes retain private ownership snapshots across backfill, reassignment, reschedule and cancellation.');
}
