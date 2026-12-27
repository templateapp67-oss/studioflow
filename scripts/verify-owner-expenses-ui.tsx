import React from 'react';
import { act, create } from 'react-test-renderer';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OwnerExpensesPanel } from '../src/components/OwnerExpensesPanel';
import { supabase } from '../src/lib/supabase';

const ownerId = 'e1000000-0000-4000-8000-000000000451';
const expensesSource = readFileSync('src/components/OwnerExpensesPanel.tsx', 'utf8');
assert.match(expensesSource, /const pageSize = 1000/);
assert.match(expensesSource, /\.range\(from, from \+ pageSize - 1\)/);
assert.match(expensesSource, /if \(page\.length < pageSize\) break/);
assert.match(expensesSource, /sumExpenseAmountsPaise\(monthRows\.map\(row => row\.amount_paise\)\)/);
let accessAllowed = true;
let rows: any[] = [];
let nextId = 1;
const requestedOwners: string[] = [];

(supabase.auth as any).getUser = async () => ({ data: { user: { id: ownerId } }, error: null });
(supabase as any).rpc = async (name: string) => {
  assert.equal(name, 'studioflow_owner_has_expense_access');
  return { data: accessAllowed, error: null };
};
(supabase as any).from = (table: string) => {
  assert.equal(table, 'studioflow_owner_expenses');
  let operation = 'select';
  let payload: any;
  const filters: Record<string, unknown> = {};
  const query: any = {
    select() { return query; },
    order() { return query; },
    limit() { return query; },
    gte() { return query; },
    lt() { return query; },
    range() { return query; },
    eq(column: string, value: unknown) {
      filters[column] = value;
      if (column === 'owner_id') requestedOwners.push(String(value));
      return query;
    },
    insert(value: any) { operation = 'insert'; payload = value; return query; },
    update(value: any) { operation = 'update'; payload = value; return query; },
    delete() { operation = 'delete'; return query; },
    then(resolve: any, reject: any) {
      const result = (() => {
        if (operation === 'select') {
          return { data: rows.filter((row) => row.owner_id === filters.owner_id), error: null };
        }
        if (operation === 'insert') {
          rows.push({ id: `expense-${nextId++}`, ...payload, created_at: new Date().toISOString() });
          return { data: null, error: null };
        }
        const owned = rows.filter((row) => row.owner_id === filters.owner_id && (filters.id === undefined || row.id === filters.id));
        if (operation === 'update') {
          for (const row of owned) Object.assign(row, payload);
        } else if (operation === 'delete') {
          rows = rows.filter((row) => !owned.includes(row));
        }
        return { data: null, error: null };
      })();
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return query;
};

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).window = { confirm: () => true };
const nodeText = (node: any): string => typeof node === 'string' ? node : (node?.children || []).map(nodeText).join(' ');
const setInput = async (renderer: any, type: string, value: string) => {
  const input = renderer.root.findAll((node: any) => node.type === 'input' && (type === 'text' ? (!node.props.type || node.props.type === 'text') : node.props.type === type))[0];
  assert.ok(input, `expected ${type} input`);
  await act(async () => input.props.onChange({ target: { value } }));
};

let renderer: any;
try {
  rows = [];
  accessAllowed = true;
  await act(async () => { renderer = create(<OwnerExpensesPanel />); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.ok(nodeText(renderer.toJSON()).includes('Add expense'));
  await setInput(renderer, 'number', '123.45');
  await setInput(renderer, 'text', 'Test merchant');
  const form = renderer.root.findByType('form');
  await act(async () => form.props.onSubmit({ preventDefault() {} }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount_paise, 12345);
  assert.equal(rows[0].owner_id, ownerId);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.ok(nodeText(renderer.toJSON()).includes('Test merchant'));
  const editButton = renderer.root.findAllByType('button').find((button: any) => button.children?.join('') === 'Edit');
  assert.ok(editButton, 'owner can edit a saved expense');
  await act(async () => editButton.props.onClick());
  await setInput(renderer, 'number', '200.00');
  await act(async () => renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }));
  assert.equal(rows[0].amount_paise, 20000);
  const deleteButton = renderer.root.findAllByType('button').find((button: any) => button.children?.join('') === 'Delete');
  assert.ok(deleteButton, 'owner can delete a saved expense');
  await act(async () => deleteButton.props.onClick());
  assert.equal(rows.length, 0);
  assert.ok(requestedOwners.length > 0 && requestedOwners.every((id) => id === ownerId), 'every request is filtered to the authenticated owner');
  await act(async () => renderer.unmount());

  accessAllowed = false;
  rows = [{ id: 'read-only-expense', owner_id: ownerId, expense_date: new Date().toISOString().slice(0, 10), category: 'Other', merchant: 'Historical', description: '', amount_paise: 100, created_at: new Date().toISOString() }];
  await act(async () => { renderer = create(<OwnerExpensesPanel />); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.ok(nodeText(renderer.toJSON()).includes('requires an eligible plan'));
  assert.ok(nodeText(renderer.toJSON()).includes('Historical'));
  assert.equal(renderer.root.findAllByType('form').length, 0, 'non-entitled owner is read-only for existing records');
  await act(async () => renderer.unmount());
} finally {
  if (renderer) renderer.unmount();
}
console.log('PASS: owner expense UI loads, creates/edits/deletes integer-paise records, stays owner-filtered, and preserves read-only history without entitlement.');
