import test from 'node:test';
import assert from 'node:assert/strict';
import { isMissingRelation, isMissingRpc } from '../src/lib/missingRpc';

const RPC = 'studioflow_save_booking_message';

test('recognizes a missing PostgREST RPC only when its name is present', () => {
  assert.equal(isMissingRpc({
    code: 'PGRST202',
    message: `Could not find the function public.${RPC}(p_booking, p_message) in the schema cache`,
  }, RPC), true);
  assert.equal(isMissingRpc({ code: 'PGRST202', message: 'Could not find the function public.other_rpc()' }, RPC), false);
  assert.equal(isMissingRpc({ code: 'PGRST202', message: `Could not find the function public.prefix_${RPC}() in the schema cache` }, RPC), false);
});

test('recognizes an undefined SQL RPC but not an unrelated nested function failure', () => {
  assert.equal(isMissingRpc({ code: '42883', message: `function public.${RPC}(uuid, text) does not exist` }, RPC), true);
  assert.equal(isMissingRpc({ code: '42883', message: 'function public.normalize_phone(text) does not exist' }, RPC), false);
});

test('does not hide authorization, validation, or transport failures', () => {
  assert.equal(isMissingRpc({ code: '42501', message: 'permission denied for function studioflow_save_booking_message' }, RPC), false);
  assert.equal(isMissingRpc({ code: '22023', message: 'message exceeds the limit' }, RPC), false);
  assert.equal(isMissingRpc(new Error('network unavailable'), RPC), false);
});

test('recognizes an absent PostgREST relation only when the exact name is present', () => {
  assert.equal(isMissingRelation({
    code: 'PGRST205',
    message: "Could not find the table 'public.studioflow_academy_enquiries' in the schema cache",
  }, 'studioflow_academy_enquiries'), true);
  assert.equal(isMissingRelation({
    code: 'PGRST205',
    message: "Could not find the table 'public.other_table' in the schema cache",
  }, 'studioflow_academy_enquiries'), false);
  assert.equal(isMissingRelation({
    code: '42P01',
    message: 'relation "public.studioflow_owner_expenses" does not exist',
  }, 'public.studioflow_owner_expenses'), true);
  assert.equal(isMissingRelation({
    code: 'PGRST205',
    message: "Could not find the table 'public.studioflow_owner_expenses_archive' in the schema cache",
  }, 'studioflow_owner_expenses'), false);
});

test('does not treat missing columns, denied access, empty results, or transport failures as missing relations', () => {
  const table = 'studioflow_owner_expenses';
  assert.equal(isMissingRelation({ code: '42703', message: `column ${table}.owner_id does not exist` }, table), false);
  assert.equal(isMissingRelation({ code: '42501', message: `permission denied for table ${table}` }, table), false);
  assert.equal(isMissingRelation({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, table), false);
  assert.equal(isMissingRelation(new Error('network unavailable'), table), false);
});
