import assert from 'node:assert/strict';

const OWNER = 'd9a00100-0000-4000-8000-000000000001';
const CUSTOMER = 'd9a00200-0000-4000-8000-000000000002';
const STRANGER = 'd9a00300-0000-4000-8000-000000000003';
const BOOKING = 'd9a00400-0000-4000-8000-000000000004';
const DEMO_BOOKING = 'd9a00500-0000-4000-8000-000000000005';
const quoteIdentifier = (value) => '"' + String(value).replaceAll('"','""') + '"';

async function insertBooking(db,id,payload) {
  const required = await db.query(
    "select column_name from information_schema.columns where table_schema='public' and table_name='studioflow_bookings' and is_nullable='NO' and column_default is null and is_generated='NEVER'"
  );
  const branch = await db.query(
    'select id from public.branches where site_id=$1 order by created_at,id limit 1',
    [OWNER]
  );
  const branchId = branch.rows[0]?.id ?? null;
  const values = new Map([
    ['id',id],['owner_id',OWNER],['customer_id',CUSTOMER],['site_id',OWNER],['salon_id',OWNER],
    ['branch_id',branchId],['stylist_id','phase02-fixture-stylist'],
    ['starts_at','2030-01-02T10:00:00.000Z'],['ends_at','2030-01-02T11:00:00.000Z'],
    ['status','pending'],['payload',JSON.stringify(payload)],['booking_reference',null],
    ['slot_pass_code',null],['slot_revision',1],['total_amount',800],['service_price',800],
    ['duration_minutes',60],['service_id','phase02-fixture-service'],['service_name','Phase 02 fixture service'],
    ['customer_name','Phase 02 Customer'],['customer_phone','9876543210'],['payment_status','unpaid'],
    ['source','manual'],
  ]);
  const missing = required.rows.map(row=>row.column_name).filter(name=>!values.has(name));
  assert.deepEqual(missing,[],'fixture must supply each NOT NULL booking column without a default');
  const columns = required.rows.map(row=>row.column_name);
  await db.query(
    'insert into public.studioflow_bookings(' + columns.map(quoteIdentifier).join(',') +
    ') values (' + columns.map((_,i)=>'$'+(i+1)).join(',') + ')',
    columns.map(name=>values.get(name))
  );
}

export async function verifyPhase02BookingSlotPass(db) {
  await db.query(
    'insert into auth.users(id,email) values ($1,$2),($3,$4),($5,$6)',
    [OWNER,'phase02-owner@example.test',CUSTOMER,'phase02-customer@example.test',STRANGER,'phase02-stranger@example.test']
  );
  await db.query(
    'insert into public.studioflow_accounts(user_id) values ($1) on conflict do nothing',
    [OWNER]
  );
  await db.query(
    'insert into public.studioflow_websites(owner_id,slug,content) values ($1,$2,$3) on conflict(owner_id) do nothing',
    [OWNER,'phase02-slot-pass-fixture','{}']
  );

  // Isolate Phase 02 triggers from unrelated booking side-effects in the offline harness.
  await db.exec('alter table public.studioflow_bookings disable trigger user');
  try {
    await db.exec('alter table public.studioflow_bookings enable trigger studioflow_booking_reference_guard');
    await db.exec('alter table public.studioflow_bookings enable trigger studioflow_booking_slot_pass_lifecycle');
    await db.exec('alter table public.studioflow_bookings enable trigger studioflow_a_issue_confirmed_slot_pass');

    await insertBooking(db,BOOKING,{demo:false,phase02_fixture:true});
    const first = (await db.query(
      'select booking_reference,slot_pass_code,slot_revision from public.studioflow_bookings where id=$1',[BOOKING]
    )).rows[0];
    assert.match(first.booking_reference,/^[A-F0-9]{12}$/);
    assert.equal(first.slot_pass_code,null);
    assert.equal(first.slot_revision,1);

    await db.query("update public.studioflow_bookings set status='confirmed' where id=$1",[BOOKING]);
    let current = (await db.query(
      'select booking_reference,slot_pass_code,slot_revision from public.studioflow_bookings where id=$1',[BOOKING]
    )).rows[0];
    assert.equal(current.booking_reference,first.booking_reference);
    assert.match(current.slot_pass_code,/^NX-[0-9]{6}$/);

    const history = async () => (await db.query(
      'select pass_code,slot_revision,invalidated_at,invalidation_reason from public.studioflow_slot_passes where booking_id=$1 order by issued_at,id',
      [BOOKING]
    )).rows;
    let rows = await history();
    assert.equal(rows.length,1);
    assert.equal(rows[0].invalidated_at,null);
    const firstCode = rows[0].pass_code;
    const stableReference = current.booking_reference;

    await db.query(
      "update public.studioflow_bookings set booking_reference='CLIENT-CHANGED' where id=$1",
      [BOOKING]
    );
    assert.equal((await db.query(
      'select booking_reference from public.studioflow_bookings where id=$1',[BOOKING]
    )).rows[0].booking_reference,stableReference);

    await db.query(
      'update public.studioflow_bookings set starts_at=$1,ends_at=$2 where id=$3',
      ['2030-01-02T11:00:00.000Z','2030-01-02T12:00:00.000Z',BOOKING]
    );
    rows = await history();
    assert.equal(rows.length,2);
    const retired = rows.find(row=>row.pass_code===firstCode);
    const activeAfterMove = rows.filter(row=>row.invalidated_at===null);
    assert.equal(retired.invalidation_reason,'rescheduled');
    assert.equal(activeAfterMove.length,1);
    assert.equal(activeAfterMove[0].slot_revision,2);
    const movedCode = activeAfterMove[0].pass_code;
    assert.notEqual(movedCode,firstCode);

    await db.query("update public.studioflow_bookings set status='cancelled' where id=$1",[BOOKING]);
    rows = await history();
    assert.equal(rows.length,2);
    assert.equal(rows.filter(row=>row.invalidated_at===null).length,0);
    assert.equal(rows.find(row=>row.pass_code===movedCode).invalidation_reason,'cancelled');
    assert.equal((await db.query(
      'select slot_pass_code from public.studioflow_bookings where id=$1',[BOOKING]
    )).rows[0].slot_pass_code,null);

    await db.query("select set_config('request.jwt.claim.role','service_role',false)");
    await db.exec('set role service_role');
    await assert.rejects(
      db.query('select public.studioflow_issue_booking_slot_pass($1)',[BOOKING]),
      /Only confirmed non-demo bookings can receive a slot pass/
    );
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.role','',false)");

    await db.query("update public.studioflow_bookings set status='confirmed' where id=$1",[BOOKING]);
    rows = await history();
    assert.equal(rows.length,3);
    const activeAfterConfirm = rows.filter(row=>row.invalidated_at===null);
    assert.equal(activeAfterConfirm.length,1);
    assert.equal(activeAfterConfirm[0].slot_revision,2);
    assert.notEqual(activeAfterConfirm[0].pass_code,movedCode);
    const confirmedCode = activeAfterConfirm[0].pass_code;

    const privileges = (await db.query(
      "select has_function_privilege('anon','public.studioflow_issue_booking_slot_pass(uuid)','execute') anon_execute, has_function_privilege('authenticated','public.studioflow_issue_booking_slot_pass(uuid)','execute') authenticated_execute, has_function_privilege('service_role','public.studioflow_issue_booking_slot_pass(uuid)','execute') service_execute, has_function_privilege('authenticated','public.studioflow_customer_booking_pass(uuid)','execute') customer_read_execute, has_table_privilege('anon','public.studioflow_slot_passes','select') anon_table_read, has_table_privilege('authenticated','public.studioflow_slot_passes','select') authenticated_table_read, has_table_privilege('authenticated','public.studioflow_slot_passes','insert') authenticated_insert, has_table_privilege('authenticated','public.studioflow_slot_passes','update') authenticated_update, has_table_privilege('authenticated','public.studioflow_slot_passes','delete') authenticated_delete, (select relrowsecurity from pg_class where oid='public.studioflow_slot_passes'::regclass) rls"
    )).rows[0];
    assert.deepEqual(privileges,{
      anon_execute:false,authenticated_execute:false,service_execute:true,customer_read_execute:true,
      anon_table_read:false,authenticated_table_read:true,authenticated_insert:false,
      authenticated_update:false,authenticated_delete:false,rls:true,
    });

    await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
    await db.exec('set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[CUSTOMER]);
    assert.equal((await db.query(
      'select count(*)::int n from public.studioflow_slot_passes where booking_id=$1',[BOOKING]
    )).rows[0].n,3);
    const customerPass = (await db.query(
      'select public.studioflow_customer_booking_pass($1) pass',[BOOKING]
    )).rows[0].pass;
    assert.equal(customerPass.reference,stableReference);
    assert.equal(customerPass.slotPass,confirmedCode);

    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[OWNER]);
    assert.equal((await db.query(
      'select count(*)::int n from public.studioflow_slot_passes where booking_id=$1',[BOOKING]
    )).rows[0].n,3);

    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[STRANGER]);
    assert.equal((await db.query(
      'select count(*)::int n from public.studioflow_slot_passes where booking_id=$1',[BOOKING]
    )).rows[0].n,0);
    await assert.rejects(
      db.query(
        "insert into public.studioflow_slot_passes(booking_id,owner_id,customer_id,pass_code,slot_revision) values ($1,$2,$3,'NX-999999',1)",
        [BOOKING,OWNER,CUSTOMER]
      ),
      /permission denied|row-level security/i
    );
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.role','',false)");

    await insertBooking(db,DEMO_BOOKING,{demo:true,phase02_fixture:true});
    await db.query("update public.studioflow_bookings set status='confirmed' where id=$1",[DEMO_BOOKING]);
    assert.equal((await db.query(
      'select slot_pass_code from public.studioflow_bookings where id=$1',[DEMO_BOOKING]
    )).rows[0].slot_pass_code,null);

    await assert.rejects(
      db.query('delete from public.studioflow_bookings where id=$1',[BOOKING]),
      /foreign key|violates foreign key/i
    );
    console.log('PASS: Phase 02 immutable references, confirmed-only pass issue, active uniqueness, retained history, reschedule/cancel lifecycle, service-role issuer and owner/customer RLS.');
  } finally {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.role','',false)");
    await db.exec('alter table public.studioflow_bookings enable trigger user');
  }
}
