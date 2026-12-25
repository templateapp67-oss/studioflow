import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { isMissingRpc } from '../lib/missingRpc';

type SalonRow = { id: string; name: string; timezone?: string };
type StaffRow = {
  id: string;
  name: string;
  role_title?: string | null;
  base_salary: number;
  monthly_allowance: number;
  commission_rate: number;
  commission_percent?: number | null;
  is_active: boolean;
  deleted_at?: string | null;
};
type ServiceOption = { id: string; name: string; price: number; source: 'services' | 'salon_services' };
type ProductRow = { id: string; name: string; sku: string; unit_price: number; is_active: boolean };
type CommissionRule = {
  id: string; staff_id: string | null; sale_type: 'service' | 'product'; item_id: string | null;
  min_period_sales: number; max_period_sales: number | null; rate_percent: number; is_active: boolean;
};
type IncentiveRule = {
  id: string; staff_id: string | null; metric_type: 'service_sales' | 'product_sales' | 'combined_sales';
  target_amount: number; reward_type: 'fixed' | 'percent'; reward_value: number; is_active: boolean;
};
type BookingStylist = {
  stylistId: string; stylistName: string; bookingCount: number; completedCount: number;
  staffId: string | null; staffName: string | null;
};
type ProductSale = {
  id: string; product_id: string; staff_id: string; sale_date: string; quantity: number;
  unit_price: number; discount_amount: number; net_amount: number; status: 'completed' | 'voided';
};
type PayrollRecord = {
  id: string; staff_id: string; period_start: string; period_end: string; base_salary: number;
  allowances: number; gross_amount: number; commission_amount: number; incentive_amount: number;
  deductions: number; advance_deduction: number; net_amount: number; status: string;
  paid_at?: string | null;
};
type CommissionLine = {
  id: string; payroll_id: string; basis_amount: number; commission_amount: number;
  source_type: string | null; source_id: string | null; item_name_snapshot: string | null;
  commission_rate_percent: number | null;
};
type PayoutRun = {
  id: string; period_start: string; period_end: string; status: string; total_amount: number;
  paid_at?: string | null;
};

type Tab = 'overview' | 'staff' | 'commissions' | 'incentives' | 'products' | 'payroll';

const fieldClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-fuchsia-500 focus:ring-2 focus:ring-fuchsia-100';
const buttonClass = 'inline-flex items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButtonClass = 'inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const panelClass = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const money = (value: number | string | null | undefined) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value || 0));
const numeric = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const todayMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};
const todayDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const monthBounds = (month: string) => {
  const [year, m] = month.split('-').map(Number);
  const start = `${year}-${String(m).padStart(2, '0')}-01`;
  const end = new Date(year, m, 0).getDate();
  return { start, end: `${year}-${String(m).padStart(2, '0')}-${String(end).padStart(2, '0')}` };
};
const csvCell = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
const downloadCsv = (filename: string, rows: unknown[][]) => {
  const content = rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
};
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : typeof (error as { message?: unknown })?.message === 'string'
    ? String((error as { message: string }).message)
    : 'Could not complete this payroll action. Please try again.';

export const StaffPayroll: React.FC = () => {
  const [salons, setSalons] = useState<SalonRow[]>([]);
  const [salonId, setSalonId] = useState('');
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [commissionRules, setCommissionRules] = useState<CommissionRule[]>([]);
  const [incentiveRules, setIncentiveRules] = useState<IncentiveRule[]>([]);
  const [stylists, setStylists] = useState<BookingStylist[]>([]);
  const [productSales, setProductSales] = useState<ProductSale[]>([]);
  const [payrollRecords, setPayrollRecords] = useState<PayrollRecord[]>([]);
  const [commissionLines, setCommissionLines] = useState<CommissionLine[]>([]);
  const [payoutRuns, setPayoutRuns] = useState<PayoutRun[]>([]);
  const [tab, setTab] = useState<Tab>('overview');
  const [month, setMonth] = useState(todayMonth);
  const [payrollDataReady, setPayrollDataReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [ruleStaffId, setRuleStaffId] = useState('');
  const [ruleSaleType, setRuleSaleType] = useState<'service' | 'product'>('service');
  const [ruleItemId, setRuleItemId] = useState('');
  const [ruleMinSales, setRuleMinSales] = useState('0');
  const [ruleMaxSales, setRuleMaxSales] = useState('');
  const [ruleRate, setRuleRate] = useState('10');

  const [incentiveStaffId, setIncentiveStaffId] = useState('');
  const [incentiveMetric, setIncentiveMetric] = useState<'service_sales' | 'product_sales' | 'combined_sales'>('combined_sales');
  const [incentiveTarget, setIncentiveTarget] = useState('25000');
  const [incentiveRewardType, setIncentiveRewardType] = useState<'fixed' | 'percent'>('fixed');
  const [incentiveReward, setIncentiveReward] = useState('1000');

  const [productName, setProductName] = useState('');
  const [productSku, setProductSku] = useState('');
  const [productPrice, setProductPrice] = useState('');
  const [saleProductId, setSaleProductId] = useState('');
  const [saleStaffId, setSaleStaffId] = useState('');
  const [saleDate, setSaleDate] = useState(todayDate);
  const [saleQuantity, setSaleQuantity] = useState('1');
  const [saleDiscount, setSaleDiscount] = useState('0');

  const [salaryDrafts, setSalaryDrafts] = useState<Record<string, { base_salary: string; monthly_allowance: string; commission_rate: string }>>({});
  const [mappingStaff, setMappingStaff] = useState<Record<string, string>>({});
  const [paymentReference, setPaymentReference] = useState('');

  const period = useMemo(() => monthBounds(month), [month]);
  const currentRun = payoutRuns.find(run => run.period_start === period.start && run.period_end === period.end) || null;
  const currentPayroll = payrollRecords.filter(record => record.period_start === period.start && record.period_end === period.end);
  const activeStaff = staff.filter(member => member.is_active && !member.deleted_at);
  const staffName = (id: string | null) => staff.find(member => member.id === id)?.name || 'All staff';
  const productNameFor = (id: string) => products.find(product => product.id === id)?.name || 'Product';
  const serviceNameFor = (id: string) => services.find(service => service.id === id)?.name || 'Service';
  const totalPayroll = currentPayroll.reduce((sum, row) => sum + numeric(row.net_amount), 0);
  const totalCommissions = currentPayroll.reduce((sum, row) => sum + numeric(row.commission_amount), 0);
  const unmappedCompleted = stylists.filter(stylist => stylist.completedCount > 0 && !stylist.staffId).length;

  const loadSalonData = useCallback(async () => {
    if (!salonId) return;
    setLoading(true);
    setPayrollDataReady(false);
    setError('');
    try {
      const [
        staffResult, rulesResult, incentivesResult, productsResult, salesResult,
        runsResult, stylistsResult, servicesResult, salonServicesResult,
      ] = await Promise.all([
        supabase.rpc('staff_payroll_owner_staff', { p_salon_id: salonId }),
        supabase.from('staff_commission_rules').select('*').eq('salon_id', salonId).order('sale_type').order('min_period_sales'),
        supabase.from('staff_incentive_rules').select('*').eq('salon_id', salonId).order('metric_type').order('target_amount'),
        supabase.from('staff_products').select('id,name,sku,unit_price,is_active').eq('salon_id', salonId).order('name'),
        supabase.from('staff_product_sales').select('id,product_id,staff_id,sale_date,quantity,unit_price,discount_amount,net_amount,status')
          .eq('salon_id', salonId).order('sale_date', { ascending: false }).limit(100),
        supabase.from('staff_payout_runs').select('id,period_start,period_end,status,total_amount,paid_at')
          .eq('salon_id', salonId).order('period_start', { ascending: false }).limit(24),
        supabase.rpc('staff_payroll_available_stylists', { p_salon_id: salonId }),
        supabase.from('services').select('id,name,price').eq('salon_id', salonId).eq('is_active', true).order('name'),
        supabase.from('salon_services').select('id,name,price').eq('salon_id', salonId).eq('is_active', true).order('name'),
      ]);

      const results = [staffResult, rulesResult, incentivesResult, productsResult, salesResult, runsResult, stylistsResult, servicesResult, salonServicesResult];
      const failed = results.find(result => result.error);
      if (failed?.error) throw failed.error;

      setStaff((staffResult.data || []) as StaffRow[]);
      setCommissionRules((rulesResult.data || []) as CommissionRule[]);
      setIncentiveRules((incentivesResult.data || []) as IncentiveRule[]);
      setProducts((productsResult.data || []) as ProductRow[]);
      setProductSales((salesResult.data || []) as ProductSale[]);
      setPayoutRuns((runsResult.data || []) as PayoutRun[]);
      const staffIds = ((staffResult.data || []) as StaffRow[]).map(member => member.id);
      if (staffIds.length) {
        const { data: records, error: recordsError } = await supabase.from('staff_payroll_records')
          .select('id,staff_id,period_start,period_end,base_salary,allowances,gross_amount,commission_amount,incentive_amount,deductions,advance_deduction,net_amount,status,paid_at')
          .in('staff_id', staffIds).order('period_start', { ascending: false }).limit(200);
        if (recordsError) throw recordsError;
        const payrollRows = (records || []) as PayrollRecord[];
        setPayrollRecords(payrollRows);
        if (payrollRows.length) {
          const { data: lines, error: linesError } = await supabase.from('staff_payroll_commissions')
            .select('id,payroll_id,basis_amount,commission_amount,source_type,source_id,item_name_snapshot,commission_rate_percent')
            .in('payroll_id', payrollRows.map(record => record.id));
          if (linesError) throw linesError;
          setCommissionLines((lines || []) as CommissionLine[]);
        } else {
          setCommissionLines([]);
        }
      } else {
        setPayrollRecords([]);
        setCommissionLines([]);
      }
      setStylists((stylistsResult.data || []) as BookingStylist[]);

      const serviceRows: ServiceOption[] = [
        ...((servicesResult.data || []).map((service: { id: string; name: string; price: number }) => ({ ...service, source: 'services' as const }))),
        ...((salonServicesResult.data || []).map((service: { id: string; name: string; price: number }) => ({ ...service, source: 'salon_services' as const }))),
      ];
      const uniqueServices = new Map<string, ServiceOption>();
      for (const service of serviceRows) uniqueServices.set(service.id, service);
      setServices([...uniqueServices.values()]);

      setSalaryDrafts(Object.fromEntries((staffResult.data || []).map((member: StaffRow) => [
        member.id,
        {
          base_salary: String(member.base_salary ?? 0),
          monthly_allowance: String(member.monthly_allowance ?? 0),
          commission_rate: String(member.commission_percent ?? member.commission_rate ?? 0),
        },
      ])));
      setPayrollDataReady(true);
    } catch (loadError) {
      setPayrollDataReady(false);
      setError(isMissingRpc(loadError, 'staff_payroll_owner_staff')
        ? 'The owner-only payroll projection is not enabled on this database. Payroll and private staff fields are unavailable; direct public.staff access is intentionally disabled.'
        : messageOf(loadError));
    } finally {
      setLoading(false);
    }
  }, [salonId]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      setLoading(true);
      setError('');
      try {
        const { data: ownerSalons, error: salonsError } = await supabase.rpc('staff_payroll_owner_salons');
        if (salonsError) throw salonsError;
        const salonRows = (ownerSalons || []) as SalonRow[];
        if (!salonRows.length) throw new Error('No active salon workspace was found for this owner account.');
        if (!alive) return;
        setSalons(salonRows);
        setSalonId(previous => previous && salonRows.some(row => row.id === previous) ? previous : salonRows[0].id);
      } catch (loadError) {
        if (alive) setError(messageOf(loadError));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => { void loadSalonData(); }, [loadSalonData]);

  const execute = async (action: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(successMessage);
      await loadSalonData();
    } catch (actionError) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };

  const addCommissionRule = () => execute(async () => {
    const min = numeric(ruleMinSales);
    const max = ruleMaxSales.trim() ? numeric(ruleMaxSales) : null;
    const rate = numeric(ruleRate);
    if (min < 0 || (max !== null && max < min) || rate < 0 || rate > 100) {
      throw new Error('Enter a valid sales slab and commission rate between 0% and 100%.');
    }
    const { error: insertError } = await supabase.from('staff_commission_rules').insert({
      salon_id: salonId,
      staff_id: ruleStaffId || null,
      sale_type: ruleSaleType,
      item_id: ruleItemId || null,
      min_period_sales: min,
      max_period_sales: max,
      rate_percent: rate,
      is_active: true,
    });
    if (insertError) throw insertError;
    setRuleItemId('');
    setRuleMinSales('0');
    setRuleMaxSales('');
  }, 'Commission slab saved.');

  const addIncentiveRule = () => execute(async () => {
    const target = numeric(incentiveTarget);
    const reward = numeric(incentiveReward);
    if (target <= 0 || reward < 0 || (incentiveRewardType === 'percent' && reward > 100)) {
      throw new Error('Enter a positive target and a valid incentive value.');
    }
    const { error: insertError } = await supabase.from('staff_incentive_rules').insert({
      salon_id: salonId,
      staff_id: incentiveStaffId || null,
      metric_type: incentiveMetric,
      period_type: 'monthly',
      target_amount: target,
      reward_type: incentiveRewardType,
      reward_value: reward,
      is_active: true,
    });
    if (insertError) throw insertError;
  }, 'Monthly incentive target saved.');

  const addProduct = () => execute(async () => {
    const name = productName.trim();
    const price = numeric(productPrice);
    if (name.length < 2 || price < 0) throw new Error('Enter a product name and a valid selling price.');
    const { error: insertError } = await supabase.from('staff_products').insert({
      salon_id: salonId, name, sku: productSku.trim(), unit_price: price, is_active: true,
    });
    if (insertError) throw insertError;
    setProductName('');
    setProductSku('');
    setProductPrice('');
  }, 'Product added to the commission register.');

  const addProductSale = () => execute(async () => {
    const product = products.find(row => row.id === saleProductId);
    if (!product || !saleStaffId) throw new Error('Choose a product and the staff member who made the sale.');
    const quantity = numeric(saleQuantity);
    const discount = numeric(saleDiscount);
    if (quantity <= 0 || discount < 0 || discount > product.unit_price * quantity) {
      throw new Error('Enter a valid quantity and discount.');
    }
    const { error: insertError } = await supabase.from('staff_product_sales').insert({
      salon_id: salonId,
      product_id: product.id,
      staff_id: saleStaffId,
      sale_date: saleDate,
      quantity,
      unit_price: product.unit_price,
      discount_amount: discount,
      status: 'completed',
    });
    if (insertError) throw insertError;
    setSaleQuantity('1');
    setSaleDiscount('0');
  }, 'Product sale recorded. Commission will be included in the next draft payroll.');

  const saveSalary = (member: StaffRow) => execute(async () => {
    const draft = salaryDrafts[member.id];
    const base = numeric(draft?.base_salary);
    const allowance = numeric(draft?.monthly_allowance);
    const commission = numeric(draft?.commission_rate);
    if (base < 0 || allowance < 0 || commission < 0 || commission > 100) {
      throw new Error('Salary and allowance cannot be negative; default commission must be between 0% and 100%.');
    }
    const { error: updateError } = await supabase.rpc('staff_payroll_update_salary', {
      p_staff_id: member.id,
      p_base_salary: base,
      p_monthly_allowance: allowance,
      p_commission_percent: commission,
    });
    if (updateError) throw updateError;
  }, `Salary settings saved for ${member.name}.`);

  const saveStylistMapping = (stylist: BookingStylist) => execute(async () => {
    const memberId = mappingStaff[stylist.stylistId] || stylist.staffId || '';
    if (!memberId) throw new Error('Choose the payroll staff member to map to this booking stylist.');
    const { error: upsertError } = await supabase.from('staff_booking_stylist_mappings').upsert({
      salon_id: salonId,
      staff_id: memberId,
      booking_stylist_id: stylist.stylistId,
      booking_stylist_name: stylist.stylistName,
    }, { onConflict: 'salon_id,booking_stylist_id' });
    if (upsertError) throw upsertError;
  }, 'Booking stylist linked to payroll staff.');

  const toggleCommissionRule = (rule: CommissionRule) => execute(async () => {
    const { error: updateError } = await supabase.from('staff_commission_rules').update({ is_active: !rule.is_active })
      .eq('id', rule.id).eq('salon_id', salonId);
    if (updateError) throw updateError;
  }, rule.is_active ? 'Commission slab disabled.' : 'Commission slab enabled.');

  const toggleIncentiveRule = (rule: IncentiveRule) => execute(async () => {
    const { error: updateError } = await supabase.from('staff_incentive_rules').update({ is_active: !rule.is_active })
      .eq('id', rule.id).eq('salon_id', salonId);
    if (updateError) throw updateError;
  }, rule.is_active ? 'Incentive target disabled.' : 'Incentive target enabled.');

  const toggleProduct = (product: ProductRow) => execute(async () => {
    const { error: updateError } = await supabase.from('staff_products').update({ is_active: !product.is_active })
      .eq('id', product.id).eq('salon_id', salonId);
    if (updateError) throw updateError;
  }, product.is_active ? 'Product archived.' : 'Product activated.');

  const voidProductSale = (sale: ProductSale) => execute(async () => {
    if (sale.status !== 'completed') return;
    const { error: updateError } = await supabase.from('staff_product_sales').update({ status: 'voided' })
      .eq('id', sale.id).eq('salon_id', salonId).eq('status', 'completed');
    if (updateError) throw updateError;
  }, 'Product sale voided. It will not earn commission in a draft payroll.');

  const generatePayroll = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data, error: rpcError } = await supabase.rpc('staff_payroll_generate', {
        p_salon_id: salonId,
        p_period_start: period.start,
        p_period_end: period.end,
      });
      if (rpcError) throw rpcError;
      const result = data as { totalAmount?: number; staffCount?: number; unmappedCompletedBookings?: number } | null;
      await loadSalonData();
      if (result?.unmappedCompletedBookings) {
        setNotice(`Draft generated. ${result.unmappedCompletedBookings} completed booking(s) still need a staff mapping.`);
      } else {
        setNotice(`Draft payroll generated for ${result?.staffCount ?? 0} staff. Total: ${money(result?.totalAmount)}.`);
      }
    } catch (actionError) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };

  const approvePayroll = () => {
    if (!currentRun) return;
    return execute(async () => {
      const { error: rpcError } = await supabase.rpc('staff_payroll_set_status', {
        p_run_id: currentRun.id, p_action: 'approve', p_payment_reference: null,
      });
      if (rpcError) throw rpcError;
    }, 'Payroll approved. Complete the transfers before marking it paid.');
  };

  const markPayrollPaid = () => {
    if (!currentRun) return;
    return execute(async () => {
      if (paymentReference.trim().length < 3) throw new Error('Enter the bank / UPI batch reference after making the transfers.');
      const { error: rpcError } = await supabase.rpc('staff_payroll_set_status', {
        p_run_id: currentRun.id, p_action: 'mark_paid', p_payment_reference: paymentReference.trim(),
      });
      if (rpcError) throw rpcError;
      setPaymentReference('');
    }, 'Payroll marked paid. This records your external transfer; it does not send money.');
  };

  const saveAdjustments = (record: PayrollRecord) => execute(async () => {
    const deductions = numeric(record.deductions);
    const advance = numeric(record.advance_deduction);
    if (deductions < 0 || advance < 0 || deductions + advance > numeric(record.gross_amount)) {
      throw new Error('Deductions and advance recovery cannot exceed gross pay.');
    }
    const { error: updateError } = await supabase.rpc('staff_payroll_adjustments', {
      p_record_id: record.id,
      p_deductions: deductions,
      p_advance_deduction: advance,
    });
    if (updateError) throw updateError;
  }, `Payroll adjustments saved for ${staffName(record.staff_id)}.`);

  const exportRecord = (record: PayrollRecord) => {
    const member = staff.find(row => row.id === record.staff_id);
    downloadCsv(`payslip-${(member?.name || 'staff').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${record.period_start}.csv`, [
      ['Staff payslip', 'Value'],
      ['Staff member', member?.name || 'Staff'],
      ['Period', `${record.period_start} to ${record.period_end}`],
      ['Basic salary', record.base_salary],
      ['Allowances', record.allowances],
      ['Commission', record.commission_amount],
      ['Incentives', record.incentive_amount],
      ['Gross pay', record.gross_amount],
      ['Other deductions', record.deductions],
      ['Advance recovery', record.advance_deduction],
      ['Net pay', record.net_amount],
      ['Status', record.status],
    ]);
  };

  const exportPayroll = () => {
    downloadCsv(`staff-payroll-${period.start}.csv`, [
      ['Staff', 'Basic salary', 'Allowances', 'Commission', 'Incentives', 'Gross', 'Deductions', 'Advance recovery', 'Net pay', 'Status'],
      ...currentPayroll.map(record => [
        staffName(record.staff_id), record.base_salary, record.allowances, record.commission_amount,
        record.incentive_amount, record.gross_amount, record.deductions, record.advance_deduction,
        record.net_amount, record.status,
      ]),
    ]);
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'staff', label: 'Staff & Mapping' },
    { id: 'commissions', label: 'Commission slabs' },
    { id: 'incentives', label: 'Incentives' },
    { id: 'products', label: 'Product sales' },
    { id: 'payroll', label: 'Payroll' },
  ];

  if (loading && !salons.length) {
    return <section className={panelClass}><p className="text-sm text-slate-600">Loading staff and payroll workspace…</p></section>;
  }
  if (!salonId) {
    return <section className={panelClass}><h2 className="text-lg font-bold">Staff Commission & Payroll</h2><p role="alert" className="mt-2 text-sm text-rose-700">{error || 'No salon workspace is connected to this owner account.'}</p></section>;
  }
  if (!payrollDataReady) {
    return (
      <section className={panelClass}>
        <h2 className="text-lg font-bold">Staff Commission &amp; Payroll</h2>
        {loading
          ? <p role="status" className="mt-2 text-sm text-slate-600">Loading the owner-only payroll projection…</p>
          : <p role="alert" className="mt-2 text-sm text-rose-700">{error || 'Payroll data is unavailable. Direct public.staff reads are not used as a fallback.'}</p>}
        <button type="button" className={secondaryButtonClass + ' mt-3'} disabled={loading} onClick={() => void loadSalonData()}>Retry</button>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <header className={panelClass}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-fuchsia-700">NEXORA SalonOS · Finance operations</p>
            <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Staff Commission & Payroll</h2>
            <p className="mt-1 max-w-3xl text-sm text-slate-600">
              Configure staff-wise service and product commission, monthly sales incentives, fixed salary and payroll approvals.
            </p>
          </div>
          {salons.length > 1 && (
            <label className="min-w-52 text-xs font-semibold text-slate-600">
              Salon workspace
              <select className={fieldClass + ' mt-1'} value={salonId} onChange={event => setSalonId(event.target.value)}>
                {salons.map(salon => <option key={salon.id} value={salon.id}>{salon.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {tabs.map(item => (
            <button key={item.id} type="button" onClick={() => setTab(item.id)}
              className={tab === item.id
                ? 'rounded-full bg-slate-900 px-3.5 py-2 text-xs font-bold text-white'
                : 'rounded-full border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50'}>
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {loading && <p className="text-xs font-medium text-slate-500">Refreshing payroll data…</p>}

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <article className={panelClass}><p className="text-xs text-slate-500">Active staff</p><p className="mt-1 text-2xl font-extrabold">{activeStaff.length}</p></article>
            <article className={panelClass}><p className="text-xs text-slate-500">Active commission slabs</p><p className="mt-1 text-2xl font-extrabold">{commissionRules.filter(rule => rule.is_active).length}</p></article>
            <article className={panelClass}><p className="text-xs text-slate-500">Product sales this month</p><p className="mt-1 text-2xl font-extrabold">{money(productSales.filter(sale => sale.status === 'completed' && sale.sale_date.startsWith(month)).reduce((sum, sale) => sum + numeric(sale.net_amount), 0))}</p></article>
            <article className={panelClass}><p className="text-xs text-slate-500">Current payroll net</p><p className="mt-1 text-2xl font-extrabold">{money(totalPayroll)}</p><p className="text-xs text-slate-500">{currentRun?.status || 'Not generated'}</p></article>
          </div>
          {unmappedCompleted > 0 && (
            <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
              {unmappedCompleted} booking stylist ID(s) with completed visits are not linked to payroll staff. Open <strong>Staff & Mapping</strong> before generating payroll.
            </div>
          )}
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            This module calculates salon salary, commission and incentives. It does not file statutory payroll returns or calculate PF, ESI, TDS or gratuity; review applicable obligations with your payroll professional.
          </div>
          <div className={panelClass}>
            <h3 className="font-bold text-slate-900">How payroll is calculated</h3>
            <div className="mt-3 grid gap-3 text-sm text-slate-600 md:grid-cols-2">
              <p><strong className="text-slate-800">Service commission:</strong> completed, staff-assigned salon bookings only. Booking stylist IDs must match or be mapped to a payroll staff member.</p>
              <p><strong className="text-slate-800">Product commission:</strong> completed entries in the Product Sales register, after recorded discount.</p>
              <p><strong className="text-slate-800">Commission slabs:</strong> the highest eligible monthly sales threshold applies to all eligible sales in that slab's scope.</p>
              <p><strong className="text-slate-800">Incentives:</strong> the highest achieved monthly target is paid once for its selected sales metric.</p>
              <p><strong className="text-slate-800">Net pay:</strong> basic salary + allowances + commission + incentive − deductions − advance recovery.</p>
              <p><strong className="text-slate-800">Payment:</strong> payroll approval and payment recording are supported; bank / UPI transfers are still made externally.</p>
            </div>
          </div>
          <div className={panelClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h3 className="font-bold">Latest payroll runs</h3><p className="text-xs text-slate-500">Monthly history for this salon</p></div>
              <button type="button" className={secondaryButtonClass} onClick={() => setTab('payroll')}>Open payroll</button>
            </div>
            {payoutRuns.length ? (
              <div className="mt-3 divide-y divide-slate-100">
                {payoutRuns.slice(0, 6).map(run => (
                  <div key={run.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <span className="font-semibold">{run.period_start} – {run.period_end}</span>
                    <span className="text-slate-500">{run.status}</span>
                    <strong>{money(run.total_amount)}</strong>
                  </div>
                ))}
              </div>
            ) : <p className="mt-3 text-sm text-slate-500">No payroll runs yet. Configure salary and commission rules, then generate the first monthly draft.</p>}
          </div>
        </div>
      )}

      {tab === 'staff' && (
        <div className="space-y-4">
          <div className={panelClass}>
            <h3 className="font-bold">Monthly salary settings</h3>
            <p className="mt-1 text-sm text-slate-600">Set each staff member's fixed monthly salary, allowance and fallback commission rate. Item-specific slabs override the fallback rate.</p>
            {staff.length ? (
              <div className="mt-3 space-y-3">
                {staff.map(member => {
                  const draft = salaryDrafts[member.id] || { base_salary: '0', monthly_allowance: '0', commission_rate: '0' };
                  return (
                    <div key={member.id} className="grid gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-[minmax(0,1.5fr)_1fr_1fr_1fr_auto] md:items-end">
                      <div><p className="font-semibold text-slate-900">{member.name}</p><p className="text-xs text-slate-500">{member.role_title || 'Staff'} · {member.is_active ? 'Active' : 'Inactive'}</p></div>
                      <label className="text-xs font-semibold text-slate-600">Base salary (₹)<input className={fieldClass + ' mt-1'} type="number" min="0" step="0.01" value={draft.base_salary} onChange={event => setSalaryDrafts(prev => ({ ...prev, [member.id]: { ...draft, base_salary: event.target.value } }))}/></label>
                      <label className="text-xs font-semibold text-slate-600">Allowance (₹)<input className={fieldClass + ' mt-1'} type="number" min="0" step="0.01" value={draft.monthly_allowance} onChange={event => setSalaryDrafts(prev => ({ ...prev, [member.id]: { ...draft, monthly_allowance: event.target.value } }))}/></label>
                      <label className="text-xs font-semibold text-slate-600">Fallback commission (%)<input className={fieldClass + ' mt-1'} type="number" min="0" max="100" step="0.01" value={draft.commission_rate} onChange={event => setSalaryDrafts(prev => ({ ...prev, [member.id]: { ...draft, commission_rate: event.target.value } }))}/></label>
                      <button type="button" disabled={busy} className={secondaryButtonClass} onClick={() => void saveSalary(member)}>Save</button>
                    </div>
                  );
                })}
              </div>
            ) : <p className="mt-3 text-sm text-slate-500">No staff records found for this salon. Add staff first in Team & Specialists / Staff Access.</p>}
          </div>

          <div className={panelClass}>
            <h3 className="font-bold">Link booking stylists to payroll staff</h3>
            <p className="mt-1 text-sm text-slate-600">StudioFlow booking records store a stylist ID separately from the payroll staff table. Link the two once so completed bookings are credited to the correct employee.</p>
            {stylists.length ? (
              <div className="mt-3 space-y-3">
                {stylists.map(stylist => (
                  <div key={stylist.stylistId} className="grid gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-[minmax(0,1.2fr)_1fr_1.5fr_auto] md:items-center">
                    <div><p className="font-semibold">{stylist.stylistName}</p><p className="text-xs text-slate-500">ID …{stylist.stylistId.slice(-8)} · {stylist.bookingCount} booking(s), {stylist.completedCount} completed</p></div>
                    <span className="text-xs text-slate-600">{stylist.staffName ? `Linked to ${stylist.staffName}` : 'Not linked'}</span>
                    <select className={fieldClass} value={mappingStaff[stylist.stylistId] ?? stylist.staffId ?? ''} onChange={event => setMappingStaff(prev => ({ ...prev, [stylist.stylistId]: event.target.value }))}>
                      <option value="">Choose payroll staff</option>
                      {activeStaff.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
                    </select>
                    <button type="button" className={secondaryButtonClass} disabled={busy || activeStaff.length === 0} onClick={() => void saveStylistMapping(stylist)}>Save link</button>
                  </div>
                ))}
              </div>
            ) : <p className="mt-3 text-sm text-slate-500">No booking stylist IDs were found for this salon yet. New booking IDs will appear here after a booking is created.</p>}
            {unmappedCompleted > 0 && <p className="mt-3 text-sm font-semibold text-amber-800">{unmappedCompleted} completed stylist(s) still need a staff mapping.</p>}
          </div>
        </div>
      )}

      {tab === 'commissions' && (
        <div className="space-y-4">
          <form className={panelClass} onSubmit={event => { event.preventDefault(); void addCommissionRule(); }}>
            <h3 className="font-bold">Add commission slab</h3>
            <p className="mt-1 text-sm text-slate-600">Create separate rates for a staff member, service / product, and monthly sales threshold. Leave staff or item as “All” for a default rule.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs font-semibold text-slate-600">Staff<select className={fieldClass + ' mt-1'} value={ruleStaffId} onChange={event => setRuleStaffId(event.target.value)}><option value="">All staff</option>{activeStaff.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
              <label className="text-xs font-semibold text-slate-600">Commission applies to<select className={fieldClass + ' mt-1'} value={ruleSaleType} onChange={event => { setRuleSaleType(event.target.value as 'service' | 'product'); setRuleItemId(''); }}><option value="service">Service</option><option value="product">Product</option></select></label>
              <label className="text-xs font-semibold text-slate-600">{ruleSaleType === 'service' ? 'Service' : 'Product'}<select className={fieldClass + ' mt-1'} value={ruleItemId} onChange={event => setRuleItemId(event.target.value)}><option value="">All {ruleSaleType === 'service' ? 'services' : 'products'}</option>{(ruleSaleType === 'service' ? services : products).filter(item => ruleSaleType === 'service' || (item as ProductRow).is_active).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label className="text-xs font-semibold text-slate-600">Minimum monthly sales (₹)<input className={fieldClass + ' mt-1'} type="number" min="0" step="0.01" value={ruleMinSales} onChange={event => setRuleMinSales(event.target.value)}/></label>
              <label className="text-xs font-semibold text-slate-600">Maximum monthly sales (₹, optional)<input className={fieldClass + ' mt-1'} type="number" min="0" step="0.01" value={ruleMaxSales} onChange={event => setRuleMaxSales(event.target.value)}/></label>
              <label className="text-xs font-semibold text-slate-600">Commission rate (%)<input className={fieldClass + ' mt-1'} type="number" min="0" max="100" step="0.01" value={ruleRate} onChange={event => setRuleRate(event.target.value)}/></label>
            </div>
            <div className="mt-4 flex justify-end"><button className={buttonClass} disabled={busy || !activeStaff.length}>Save commission slab</button></div>
          </form>
          <div className={panelClass}>
            <h3 className="font-bold">Configured service & product slabs</h3>
            {commissionRules.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="p-2">Staff</th><th className="p-2">Type / item</th><th className="p-2">Monthly sales slab</th><th className="p-2">Rate</th><th className="p-2">Status</th><th className="p-2"></th></tr></thead><tbody>{commissionRules.map(rule => <tr key={rule.id} className="border-b last:border-0"><td className="p-2">{staffName(rule.staff_id)}</td><td className="p-2">{rule.sale_type} · {rule.item_id ? (rule.sale_type === 'service' ? serviceNameFor(rule.item_id) : productNameFor(rule.item_id)) : 'All items'}</td><td className="p-2">{money(rule.min_period_sales)} – {rule.max_period_sales == null ? 'No upper limit' : money(rule.max_period_sales)}</td><td className="p-2 font-semibold">{numeric(rule.rate_percent).toFixed(2)}%</td><td className="p-2">{rule.is_active ? 'Active' : 'Disabled'}</td><td className="p-2"><button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => void toggleCommissionRule(rule)}>{rule.is_active ? 'Disable' : 'Enable'}</button></td></tr>)}</tbody></table></div> : <p className="mt-3 text-sm text-slate-500">No custom commission slabs yet. Staff fallback commission is used until you add rules.</p>}
          </div>
        </div>
      )}

      {tab === 'incentives' && (
        <div className="space-y-4">
          <form className={panelClass} onSubmit={event => { event.preventDefault(); void addIncentiveRule(); }}>
            <h3 className="font-bold">Add monthly sales incentive</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs font-semibold text-slate-600">Staff<select className={fieldClass + ' mt-1'} value={incentiveStaffId} onChange={event => setIncentiveStaffId(event.target.value)}><option value="">All staff</option>{activeStaff.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
              <label className="text-xs font-semibold text-slate-600">Sales target measured on<select className={fieldClass + ' mt-1'} value={incentiveMetric} onChange={event => setIncentiveMetric(event.target.value as typeof incentiveMetric)}><option value="service_sales">Service sales</option><option value="product_sales">Product sales</option><option value="combined_sales">Combined service + product sales</option></select></label>
              <label className="text-xs font-semibold text-slate-600">Monthly target (₹)<input className={fieldClass + ' mt-1'} type="number" min="1" step="0.01" value={incentiveTarget} onChange={event => setIncentiveTarget(event.target.value)}/></label>
              <label className="text-xs font-semibold text-slate-600">Reward type<select className={fieldClass + ' mt-1'} value={incentiveRewardType} onChange={event => setIncentiveRewardType(event.target.value as typeof incentiveRewardType)}><option value="fixed">Fixed bonus (₹)</option><option value="percent">Percentage of measured sales</option></select></label>
              <label className="text-xs font-semibold text-slate-600">Reward value<input className={fieldClass + ' mt-1'} type="number" min="0" step="0.01" value={incentiveReward} onChange={event => setIncentiveReward(event.target.value)}/></label>
            </div>
            <div className="mt-4 flex justify-end"><button className={buttonClass} disabled={busy || !activeStaff.length}>Save incentive target</button></div>
          </form>
          <div className={panelClass}>
            <h3 className="font-bold">Incentive targets</h3>
            {incentiveRules.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="p-2">Staff</th><th className="p-2">Sales metric</th><th className="p-2">Target</th><th className="p-2">Reward</th><th className="p-2">Status</th><th className="p-2"></th></tr></thead><tbody>{incentiveRules.map(rule => <tr key={rule.id} className="border-b last:border-0"><td className="p-2">{staffName(rule.staff_id)}</td><td className="p-2">{rule.metric_type.replaceAll('_', ' ')}</td><td className="p-2">{money(rule.target_amount)}</td><td className="p-2">{rule.reward_type === 'fixed' ? money(rule.reward_value) : `${numeric(rule.reward_value)}% of sales`}</td><td className="p-2">{rule.is_active ? 'Active' : 'Disabled'}</td><td className="p-2"><button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => void toggleIncentiveRule(rule)}>{rule.is_active ? 'Disable' : 'Enable'}</button></td></tr>)}</tbody></table></div> : <p className="mt-3 text-sm text-slate-500">No incentive targets configured.</p>}
          </div>
        </div>
      )}

      {tab === 'products' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            This is a commission sales register. It records product revenue for payroll, but it does not decrement stock from the separate Branch Inventory module.
          </div>
          <form className={panelClass} onSubmit={event => { event.preventDefault(); void addProduct(); }}>
            <h3 className="font-bold">Product commission catalogue</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-semibold text-slate-600">Product name<input className={fieldClass + ' mt-1'} value={productName} onChange={event => setProductName(event.target.value)} required/></label>
              <label className="text-xs font-semibold text-slate-600">SKU (optional)<input className={fieldClass + ' mt-1'} value={productSku} onChange={event => setProductSku(event.target.value)}/></label>
              <label className="text-xs font-semibold text-slate-600">Selling price (₹)<input className={fieldClass + ' mt-1'} type="number" min="0" step="0.01" value={productPrice} onChange={event => setProductPrice(event.target.value)} required/></label>
            </div>
            <div className="mt-3 flex justify-end"><button className={buttonClass} disabled={busy}>Add product</button></div>
          </form>
          <div className={panelClass}>
            <h3 className="font-bold">Record a product sale</h3>
            <form onSubmit={event => { event.preventDefault(); void addProductSale(); }} className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <label className="text-xs font-semibold text-slate-600">Product<select className={fieldClass + ' mt-1'} value={saleProductId} onChange={event => setSaleProductId(event.target.value)} required><option value="">Select product</option>{products.filter(product => product.is_active).map(product => <option key={product.id} value={product.id}>{product.name} · {money(product.unit_price)}</option>)}</select></label>
              <label className="text-xs font-semibold text-slate-600">Sold by<select className={fieldClass + ' mt-1'} value={saleStaffId} onChange={event => setSaleStaffId(event.target.value)} required><option value="">Select staff</option>{activeStaff.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
              <label className="text-xs font-semibold text-slate-600">Sale date<input className={fieldClass + ' mt-1'} type="date" value={saleDate} onChange={event => setSaleDate(event.target.value)} required/></label>
              <label className="text-xs font-semibold text-slate-600">Quantity<input className={fieldClass + ' mt-1'} type="number" min="0.01" step="0.01" value={saleQuantity} onChange={event => setSaleQuantity(event.target.value)}/></label>
              <label className="text-xs font-semibold text-slate-600">Discount (₹)<input className={fieldClass + ' mt-1'} type="number" min="0" step="0.01" value={saleDiscount} onChange={event => setSaleDiscount(event.target.value)}/></label>
              <div className="xl:col-span-5 flex justify-end"><button className={buttonClass} disabled={busy || !products.some(product => product.is_active) || !activeStaff.length}>Record completed sale</button></div>
            </form>
          </div>
          <div className={panelClass}>
            <h3 className="font-bold">Recent product sales</h3>
            {productSales.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="p-2">Date</th><th className="p-2">Product</th><th className="p-2">Staff</th><th className="p-2">Qty</th><th className="p-2">Net sale</th><th className="p-2">Status</th><th className="p-2"></th></tr></thead><tbody>{productSales.map(sale => <tr key={sale.id} className="border-b last:border-0"><td className="p-2">{sale.sale_date}</td><td className="p-2">{productNameFor(sale.product_id)}</td><td className="p-2">{staffName(sale.staff_id)}</td><td className="p-2">{sale.quantity}</td><td className="p-2 font-semibold">{money(sale.net_amount)}</td><td className="p-2">{sale.status}</td><td className="p-2">{sale.status === 'completed' && <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => void voidProductSale(sale)}>Void sale</button>}</td></tr>)}</tbody></table></div> : <p className="mt-3 text-sm text-slate-500">No product sales have been recorded.</p>}
          </div>
          <div className={panelClass}>
            <h3 className="font-bold">Product catalogue</h3>
            {products.length ? <div className="mt-3 space-y-2">{products.map(product => <div key={product.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-sm last:border-0"><span><strong>{product.name}</strong>{product.sku ? <span className="ml-2 text-xs text-slate-500">{product.sku}</span> : null}</span><span className="font-semibold">{money(product.unit_price)}</span><button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => void toggleProduct(product)}>{product.is_active ? 'Archive' : 'Activate'}</button></div>)}</div> : <p className="mt-3 text-sm text-slate-500">Add products to start recording product commission sales.</p>}
          </div>
        </div>
      )}

      {tab === 'payroll' && (
        <div className="space-y-4">
          <div className={panelClass}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <label className="text-xs font-semibold text-slate-600">Payroll month<input className={fieldClass + ' mt-1'} type="month" value={month} onChange={event => setMonth(event.target.value)}/></label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={secondaryButtonClass} disabled={busy || !currentPayroll.length} onClick={exportPayroll}>Export payroll CSV</button>
                <button type="button" className={buttonClass} disabled={busy || activeStaff.length === 0 || currentRun?.status === 'approved' || currentRun?.status === 'paid'} onClick={() => void generatePayroll()}>Generate / refresh draft</button>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500">Payroll runs are monthly calendar periods. Re-generating a draft refreshes commission from completed bookings and product sales; approved or paid runs are locked.</p>
          </div>

          {currentRun && (
            <div className={panelClass}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-xs text-slate-500">Payroll run status</p><p className="text-lg font-bold capitalize">{currentRun.status}</p><p className="text-sm text-slate-600">Total net payable: {money(currentRun.total_amount)}</p></div>
                <div className="flex flex-wrap gap-2">
                  {currentRun.status === 'draft' && <button type="button" className={buttonClass} disabled={busy || !currentPayroll.length || unmappedCompleted > 0} onClick={() => void approvePayroll()}>Approve payroll</button>}
                  {currentRun.status === 'approved' && (
                    <div className="flex flex-wrap gap-2">
                      <input className={fieldClass + ' min-w-56'} value={paymentReference} onChange={event => setPaymentReference(event.target.value)} placeholder="Bank / UPI batch reference"/>
                      <button type="button" className={buttonClass} disabled={busy || paymentReference.trim().length < 3} onClick={() => void markPayrollPaid()}>Record paid</button>
                    </div>
                  )}
                </div>
              </div>
              {currentRun.status === 'approved' && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Make the bank / UPI transfers outside NEXORA first. “Record paid” only saves your payment reference and closes this run; it does not send money.</p>}
            </div>
          )}

          <div className={panelClass}>
            <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-bold">Staff payroll · {period.start} to {period.end}</h3><p className="text-sm font-semibold">Commission: {money(totalCommissions)} · Net: {money(totalPayroll)}</p></div>
            {currentPayroll.length ? (
              <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[1120px] text-left text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="p-2">Staff</th><th className="p-2">Base</th><th className="p-2">Allowance</th><th className="p-2">Commission</th><th className="p-2">Incentive</th><th className="p-2">Other deductions</th><th className="p-2">Advance recovery</th><th className="p-2">Net pay</th><th className="p-2">Status</th><th className="p-2"></th></tr></thead><tbody>{currentPayroll.map(record => (
                <tr key={record.id} className="border-b last:border-0 align-middle">
                  <td className="p-2 font-semibold">{staffName(record.staff_id)}</td>
                  <td className="p-2">{money(record.base_salary)}</td><td className="p-2">{money(record.allowances)}</td>
                  <td className="p-2">{money(record.commission_amount)}</td><td className="p-2">{money(record.incentive_amount)}</td>
                  <td className="p-2"><input aria-label={`Other deductions for ${staffName(record.staff_id)}`} className={fieldClass + ' w-28'} type="number" min="0" step="0.01" value={record.deductions} disabled={record.status !== 'draft'} onChange={event => setPayrollRecords(rows => rows.map(row => row.id === record.id ? { ...row, deductions: numeric(event.target.value) } : row))}/></td>
                  <td className="p-2"><input aria-label={`Advance recovery for ${staffName(record.staff_id)}`} className={fieldClass + ' w-28'} type="number" min="0" step="0.01" value={record.advance_deduction} disabled={record.status !== 'draft'} onChange={event => setPayrollRecords(rows => rows.map(row => row.id === record.id ? { ...row, advance_deduction: numeric(event.target.value) } : row))}/></td>
                  <td className="p-2 font-bold">{money(record.net_amount)}</td><td className="p-2 capitalize">{record.status}</td>
                  <td className="p-2"><div className="flex gap-1"><button type="button" className={secondaryButtonClass} onClick={() => exportRecord(record)}>Payslip CSV</button>{record.status === 'draft' && <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => void saveAdjustments(record)}>Save</button>}</div></td>
                </tr>
              ))}</tbody></table></div>
            ) : <p className="mt-3 text-sm text-slate-500">No payroll has been generated for this month. Generate a draft to calculate salary, eligible service / product commission and incentives.</p>}
            {currentPayroll.length > 0 && (
              <details className="mt-4 rounded-xl border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-bold text-slate-800">Commission calculation ledger</summary>
                <div className="mt-3 space-y-3">
                  {currentPayroll.map(record => {
                    const lines = commissionLines.filter(line => line.payroll_id === record.id);
                    return (
                      <div key={record.id}>
                        <p className="text-sm font-semibold">{staffName(record.staff_id)} · {money(record.commission_amount)}</p>
                        {lines.length ? (
                          <div className="mt-1 overflow-x-auto">
                            <table className="w-full min-w-[640px] text-left text-xs">
                              <thead><tr className="border-b text-slate-500"><th className="p-2">Source</th><th className="p-2">Item</th><th className="p-2">Sale basis</th><th className="p-2">Rate</th><th className="p-2">Commission</th></tr></thead>
                              <tbody>{lines.map(line => (
                                <tr key={line.id} className="border-b last:border-0">
                                  <td className="p-2">{line.source_type || 'Legacy entry'}</td>
                                  <td className="p-2">{line.item_name_snapshot || 'Sale item'}</td>
                                  <td className="p-2">{money(line.basis_amount)}</td>
                                  <td className="p-2">{numeric(line.commission_rate_percent).toFixed(2)}%</td>
                                  <td className="p-2 font-semibold">{money(line.commission_amount)}</td>
                                </tr>
                              ))}</tbody>
                            </table>
                          </div>
                        ) : <p className="mt-1 text-xs text-slate-500">No completed, commission-eligible sales for this staff member in this period.</p>}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
