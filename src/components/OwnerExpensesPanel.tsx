import { SearchField } from './search/Search';
import { matchSearch } from '../lib/search';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { isMissingRelation, isMissingRpc } from '../lib/missingRpc';
import {
  EXPENSE_CATEGORIES,
  formatExpenseAmount,
  isExpenseCategory,
  isExpenseDate,
  parseExpenseAmountToPaise,
  type ExpenseCategory,
} from '../lib/ownerExpenses';

type ExpenseRow = {
  id: string;
  owner_id: string;
  expense_date: string;
  category: ExpenseCategory;
  merchant: string;
  description: string;
  amount_paise: number;
  created_at: string;
};

const todayInIndia = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const errorText = (error: unknown) => error instanceof Error
  ? error.message
  : (error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Expense request failed.');

export function OwnerExpensesPanel() {
  const [rows, setRows] = useState<ExpenseRow[]>([]);
  const [ownerId, setOwnerId] = useState('');
  const [hasAccess, setHasAccess] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [dependencyUnavailable, setDependencyUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState(todayInIndia);
  const [category, setCategory] = useState<ExpenseCategory>('Other');
  const [merchant, setMerchant] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [month, setMonth] = useState(() => todayInIndia().slice(0, 7));

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setDataReady(false);
    setDependencyUnavailable(false);
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to view salon expenses.');
      setOwnerId(auth.user.id);

      const [accessResult, rowsResult] = await Promise.all([
        supabase.rpc('studioflow_owner_has_expense_access'),
        (async () => {
          const allRows: ExpenseRow[] = [];
          const pageSize = 1000;
          const [year, monthNumber] = month.split('-').map(Number);
          const monthStart = `${month}-01`;
          const nextMonthStart = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
          for (let from = 0; ; from += pageSize) {
            const { data, error } = await supabase.from('studioflow_owner_expenses')
              .select('id,owner_id,expense_date,category,merchant,description,amount_paise,created_at')
              .eq('owner_id', auth.user.id)
              .gte('expense_date', monthStart)
              .lt('expense_date', nextMonthStart)
              .order('expense_date', { ascending: false })
              .order('created_at', { ascending: false })
              .range(from, from + pageSize - 1);
            if (error) return { data: null, error };
            const page = (data || []).map((row) => ({ ...row, amount_paise: Number(row.amount_paise) })) as ExpenseRow[];
            allRows.push(...page);
            if (page.length < pageSize) break;
          }
          return { data: allRows, error: null };
        })(),
      ]);
      if (accessResult.error) throw accessResult.error;
      if (rowsResult.error) throw rowsResult.error;
      setHasAccess(accessResult.data === true);
      setRows(rowsResult.data || []);
      setDataReady(true);
    } catch (caught) {
      setHasAccess(false);
      setRows([]);
      setDataReady(false);
      const dependencyMissing = isMissingRpc(caught, 'studioflow_owner_has_expense_access')
        || isMissingRelation(caught, 'studioflow_owner_expenses');
      setDependencyUnavailable(dependencyMissing);
      setError(dependencyMissing
        ? 'Expense management is not enabled on this database. No records were loaded or changed; this is not a plan-entitlement decision.'
        : errorText(caught));
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { void load(); }, [load]);

  const monthRows = useMemo(() => rows.filter((row) => row.expense_date.startsWith(`${month}-`)), [rows, month]);
  const [expenseQuery,setExpenseQuery]=useState('');
  const shownExpenses=monthRows.filter(row=>matchSearch(expenseQuery,row.category,row.merchant,row.description,row.expense_date));
  const monthTotal = monthRows.reduce((total, row) => total + row.amount_paise, 0);

  function resetForm() {
    setEditingId(null);
    setDate(todayInIndia());
    setCategory('Other');
    setMerchant('');
    setDescription('');
    setAmount('');
  }

  function beginEdit(row: ExpenseRow) {
    if (!hasAccess || !dataReady || dependencyUnavailable) return;
    setEditingId(row.id);
    setDate(row.expense_date);
    setCategory(row.category);
    setMerchant(row.merchant);
    setDescription(row.description);
    setAmount((row.amount_paise / 100).toFixed(2));
    setNotice('');
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasAccess || !ownerId || !dataReady || dependencyUnavailable) return;
    setError('');
    setNotice('');
    const amountPaise = parseExpenseAmountToPaise(amount);
    if (!isExpenseDate(date)) return setError('Enter a valid expense date.');
    if (!isExpenseCategory(category)) return setError('Choose a valid category.');
    if (!amountPaise) return setError('Enter an amount greater than ₹0 with up to two decimal places.');
    if (merchant.trim().length > 120 || description.trim().length > 500) {
      return setError('Merchant must be 120 characters or less and notes 500 characters or less.');
    }

    setBusy(true);
    try {
      const payload = {
        owner_id: ownerId,
        expense_date: date,
        category,
        merchant: merchant.trim(),
        description: description.trim(),
        amount_paise: amountPaise,
      };
      const result = editingId
        ? await supabase.from('studioflow_owner_expenses').update(payload).eq('id', editingId).eq('owner_id', ownerId)
        : await supabase.from('studioflow_owner_expenses').insert(payload);
      if (result.error) throw result.error;
      resetForm();
      setNotice(editingId ? 'Expense updated.' : 'Expense saved.');
      await load();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: ExpenseRow) {
    if (!hasAccess || !ownerId || !dataReady || dependencyUnavailable || !window.confirm(`Delete this ${formatExpenseAmount(row.amount_paise)} expense record?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { error: deleteError } = await supabase.from('studioflow_owner_expenses')
        .delete().eq('id', row.id).eq('owner_id', ownerId);
      if (deleteError) throw deleteError;
      if (editingId === row.id) resetForm();
      setNotice('Expense record deleted.');
      await load();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack space-y-4">
    <section className="workspace-card space-y-3">
      <p className="eyebrow">Business tools</p>
      <h2>Expenses</h2>
      <p className="muted text-sm">Record salon expenses and review the monthly total. This is an internal record log, not a tax calculation, GST claim, or accounting statement. No receipts are uploaded.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="field-label">Summary month</span><input className="workspace-input" type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2"><span className="field-label">Recorded total</span><strong className="block text-lg">{dataReady ? formatExpenseAmount(monthTotal) : '—'}</strong></div>
        <span className="muted text-sm">{dataReady ? `${monthRows.length} record${monthRows.length === 1 ? '' : 's'}` : 'Records unavailable'}</span>
        <button type="button" className="secondary-action" disabled={loading || busy} onClick={() => void load()}>Refresh</button>
      </div>
    </section>

    {dataReady && !hasAccess && !loading && <section className="workspace-card border-amber-200 bg-amber-50" role="status">
      <h3 className="font-bold">Expense entry requires an eligible plan</h3>
      <p className="muted text-sm">Existing records remain available for review. New entries and edits are enabled for plans that include Expense Management.</p>
    </section>}

    {dataReady && hasAccess && !dependencyUnavailable && <form className="workspace-card space-y-3" onSubmit={(event) => void save(event)}>
      <h3 className="font-bold">{editingId ? 'Edit expense' : 'Add expense'}</h3>
      <div className="form-grid">
        <label>Date<input className="workspace-input" type="date" max={todayInIndia()} value={date} onChange={(event) => setDate(event.target.value)} required /></label>
        <label>Category<select className="workspace-input" value={category} onChange={(event) => setCategory(event.target.value as ExpenseCategory)}>{EXPENSE_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Amount (INR)<input className="workspace-input" type="number" min="0.01" max="999999999.99" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
        <label>Merchant / payee (optional)<input className="workspace-input" maxLength={120} value={merchant} onChange={(event) => setMerchant(event.target.value)} /></label>
        <label className="col-span-full">Notes (optional)<textarea className="workspace-input min-h-20" maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      </div>
      <div className="flex flex-wrap gap-2"><button className="primary-action" disabled={busy || loading}>{busy ? 'Saving…' : editingId ? 'Update expense' : 'Save expense'}</button>{editingId && <button type="button" className="secondary-action" disabled={busy} onClick={resetForm}>Cancel edit</button>}</div>
    </form>}

    {error && <p role="alert" className="text-sm text-red-700">{error}<button type="button" className="ml-2 underline" onClick={() => void load()}>Retry</button></p>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {loading ? <p role="status" className="muted">Loading expense records…</p> : !dataReady ? <section className="workspace-card" role="status"><h3 className="font-bold">Expense records unavailable</h3><p className="muted text-sm">{dependencyUnavailable ? 'The expense table or access contract is not installed on this database. No records are being treated as an empty inbox.' : error || 'Refresh to retry the expense query.'}</p></section> : <section className="workspace-card space-y-3">
      <h3 className="font-bold">Expense records</h3>
      <SearchField label="Search monthly expenses" value={expenseQuery} onChange={setExpenseQuery} count={shownExpenses.length}/>
      {!monthRows.length ? <p className="muted text-sm">No expense records for this month.</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="text-left p-2">Date</th><th className="text-left p-2">Category</th><th className="text-left p-2">Merchant / notes</th><th className="text-right p-2">Amount</th>{hasAccess && <th className="text-right p-2">Actions</th>}</tr></thead><tbody>{shownExpenses.map((row) => <tr key={row.id} className="border-t border-slate-100"><td className="p-2 whitespace-nowrap">{new Date(`${row.expense_date}T00:00:00`).toLocaleDateString('en-IN')}</td><td className="p-2">{row.category}</td><td className="p-2"><strong>{row.merchant || '—'}</strong>{row.description && <span className="block text-xs text-slate-500">{row.description}</span>}</td><td className="p-2 text-right whitespace-nowrap">{formatExpenseAmount(row.amount_paise)}</td>{hasAccess && <td className="p-2 text-right whitespace-nowrap"><button type="button" className="secondary-action mr-2" disabled={busy} onClick={() => beginEdit(row)}>Edit</button><button type="button" className="text-sm text-red-700 underline" disabled={busy} onClick={() => void remove(row)}>Delete</button></td>}</tr>)}</tbody></table></div>}
    </section>}
  </div>;
}
