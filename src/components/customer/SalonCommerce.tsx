import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { paymentRequest } from '../../lib/platformPayments';
import {
  formatPaise, mySalonPurchases, openSalonCheckout, purchasePaise, purchaseStatus, requestSalonPurchase, salonCatalogue,
  type CommerceCatalogue, type PurchaseChannel, type SalonProduct, type SalonPurchase,
} from '../../lib/salonCommerce';
import { message, type Service } from './model';
import { Notice } from './Parts';

type SalonUsage = { booking_id: string; purchase_id: string; name: string; amount_paise: number; visits: number; redeemed_at: string; reversed_at: string | null };

export function CustomerSalonCommerce({ slug, signedIn, onSignIn, services }: {
  slug: string; signedIn: boolean; onSignIn: () => void; services: Service[];
}) {
  const [catalogue, setCatalogue] = useState<CommerceCatalogue>();
  const [usage, setUsage] = useState<SalonUsage[]>([]);
  const [purchases, setPurchases] = useState<SalonPurchase[]>([]);
  const [gateway, setGateway] = useState<{ online: boolean; mode?: string }>({ online: false });
  const [refresh, setRefresh] = useState(0);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const request = useRef({ key: '', id: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    void salonCatalogue(slug).then(data => { if (active) setCatalogue(data); })
      .catch(cause => { if (active) setError(message(cause)); });
    if (signedIn) {
      void mySalonPurchases(slug).then(data => { if (active) setPurchases(data); })
        .catch(cause => { if (active) setError(message(cause)); });
      void supabase.rpc('studioflow_my_salon_usage', { p_slug: slug }).then(({ data, error }) => {
        if (!active) return;
        if (error) setError(message(error));
        else setUsage(data ?? []);
      });
      void paymentRequest('salonPurchaseStatus', { slug }).then(data => { if (active) setGateway(data); })
        .catch(() => { if (active) setGateway({ online: false }); });
    } else { setPurchases([]); setUsage([]); setGateway({ online: false }); }
    return () => { active = false; };
  }, [slug, signedIn, refresh]);

  async function act(run: () => Promise<string>) {
    if (working.current) return;
    if (!signedIn) { onSignIn(); return; }
    working.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try { setNotice(await run()); }
    catch (cause) { setError(message(cause)); }
    finally {
      working.current = false;
      setBusy(false);
      setRefresh(value => value + 1);
    }
  }

  function buy(product: SalonProduct | null, channel: PurchaseChannel) {
    void act(async () => {
      const price = product?.price_paise ?? purchasePaise(amount);
      const key = JSON.stringify([slug, product?.id, price, channel]);
      if (request.current.key !== key) request.current = { key, id: crypto.randomUUID() };
      const sale = await requestSalonPurchase(request.current.id, slug, product, price, channel);
      request.current = { key: '', id: '' };
      if (channel === 'venue') return 'Request sent. Pay at the salon to activate your purchase.';
      const mode = await openSalonCheckout(sale);
      return mode === 'test' ? 'Test payment verified. No salon credit or visits were activated.' : 'Payment verified.';
    });
  }

  const credit = purchases.filter(p => p.kind === 'credit' && p.status === 'paid' && p.environment !== 'test')
    .reduce((total, p) => total + p.remaining_paise, 0);
  const onlineLabel = gateway.mode === 'test' ? 'Test online checkout' : 'Pay online';
  return <section className="cr-panel space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="cr-section-label">Salon credit, packages & memberships</h2>
      {signedIn && <button type="button" className="cr-outline" disabled={busy}
        onClick={() => setRefresh(value => value + 1)}>Refresh</button>}
    </div>
    {error && <Notice>{error}</Notice>}
    {notice && <p role="status">{notice}</p>}
    {signedIn ? <p>Salon credit balance <strong>{formatPaise(credit)}</strong></p>
      : <button type="button" className="cr-outline" onClick={onSignIn}>Sign in to view your credit and visits</button>}
    {catalogue?.selling && <>
      <div className="flex flex-wrap items-end gap-2">
        <label className="cr-field">Top-up amount (₹)<input inputMode="decimal" value={amount} maxLength={8}
          onChange={event => setAmount(event.target.value)} /></label>
        <button type="button" className="cr-outline" disabled={busy} onClick={() => buy(null, 'venue')}>Request salon top-up</button>
        {gateway.online && <button type="button" className="cr-primary" disabled={busy} onClick={() => buy(null, 'online')}>{onlineLabel}</button>}
      </div>
      {catalogue.products.map(product => <article key={product.id} className="rounded-lg border p-3 space-y-2">
        <h3>{product.name} · {formatPaise(product.price_paise)}</h3>
        <p>{product.kind === 'package' ? 'Package' : 'Membership'} · {product.visits} visits · {product.validity_days} days from payment</p>
        <p>Use at this salon for {services.find(service => service.id === product.service_id)?.name ?? 'the eligible service'}.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="cr-outline" disabled={busy} onClick={() => buy(product, 'venue')}>Pay at salon</button>
          {gateway.online && <button type="button" className="cr-primary" disabled={busy} onClick={() => buy(product, 'online')}>{onlineLabel}</button>}
        </div>
      </article>)}
    </>}
    {signedIn && purchases.length > 0 && <div className="space-y-2">
      <h3>Purchase history</h3>
      {purchases.map(item => <article key={item.id} className="rounded-lg border p-3 space-y-2">
        <strong>{item.name} · {formatPaise(item.amount_paise)}</strong>
        <p>{purchaseStatus(item)} · Reference {item.id.slice(0, 8).toUpperCase()}{item.expires_at && item.environment !== 'test' && ' · Expires ' +
          new Date(item.expires_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>
        {item.status === 'pending' && <div className="flex flex-wrap gap-2">
          {item.channel === 'venue' ? <button type="button" className="cr-outline" disabled={busy} onClick={() => void act(async () => {
            const { error } = await supabase.rpc('studioflow_cancel_salon_venue_purchase', { p_id: item.id });
            if (error) throw error;
            return 'Purchase history refreshed.';
          })}>Cancel request</button> : <>
            {gateway.online && <button type="button" className="cr-primary" disabled={busy} onClick={() => void act(async () => {
              const mode = await openSalonCheckout(item);
              return mode === 'test' ? 'Test payment verified.' : 'Payment verified.';
            })}>Open checkout</button>}
            <button type="button" className="cr-outline" disabled={busy} onClick={() => void act(async () => {
              const result = await paymentRequest('salonPurchaseReconcile', { purchaseId: item.id });
              return result.mode === 'test' ? 'Test payment verified.' : 'Payment verified.';
            })}>Check payment</button>
          </>}
        </div>}
      </article>)}
    </div>}
    {signedIn && usage.length > 0 && <div className="space-y-2">
      <h3>Recent usage</h3>
      <ul>{usage.map(entry => <li key={entry.booking_id + ':' + entry.purchase_id}>
        {entry.name} · {entry.visits ? '1 visit' : formatPaise(entry.amount_paise)} · {
          new Date(entry.redeemed_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })
        }{entry.reversed_at ? ' · Restored after cancellation' : ''}
      </li>)}</ul>
    </div>}
  </section>;
}
