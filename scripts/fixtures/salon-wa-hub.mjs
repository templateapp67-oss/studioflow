import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222",
  c = "33333333-3333-4333-8333-333333333333";
const exec = async (q) => {
  try {
    return await db.exec(q);
  } catch (e) {
    console.log(e.message, e.where, e.position);
    throw new Error("SQL failed");
  }
};
await exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);insert into auth.users values ('${a}'),('${b}'),('${c}');create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;grant usage on schema auth to authenticated;
create table studioflow_bookings(owner_id uuid,id uuid primary key,status text,payload jsonb);
create table studioflow_payment_orders(booking_id uuid,status text,amount_paise bigint,payment_id text);
create table salon_whatsapp_message_log(owner_id uuid,recipient_wa_id text,direction text,message_kind text,metadata jsonb);
set test.uid='${a}';`);
await exec(
  readFileSync("supabase/migrations/20261221130000_salon_wa_hub.sql", "utf8"),
);
const scalar = async (q) => (await db.query(q)).rows[0].n;
await exec(`set role authenticated;insert into wa_settings(owner_id,flags,rules) values ('${a}','{"automation":true,"broadcast":true,"inbox":true,"razorpay":true}','{"confirmed":true,"reminder":true,"review":true,"reviewUrl":"https://example.org","rebook":true}');
insert into wa_contacts(owner_id,phone,name,vip,consent_at,consent_source) values ('${a}','919000000000','A',true,now(),'signed');
insert into wa_agents values ('${a}','${b}');`);
assert.equal(await scalar("select count(*)::int n from wa_templates"), 22);
await assert.rejects(db.exec("update wa_templates set approved=true"));
await assert.rejects(db.exec("select wa_claim()"));
const schedule = `insert into wa_campaigns(owner_id,template,segment,run_at) values ('${a}','combo_hi','VIP',now())`;
await assert.rejects(db.exec(schedule));
await exec(`reset role;update wa_templates set approved=true,provider_name='fixture',provider='cloud' where code='combo_hi';set role authenticated;${schedule};reset role;
insert into studioflow_bookings values ('${a}','${b}','confirmed','{"date":"2030-02-11","time":"13:00","clientPhone":"9000000000"}');
update studioflow_bookings set status='confirmed';
insert into studioflow_payment_orders values ('${b}','captured',19900,'fixture');
insert into salon_whatsapp_message_log values ('${a}','919000000000','inbound','conversation','{"text":"hello","ad_id":"click"}');`);
assert.equal(await scalar("select count(*)::int n from wa_jobs"), 3);
assert.equal(await scalar("select count(*)::int n from wa_claim()"), 2);
assert.equal(await scalar("select count(*)::int n from wa_claim()"), 0);
assert.equal(await scalar("select status n from wa_payments"), "paid");
await exec(
  `update studioflow_bookings set status='completed';set role authenticated;set test.uid='${c}'`,
);
assert.equal(await scalar("select count(*)::int n from wa_messages"), 0);
await exec(
  `set test.uid='${b}';insert into wa_messages(owner_id,phone,body,kind) values('${a}','919000000000','call back','note')`,
);
assert.equal(await scalar("select count(*)::int n from wa_messages"), 2);
assert.equal(await scalar("select count(*)::int n from wa_contacts"), 0);
await exec(
  `reset role;insert into salon_whatsapp_message_log values ('${a}','919000000000','inbound','conversation','{"text":"STOP"}');set role authenticated;set test.uid='${a}'`,
);
assert.equal(
  await scalar("select count(*)::int n from wa_jobs where state='queued'"),
  0,
);
await assert.rejects(db.exec(schedule));
console.log(
  "PASS SQL migration, events, isolation, team notes, consent, claim, payments",
);
await db.close();
