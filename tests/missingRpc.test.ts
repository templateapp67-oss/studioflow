import test from 'node:test';
import assert from 'node:assert/strict';
import { isMissingRpc } from '../src/lib/missingRpc';

const RPC = 'studioflow_save_booking_message';

test('recognizes a missing PostgREST RPC only when its name is present', () => {
  assert.equal(isMissingRpc({
    code: 'PGRST202',
    message: `Could not find the function public.${RPC}(p_booking, p_message) in the schema cache`,
  }, RPC), true);
  assert.equal(isMissingRpc({ code: 'PGRST202', message: 'Could not find the function public.other_rpc()' }, RPC), false);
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
