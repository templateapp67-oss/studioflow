import React from 'react';
import { act, create } from 'react-test-renderer';
import assert from 'node:assert/strict';
import { supabase } from '../src/lib/supabase';
import { StaffPayroll } from '../src/components/StaffPayroll';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const originalRpc = supabase.rpc;
const originalFrom = supabase.from;
const rpcCalls: string[] = [];
const tableReads: string[] = [];
(supabase as any).rpc = async (name: string) => {
  rpcCalls.push(name);
  if (name === 'staff_payroll_owner_salons') {
    return { data: [{ id: 'salon-1', name: 'Test Salon' }], error: null };
  }
  if (name === 'staff_payroll_owner_staff') {
    return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.staff_payroll_owner_staff in the schema cache' } };
  }
  return { data: [], error: null };
};
(supabase as any).from = (table: string) => {
  tableReads.push(table);
  const query: any = {
    select() { return query; },
    eq() { return query; },
    order() { return query; },
    limit() { return query; },
    in() { return query; },
    then(resolve: any, reject: any) {
      return Promise.resolve({ data: [], error: null }).then(resolve, reject);
    },
  };
  return query;
};

const text = (node: any): string => typeof node === 'string'
  ? node
  : Array.isArray(node)
    ? node.map(text).join(' ')
    : (node?.children || []).map(text).join(' ');
let renderer: any;
try {
  await act(async () => {
    renderer = create(<StaffPayroll />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(rpcCalls.includes('staff_payroll_owner_salons'));
  assert.ok(rpcCalls.includes('staff_payroll_owner_staff'));
  assert.ok(text(renderer.toJSON()).includes('The owner-only payroll projection is not enabled'));
  assert.ok(text(renderer.toJSON()).includes('direct public.staff access is intentionally disabled'));
  assert.equal(renderer.root.findAllByType('form').length, 0, 'private payroll forms stay hidden when the projection is missing');
  assert.ok(!tableReads.includes('staff'), 'the UI never falls back to a direct public.staff query');
  assert.ok(!text(renderer.toJSON()).includes('No payroll records'), 'missing projection is not shown as a valid empty payroll');
} finally {
  if (renderer) await act(async () => renderer.unmount());
  (supabase as any).rpc = originalRpc;
  (supabase as any).from = originalFrom;
}
console.log('PASS: missing owner payroll projection shows deployment failure, hides private controls, and never reads public.staff.');
