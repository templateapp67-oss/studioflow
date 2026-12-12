import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { formatPaise, purchasePaise, purchaseStatus, type ProductKind, type SalonProduct, type SalonPurchase } from '../lib/salonCommerce';
import { bookingRemainingDue } from '../lib/platformPayments';
import type { Appointment, SalonService } from '../types';

const initialDraft = { name: '', kind: 'package' as ProductKind, price: '', visits: '3', days: '90', service: '' };
type Draft = typeof initialDraft;
type VenueMethod = 'cash' | 'upi' | 'card';
type Ticket = { id: string; customer_id: string; starts_at: string; payload: Appointment };

export function OwnerSalonCommerce({ ownerId, services, onRedemption }: { ownerId: string; services: SalonService[]; onRedemption?: () => void }) {
  const [canSell, setCanSell] = useState(false);
  const [products, setProducts] = useState<SalonProduct[]>([]);
  const [sales, setSales] = useState<SalonPurchase[]>([]);
  const [benefits, setBenefits] = useState<SalonPurchase[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [draft, setDraft] = useState<Draft>(initialDraft);
  const [editing, setEditing] = useState<SalonProduct>();
  const [venuePayment, setVenuePayment] = useState<{ sale: SalonPurchase; method: VenueMethod }>();
  const [selectedTicket, setSelectedTicket] = useState('');
  const [selectedBenefit, setSelectedBenefit] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      supabase.rpc('studioflow_salon_commerce_access').abortSignal(controller.signal),
      supabase.from('studioflow_salon_products').select('*').eq('owner_id', ownerId).order('name').abortSignal(controller.signal),
      supabase.from('studioflow_salon_purchases').select('*').eq('owner_id', ownerId).order('created_at', { ascending: false }).limit(100).abortSignal(controller.signal),
      supabase.from('studioflow_bookings').select('id,customer_id,starts_at,payload').eq('owner_id', ownerId)
        .eq('status', 'confirmed').not('customer_id', 'is', null).lte('starts_at', new Date().toISOString())
        .order('starts_at', { ascending: false }).limit(100).abortSignal(controller.signal),
    ]).then(([access, catalogue, activity, bookings]) => {
      if (controller.signal.aborted) return;
      setCanSell(access.data === true);
      setProducts(catalogue.data ?? []);
      setSales(activity.data ?? []);
      setTickets(bookings.data ?? []);
      const failure = access.error || catalogue.error || activity.error || bookings.error;
      if (failure) setError(failure.message);
    }).catch(() => { if (!controller.signal.aborted) setError('Salon sales could not load.'); });
    return () => controller.abort();
  }, [ownerId, refresh]);

  async function change(run: () => Promise<void>, status: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try { await run(); setNotice(status); setRefresh(value => value + 1); }
    catch (cause) { setError((cause as { message?: string })?.message || 'Action failed. Check the current records.'); }
    finally { pending.current = false; setBusy(false); }
  }

  async function saveProduct(form: Draft, id: string | null, active: boolean) {
    const { error } = await supabase.rpc('studioflow_save_salon_product', {
      p_id: id, p_kind: form.kind, p_name: form.name, p_price: purchasePaise(form.price),
      p_visits: Number(form.visits), p_days: Number(form.days), p_service: form.service, p_active: active,
    });
    if (error) throw error;
  }

  function fromProduct(product: SalonProduct): Draft {
    return { name: product.name, kind: product.kind, price: (product.price_paise / 100).toFixed(2),
      visits: String(product.visits), days: String(product.validity_days), service: product.service_id };
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void change(async () => {
      await saveProduct(draft, editing?.id ?? null, editing?.active ?? true);
      setDraft(initialDraft); setEditing(undefined);
    }, 'Product saved.');
  }

  const ticket = tickets.find(booking => booking.id === selectedTicket);
  const benefitCustomer = ticket?.customer_id;
  const benefitService = ticket?.payload.serviceId;
  useEffect(() => {
    setBenefits([]);
    if (!benefitCustomer || !benefitService) return;
    const controller = new AbortController();
    void supabase.from('studioflow_salon_purchases').select('*').eq('owner_id', ownerId).eq('customer_id', benefitCustomer)
      .eq('status', 'paid').eq('service_id', benefitService).gt('remaining_visits', 0)
      .gt('expires_at', new Date().toISOString()).order('expires_at').abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (controller.signal.aborted) return;
        if (error) setError(error.message);
        else setBenefits((data ?? []).filter(item => item.environment !== 'test'));
      });
    return () => controller.abort();
  }, [benefitCustomer, benefitService, ownerId, refresh]);

  return <div className="stack space-y-4">
    <section className="workspace-card">
      <h2>Packages & memberships</h2>
      {canSell ? <>
        <form className="form-grid" onSubmit={submit}>
          <label>Product name<input className="workspace-input" required minLength={2} maxLength={100}
            value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
          <label>Type<select className="workspace-input" value={draft.kind}
            onChange={event => setDraft({ ...draft, kind: event.target.value as ProductKind })}>
            <option value="package">Multi-visit package</option><option value="membership">Fixed-term membership</option>
          </select></label>
          <label>Price (₹)<input className="workspace-input" required inputMode="decimal" maxLength={8}
            value={draft.price} onChange={event => setDraft({ ...draft, price: event.target.value })} /></label>
          <label>Included visits<input className="workspace-input" type="number" min={1} max={100} required
            value={draft.visits} onChange={event => setDraft({ ...draft, visits: event.target.value })} /></label>
          <label>Validity (days)<input className="workspace-input" type="number" min={1} max={730} required
            value={draft.days} onChange={event => setDraft({ ...draft, days: event.target.value })} /></label>
          <label>Eligible service<select className="workspace-input" required value={draft.service}
            onChange={event => setDraft({ ...draft, service: event.target.value })}>
            <option value="">Choose a published service</option>
            {services.map(service => <option value={service.id} key={service.id}>{service.name}</option>)}
          </select></label>
          <div className="col-span-full flex flex-wrap gap-2">
            <button className="primary-action" disabled={busy}>{editing ? 'Save product' : 'Add product'}</button>
            {editing && <button className="secondary-action" type="button" disabled={busy}
              onClick={() => { setEditing(undefined); setDraft(initialDraft); }}>Cancel edit</button>}
          </div>
        </form>
        <ul className="mt-4 space-y-2">{products.map(product => <li key={product.id} className="flex flex-wrap items-center gap-2">
          <strong>{product.name} · {formatPaise(product.price_paise)} · {product.visits} visits · {product.validity_days} days</strong>
          <button type="button" className="secondary-action" disabled={busy} onClick={() => { setDraft(fromProduct(product)); setEditing(product); }}>Edit</button>
          <button type="button" className="secondary-action" disabled={busy}
            onClick={() => void change(() => saveProduct(fromProduct(product), product.id, !product.active), 'Catalogue updated.')}>
            {product.active ? 'Stop selling' : 'Resume selling'}
          </button>
        </li>)}</ul>
      </> : <p>New sales require Grow, Standard or Premium. Existing purchases remain available below.</p>}
    </section>
    <section className="workspace-card space-y-2">
      <h2>Apply prepaid benefits</h2>
      <label>Started appointment<select className="workspace-input" value={selectedTicket} onChange={event => {
        setSelectedTicket(event.target.value); setSelectedBenefit('');
      }}>
        <option value="">Choose appointment</option>
        {tickets.filter(item => bookingRemainingDue(item.payload) > 0).map(item =>
          <option key={item.id} value={item.id}>{item.payload?.clientName} · {item.payload?.serviceName} · {item.payload?.date}</option>)}
      </select></label>
      {ticket && <>
        <label>Benefit<select className="workspace-input" value={selectedBenefit} onChange={event => setSelectedBenefit(event.target.value)}>
          <option value="">Choose benefit</option><option value="credit">Salon credit toward {formatPaise(Math.round(bookingRemainingDue(ticket.payload) * 100))}</option>
          {benefits.map(benefit => <option value={benefit.id} key={benefit.id}>{benefit.name} · {purchaseStatus(benefit)}</option>)}
        </select></label>
        <button type="button" className="primary-action" disabled={busy || !selectedBenefit} onClick={() => void change(async () => {
          const { error } = await supabase.rpc('studioflow_redeem_salon_purchase', {
            p_booking: selectedTicket, p_purchase: selectedBenefit === 'credit' ? null : selectedBenefit,
          });
          if (error) throw error;
          setSelectedTicket(''); setSelectedBenefit(''); onRedemption?.();
        }, 'Prepaid benefit applied. Complete the visit in Bookings.')}>Apply benefit</button>
      </>}
    </section>
    <section className="workspace-card space-y-2">
      <h2>Recent purchases</h2>
      <button type="button" className="secondary-action" disabled={busy} onClick={() => setRefresh(value => value + 1)}>Refresh</button>
      {!sales.length && <p>No purchases yet.</p>}
      {sales.map(sale => <article key={sale.id} className="rounded-lg border p-3 space-y-2">
        <strong>{sale.name} · {formatPaise(sale.amount_paise)}</strong>
        <p>{purchaseStatus(sale)} · Reference {sale.id.slice(0, 8).toUpperCase()}</p>
        {sale.status === 'pending' && sale.channel === 'venue' && (venuePayment?.sale.id === sale.id
          ? <div className="flex flex-wrap gap-2">
            <label>Received via<select className="workspace-input" value={venuePayment.method}
              onChange={event => setVenuePayment({ ...venuePayment, method: event.target.value as VenueMethod })}>
              <option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option>
            </select></label>
            <button type="button" className="primary-action" disabled={busy} onClick={() => void change(async () => {
              const { error } = await supabase.rpc('studioflow_record_salon_venue_payment', { p_id: sale.id, p_method: venuePayment.method });
              if (error) throw error;
              setVenuePayment(undefined);
            }, 'Salon payment recorded.')}>Confirm {formatPaise(sale.amount_paise)} received</button>
            <button type="button" className="secondary-action" disabled={busy} onClick={() => setVenuePayment(undefined)}>Back</button>
          </div>
          : <button type="button" className="secondary-action" disabled={busy}
            onClick={() => setVenuePayment({ sale, method: 'cash' })}>Record payment</button>)}
      </article>)}
    </section>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}
