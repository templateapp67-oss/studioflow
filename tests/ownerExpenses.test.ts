import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateExpense, type ExpenseDraft } from '../src/lib/ownerExpenses';

const draft: ExpenseDraft = {
  branch_id: null, category: 'supplies', amount: '10.05', payment_method: 'upi',
  expense_date: '2028-02-29', notes: '  Supplies  ', receipt_reference: '  receipt-1  ',
};

test('expense validation converts rupees to integer paise and trims text', () => {
  assert.deepEqual(validateExpense(draft), {
    branch_id: null, category: 'supplies', amount_paise: 1005, payment_method: 'upi',
    expense_date: '2028-02-29', notes: 'Supplies', receipt_reference: 'receipt-1',
  });
  assert.equal(validateExpense({ ...draft, amount: '0.01' }).amount_paise, 1);
  assert.equal(validateExpense({ ...draft, amount: '9999999999.99' }).amount_paise, 999999999999);
});

test('expense validation rejects imprecise, nonpositive and out-of-range amounts', () => {
  for (const amount of ['', '0.00', '-5', '1e5', '1.001', '10000000000']) {
    assert.throws(() => validateExpense({ ...draft, amount }), /positive amount/);
  }
});

test('expense validation rejects invalid dates, categories, payment methods and oversize text', () => {
  for (const expense_date of ['2026-02-29', '2026-01-32', '0000-01-01']) {
    assert.throws(() => validateExpense({ ...draft, expense_date }), /expense date/);
  }
  assert.throws(() => validateExpense({ ...draft, category: 'unknown' as never }), /category/);
  assert.throws(() => validateExpense({ ...draft, payment_method: 'unknown' as never }), /payment method/);
  assert.throws(() => validateExpense({ ...draft, notes: 'x'.repeat(1001) }), /Shorten/);
  assert.throws(() => validateExpense({ ...draft, receipt_reference: 'x'.repeat(251) }), /Shorten/);
});
