import { supabase } from './supabase';

export const EXPENSE_CATEGORIES = {
  rent: 'Rent', utilities: 'Utilities', supplies: 'Supplies', payroll: 'Payroll',
  marketing: 'Marketing', maintenance: 'Maintenance', other: 'Other',
} as const;

export const EXPENSE_PAYMENT_METHODS = {
  cash: 'Cash', upi: 'UPI', card: 'Card', bank_transfer: 'Bank transfer', other: 'Other',
} as const;

export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
export type ExpenseMethod = keyof typeof EXPENSE_PAYMENT_METHODS;

type ExpenseValues = {
  branch_id: string | null;
  category: ExpenseCategory;
  amount_paise: number;
  payment_method: ExpenseMethod;
  expense_date: string;
  notes: string;
  receipt_reference: string;
};

export type Expense = ExpenseValues & { id: string; revision: number };
export type ExpenseDraft = Omit<ExpenseValues, 'amount_paise'> & { amount: string };
export type ExpenseFilters = { branch: string; category: string; from: string; to: string };

export const EXPENSE_PAGE_SIZE = 25;
const EXPENSE_COLUMNS = 'id,branch_id,category,amount_paise,payment_method,expense_date,notes,receipt_reference,revision';

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateExpense(draft: ExpenseDraft): ExpenseValues {
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(draft.amount.trim());
  const amountPaise = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : 0;
  if (amountPaise <= 0) throw new Error('Enter a positive amount in rupees with up to two decimal places.');
  if (!validDate(draft.expense_date)) throw new Error('Enter a valid expense date.');
  if (!Object.hasOwn(EXPENSE_CATEGORIES, draft.category)) throw new Error('Choose an expense category.');
  if (!Object.hasOwn(EXPENSE_PAYMENT_METHODS, draft.payment_method)) throw new Error('Choose a payment method.');
  const notes = draft.notes.trim();
  const receipt = draft.receipt_reference.trim();
  if ([...notes].length > 1000 || [...receipt].length > 250) throw new Error('Shorten the notes or receipt reference.');
  return {
    branch_id: draft.branch_id, category: draft.category, amount_paise: amountPaise,
    payment_method: draft.payment_method, expense_date: draft.expense_date, notes, receipt_reference: receipt,
  };
}

export async function canManageExpenses(signal: AbortSignal) {
  const { data, error } = await supabase.rpc('studioflow_can_manage_expenses').abortSignal(signal);
  if (error) throw error;
  return data === true;
}

export async function listExpenseBranches(ownerId: string, signal: AbortSignal) {
  const { data, error } = await supabase.from('branches').select('id,name,is_active')
    .eq('site_id', ownerId).order('name').abortSignal(signal);
  if (error) throw error;
  return data;
}

export async function listExpenses(ownerId: string, filters: ExpenseFilters, page: number, signal: AbortSignal) {
  const { branch, category, from, to } = filters;
  if ((from && !validDate(from)) || (to && !validDate(to)) || (from && to && from > to)) {
    throw new Error('Choose a valid date range.');
  }
  let query = supabase.from('studioflow_expenses').select(EXPENSE_COLUMNS).eq('owner_id', ownerId);
  if (branch === 'general') query = query.is('branch_id', null);
  else if (branch) query = query.eq('branch_id', branch);
  if (category) query = query.eq('category', category);
  if (from) query = query.gte('expense_date', from);
  if (to) query = query.lte('expense_date', to);

  const { data, error } = await query.order('expense_date', { ascending: false }).order('id', { ascending: false })
    .range(page * EXPENSE_PAGE_SIZE, (page + 1) * EXPENSE_PAGE_SIZE).abortSignal(signal);
  if (error) throw error;
  return { rows: data.slice(0, EXPENSE_PAGE_SIZE) as Expense[], hasMore: data.length > EXPENSE_PAGE_SIZE };
}

export async function saveExpense(ownerId: string, draft: ExpenseDraft, existing?: Expense) {
  const values = validateExpense(draft);
  const table = supabase.from('studioflow_expenses');
  const query = existing
    ? table.update(values).eq('owner_id', ownerId).eq('id', existing.id).eq('revision', existing.revision)
    : table.insert({ ...values, owner_id: ownerId });
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('This expense changed or access was removed. Reload the list and try again.');
}

export async function deleteExpense(ownerId: string, expense: Expense) {
  const { data, error } = await supabase.from('studioflow_expenses').delete()
    .eq('owner_id', ownerId).eq('id', expense.id).eq('revision', expense.revision).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('This expense changed or access was removed. Reload the list and try again.');
}
