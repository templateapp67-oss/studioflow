import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPENSE_CATEGORIES,
  formatExpenseAmount,
  isExpenseCategory,
  isExpenseDate,
  parseExpenseAmountToPaise,
  sumExpenseAmountsPaise,
} from '../src/lib/ownerExpenses';

test('expense amount parsing uses integer paise and rejects invalid boundaries', () => {
  assert.equal(parseExpenseAmountToPaise('1'), 100);
  assert.equal(parseExpenseAmountToPaise('1.2'), 120);
  assert.equal(parseExpenseAmountToPaise('123.45'), 12345);
  assert.equal(parseExpenseAmountToPaise('0'), null);
  assert.equal(parseExpenseAmountToPaise('-1'), null);
  assert.equal(parseExpenseAmountToPaise('1.001'), null);
  assert.equal(parseExpenseAmountToPaise('1,000'), null);
  assert.equal(parseExpenseAmountToPaise('1000000000'), null);
  assert.equal(parseExpenseAmountToPaise('0001.05'), 105);
});

test('expense formatting preserves paise and exact monthly totals beyond Number safe-integer range', () => {
  assert.equal(formatExpenseAmount(12345), '₹123.45');
  assert.equal(formatExpenseAmount(-50), '₹0.00');
  assert.equal(formatExpenseAmount(Number.NaN), '₹0.00');
  assert.equal(formatExpenseAmount(9_007_199_254_741_001n), '₹9,00,71,99,25,47,410.01');
});

test('monthly expense summation includes every row with exact integer-paise arithmetic', () => {
  const entries = Array.from({ length: 1001 }, () => 100);
  assert.equal(sumExpenseAmountsPaise(entries), 100100n);
  assert.equal(formatExpenseAmount(sumExpenseAmountsPaise(entries)), '₹1,001.00');
  assert.throws(() => sumExpenseAmountsPaise([100, Number.MAX_SAFE_INTEGER + 1]), /EXPENSE_AMOUNT_INVALID/);
});

test('expense category validation is allow-listed', () => {
  assert.equal(EXPENSE_CATEGORIES.length, 8);
  assert.equal(isExpenseCategory('Products and supplies'), true);
  assert.equal(isExpenseCategory('untrusted category'), false);
  assert.equal(isExpenseCategory(null), false);
});

test('expense date validation rejects malformed and impossible dates', () => {
  assert.equal(isExpenseDate('2026-12-14'), true);
  assert.equal(isExpenseDate('2024-02-29'), true);
  assert.equal(isExpenseDate('2025-02-29'), false);
  assert.equal(isExpenseDate('2026-13-01'), false);
  assert.equal(isExpenseDate('14-12-2026'), false);
});
