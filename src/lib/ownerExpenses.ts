export const EXPENSE_CATEGORIES = [
  'Rent',
  'Staff and contractors',
  'Products and supplies',
  'Utilities',
  'Marketing',
  'Maintenance',
  'Transport',
  'Other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export function parseExpenseAmountToPaise(value: string): number | null {
  const normalized = value.trim();
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const paise = Math.round(amount * 100);
  if (!Number.isSafeInteger(paise) || paise > 99_999_999_999) return null;
  return paise;
}

export function formatExpenseAmount(amountPaise: number): string {
  const safePaise = Number.isSafeInteger(amountPaise) && amountPaise >= 0 ? amountPaise : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safePaise / 100);
}

export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return typeof value === 'string' && (EXPENSE_CATEGORIES as readonly string[]).includes(value);
}

export function isExpenseDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
