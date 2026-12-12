import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  deleteExpense, EXPENSE_CATEGORIES, EXPENSE_PAYMENT_METHODS, listExpenseBranches, listExpenses,
  saveExpense, type Expense, type ExpenseCategory, type ExpenseDraft, type ExpenseFilters, type ExpenseMethod,
} from '../lib/ownerExpenses';

const emptyFilters: ExpenseFilters = { branch: '', category: '', from: '', to: '' };
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

function emptyDraft(): ExpenseDraft {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  return {
    branch_id: null, category: 'other', amount: '', payment_method: 'cash',
    expense_date: today, notes: '', receipt_reference: '',
  };
}

export function OwnerExpensesPanel({ ownerId }: { ownerId: string }) {
  const [branches, setBranches] = useState<Awaited<ReturnType<typeof listExpenseBranches>>>([]);
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof listExpenses>>>();
  const [draft, setDraft] = useState<ExpenseDraft>(emptyDraft);
  const [editing, setEditing] = useState<Expense>();
  const [confirmDelete, setConfirmDelete] = useState<string>();
  const [listError, setListError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    setListError('');
    void Promise.all([
      listExpenseBranches(ownerId, controller.signal),
      listExpenses(ownerId, filters, page, controller.signal),
    ]).then(([locations, expenses]) => {
      if (controller.signal.aborted) return;
      if (page > 0 && !expenses.rows.length) {
        setPage(page - 1);
        return;
      }
      setBranches(locations);
      setResult(expenses);
    }).catch(error => {
      if (!controller.signal.aborted) {
        setListError(error instanceof Error ? error.message : 'Expenses could not be loaded.');
      }
    });
    return () => controller.abort();
  }, [ownerId, filters, page, refresh]);

  function updateFilter(key: keyof ExpenseFilters, value: string) {
    setFilters(current => ({ ...current, [key]: value }));
    setPage(0);
    setConfirmDelete(undefined);
  }

  function edit(expense: Expense) {
    setEditing(expense);
    setConfirmDelete(undefined);
    setActionError('');
    setNotice('');
    setDraft({ ...expense, amount: (expense.amount_paise / 100).toFixed(2) });
    formRef.current?.scrollIntoView({ block: 'nearest' });
    formRef.current?.querySelector<HTMLInputElement>('input[name=amount]')?.focus();
  }

  function resetForm() {
    setEditing(undefined);
    setDraft(emptyDraft());
  }

  async function mutate(operation: () => Promise<void>, success: string, reset: boolean) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await operation();
      if (reset) resetForm();
      setConfirmDelete(undefined);
      setNotice(success);
      setRefresh(current => current + 1);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Expense could not be saved. Check your plan and branch, then try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void mutate(() => saveExpense(ownerId, draft, editing), editing ? 'Expense updated.' : 'Expense added.', true);
  }

  return <div className="stack space-y-4">
    <section className="workspace-card">
      <h2>{editing ? 'Edit expense' : 'Add expense'}</h2>
      <form ref={formRef} onSubmit={submit}>
        <fieldset disabled={busy} className="form-grid">
          <label>Amount (₹)<input className="workspace-input" name="amount" inputMode="decimal" maxLength={13}
            required value={draft.amount} onChange={event => setDraft({ ...draft, amount: event.target.value })} /></label>
          <label>Expense date<input className="workspace-input" type="date" required value={draft.expense_date}
            onChange={event => setDraft({ ...draft, expense_date: event.target.value })} /></label>
          <label>Category<select className="workspace-input" value={draft.category}
            onChange={event => setDraft({ ...draft, category: event.target.value as ExpenseCategory })}>
            {Object.entries(EXPENSE_CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Payment method<select className="workspace-input" value={draft.payment_method}
            onChange={event => setDraft({ ...draft, payment_method: event.target.value as ExpenseMethod })}>
            {Object.entries(EXPENSE_PAYMENT_METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Branch<select className="workspace-input" value={draft.branch_id ?? ''}
            onChange={event => setDraft({ ...draft, branch_id: event.target.value || null })}>
            <option value="">Salon-wide</option>
            {branches.filter(branch => branch.is_active || branch.id === editing?.branch_id).map(branch =>
              <option key={branch.id} value={branch.id}>{branch.name}{branch.is_active ? '' : ' (inactive)'}</option>)}
          </select></label>
          <label>Receipt reference<input className="workspace-input" maxLength={250} value={draft.receipt_reference}
            onChange={event => setDraft({ ...draft, receipt_reference: event.target.value })} /></label>
          <label className="col-span-full">Notes<textarea className="workspace-input" maxLength={1000} value={draft.notes}
            onChange={event => setDraft({ ...draft, notes: event.target.value })} /></label>
          <div className="col-span-full flex flex-wrap gap-2">
            <button className="primary-action" type="submit">{editing ? 'Save changes' : 'Add expense'}</button>
            {editing && <button className="secondary-action" type="button" onClick={resetForm}>Cancel edit</button>}
          </div>
        </fieldset>
      </form>
      {actionError && <p role="alert" className="mt-3 text-red-700">{actionError}</p>}
      {notice && <p role="status" className="mt-3">{notice}</p>}
    </section>
    <section className="workspace-card space-y-4">
      <h2>Expense history</h2>
      <div className="form-grid">
        <label>Filter by branch<select className="workspace-input" value={filters.branch}
          onChange={event => updateFilter('branch', event.target.value)}>
          <option value="">All branches</option><option value="general">Salon-wide</option>
          {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}{branch.is_active ? '' : ' (inactive)'}</option>)}
        </select></label>
        <label>Filter by category<select className="workspace-input" value={filters.category}
          onChange={event => updateFilter('category', event.target.value)}>
          <option value="">All categories</option>
          {Object.entries(EXPENSE_CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>From date<input className="workspace-input" type="date" value={filters.from}
          onChange={event => updateFilter('from', event.target.value)} /></label>
        <label>To date<input className="workspace-input" type="date" value={filters.to}
          onChange={event => updateFilter('to', event.target.value)} /></label>
      </div>
      {listError ? <div><p role="alert">{listError}</p><button type="button" className="secondary-action"
        onClick={() => setRefresh(current => current + 1)}>Reload expenses</button></div>
        : !result ? <p role="status">Loading expenses…</p>
        : !result.rows.length ? <p>No expenses match these filters.</p>
        : <ul className="space-y-2">{result.rows.map(expense => <li key={expense.id} className="rounded-xl border p-3 space-y-2">
          <div className="flex flex-wrap justify-between gap-2">
            <strong>{EXPENSE_CATEGORIES[expense.category]}</strong><strong>{inr.format(expense.amount_paise / 100)}</strong>
          </div>
          <p>{expense.expense_date} · {EXPENSE_PAYMENT_METHODS[expense.payment_method]} · {
            expense.branch_id ? branches.find(branch => branch.id === expense.branch_id)?.name ?? 'Branch' : 'Salon-wide'
          }</p>
          {expense.notes && <p className="whitespace-pre-wrap break-words">{expense.notes}</p>}
          {expense.receipt_reference && <p className="break-words">Receipt {expense.receipt_reference}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {confirmDelete === expense.id ? <>
              <span>Delete this expense permanently?</span>
              <button type="button" className="secondary-action" disabled={busy} onClick={() => void mutate(
                () => deleteExpense(ownerId, expense), 'Expense deleted.', editing?.id === expense.id,
              )}>Confirm delete</button>
              <button type="button" className="secondary-action" disabled={busy}
                onClick={() => setConfirmDelete(undefined)}>Cancel</button>
            </> : <>
              <button type="button" className="secondary-action" disabled={busy} onClick={() => edit(expense)}>Edit</button>
              <button type="button" className="secondary-action" disabled={busy}
                onClick={() => setConfirmDelete(expense.id)}>Delete</button>
            </>}
          </div>
        </li>)}</ul>}
      {result && (page > 0 || result.hasMore) && <nav aria-label="Expense pages" className="flex flex-wrap gap-2">
        <button type="button" className="secondary-action" disabled={page === 0 || busy} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page + 1}</span>
        <button type="button" className="secondary-action" disabled={!result.hasMore || busy} onClick={() => setPage(page + 1)}>Next</button>
      </nav>}
    </section>
  </div>;
}
