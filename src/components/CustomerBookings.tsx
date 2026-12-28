import {BusinessNotificationLink} from './BusinessNotificationLink';
import {BookingReceiptActions} from './customer/BookingReceiptActions';
import {bookingRemainingAmount,bookingRemainingDue,isPartialAdvancePaid,partialAdvanceBadgeText,payBookingDeposit,reconcileBookingPayment} from '../lib/platformPayments';
import React, { useCallback, useEffect, useState, useRef } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, websiteLink } from '../lib/supabase';
import { sendBookingConfirmationEmail, sendBookingReminderEmail } from '../lib/emailService';
import { bookingEmailFeedback } from '../lib/emailFeedback';
import { createBookingListAdapter, type BookingListCursor } from '../contracts/booking-list.contract';
import { SmartPullToRefresh, SmartSkeleton, SmartInfiniteScroll, SmartButtonLoader } from './loaders/NexoraLoaders';
import { StarBorderWrap } from './StarBorderWrap';

const customerBookingList = createBookingListAdapter<any>({
  pageSize: 25,
  fetchPage: async ({ userId, cursor, limit }) => {
    let query = supabase.from('studioflow_bookings').select('*')
      .eq('customer_id', userId)
      .order('starts_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit);
    if (cursor) query = query.or(`starts_at.lt.${cursor.startsAt},and(starts_at.eq.${cursor.startsAt},id.lt.${cursor.id})`);
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  },
  getCursor: row => typeof row?.starts_at === 'string' && typeof row?.id === 'string'
    ? { startsAt: row.starts_at, id: row.id } : null,
});

export function CustomerBookings({ session,embedded=false,onClose }: { key?:React.Key;session: Session;embedded?:boolean;onClose?:()=>void }) {
  const [bookings, setBookings] = useState<any[]>([]); const [error, setError] = useState('');
  const [loading, setLoading] = useState(true); const [loadingMore, setLoadingMore] = useState(false); const [busy, setBusy] = useState('');
  const [nextCursor, setNextCursor] = useState<BookingListCursor | null>(null); const [hasMore, setHasMore] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<Record<string, string>>({});
  const [sendingEmailId, setSendingEmailId] = useState('');
  const returnSlug = new URLSearchParams(location.search).get('return');
  const requests=useRef(0);
  const loadMoreTicket=useRef<number|null>(null);
  const refresh = useCallback(async () => {
    const ticket=++requests.current;setError('');setLoading(true);setLoadingMore(false);setBookings([]);setNextCursor(null);setHasMore(false);
    try {
      const page = await customerBookingList.list({ userId: session.user.id });
      if(ticket!==requests.current)return;
      setBookings(page.items);setNextCursor(page.nextCursor);setHasMore(page.hasMore);
    } catch {
      if(ticket===requests.current)setError('Could not load your bookings. Please try again.');
    } finally {
      if(ticket===requests.current)setLoading(false);
    }
  }, [session.user.id]);

  const loadMore = useCallback(async () => {
    const ticket=requests.current;
    if(!hasMore||!nextCursor||loadingMore||loadMoreTicket.current===ticket)return;
    loadMoreTicket.current=ticket;setLoadingMore(true);
    try {
      const page=await customerBookingList.list({userId:session.user.id,cursor:nextCursor});
      if(ticket!==requests.current)return;
      setBookings(current=>{
        const seen=new Set(current.map(row=>row.id));
        const merged=[...current];
        for(const row of page.items)if(!seen.has(row.id)){seen.add(row.id);merged.push(row);}
        return merged;
      });
      setNextCursor(page.nextCursor);setHasMore(page.hasMore);
    } catch {
      if(ticket===requests.current)setError('More bookings could not be loaded. Please retry.');
    } finally {
      if(loadMoreTicket.current===ticket)loadMoreTicket.current=null;
      if(ticket===requests.current)setLoadingMore(false);
    }
  }, [hasMore,nextCursor,loadingMore,session.user.id]);
  useEffect(() => { const channel=supabase.channel(`studioflow-customer-${session.user.id}`).on('postgres_changes',{event:'*',schema:'public',table:'studioflow_bookings',filter:`customer_id=eq.${session.user.id}`},()=>void refresh()).subscribe();void refresh(); const focus = () => void refresh(); window.addEventListener('focus', focus); return () => {requests.current++;window.removeEventListener('focus', focus);void supabase.removeChannel(channel);}; }, [refresh]);
  const payment=async(id:string,payload:any,recheck=false)=>{setBusy(id);setError('');try{if(recheck)await reconcileBookingPayment(id);else await payBookingDeposit({...payload,id});await refresh();}catch(error){setError(error instanceof Error?error.message:'Payment could not complete');}finally{setBusy('');}};
  const cancel = async (id: string) => {
    setBusy(id); setError('');
    const { error } = await supabase.rpc('studioflow_update_booking', { p_id: id, p_status: 'cancelled' });
    if (error) setError(error.message); else await refresh(); setBusy('');
  };

  const handleSendEmail = async (bookingId: string, b: any, type: 'confirmation' | 'reminder') => {
    const booking = bookings.find(item => item.id === bookingId);
    if (!booking || booking.status !== 'confirmed') {
      setEmailFeedback(prev => ({ ...prev, [bookingId]: 'Only current confirmed appointments can receive confirmations or reminders.' }));
      return;
    }
    const to = b.clientEmail || session.user.email || b.email;
    if (!to) {
      setEmailFeedback(prev => ({ ...prev, [bookingId]: 'No email address found on account' }));
      return;
    }
    setSendingEmailId(bookingId);
    setEmailFeedback(prev => ({ ...prev, [bookingId]: `Sending ${type} email to ${to}…` }));
    try {
      const emailPayload = {
        to,
        clientName: b.clientName || 'Valued Guest',
        clientPhone: b.clientPhone || '',
        bookingRef: bookingId,
        slotRevision: booking.slot_revision ?? 1,
        serviceName: b.serviceName || 'Salon Service',
        servicePrice: b.servicePrice || 0,
        amountPaid: b.amountPaid || 0,
        stylistName: b.stylistName || 'Salon Specialist',
        date: b.date || '',
        time: b.time || '',
        salonName: b.salonName || 'NEXORA Salon',
        salonAddress: b.salonAddress,
        salonCity: b.salonCity,
        salonPhone: b.salonPhone,
        salonWhatsapp: b.salonWhatsapp,
        salonSlug: b.salonSlug
      };
      const res = type === 'confirmation'
        ? await sendBookingConfirmationEmail(emailPayload)
        : await sendBookingReminderEmail(emailPayload);
      const feedback = bookingEmailFeedback(res, to, type === 'reminder' ? 'Reminder' : 'Confirmation');
      setEmailFeedback(prev => ({ ...prev, [bookingId]: feedback }));
    } catch (err: any) {
      setEmailFeedback(prev => ({ ...prev, [bookingId]: err?.message || 'Email delivery failed' }));
    } finally {
      setSendingEmailId('');
    }
  };

  return <SmartPullToRefresh onRefresh={refresh}><main className={embedded?'sf-customer-bookings':'min-h-screen bg-[#f9f9ff] p-4 sm:p-8'}><section className={embedded?'sf-customer-bookings-content':'workspace-card max-w-4xl mx-auto'}>
    {!embedded&&<p className="eyebrow">NEXORA · Customer account</p>}{!embedded&&<h1 className="text-3xl font-bold">My bookings</h1>}<p className="muted my-3">{session.user.email}</p>
    <div className="flex gap-3 flex-wrap mb-6">{embedded?<button className="secondary-action" onClick={onClose}>Back to salon</button>:returnSlug && <StarBorderWrap radius={10}><a className="primary-action" href={websiteLink(returnSlug)}>Return to salon / Book appointment</a></StarBorderWrap>}<button className="secondary-action" disabled={loading} onClick={() => void refresh()}><SmartButtonLoader loading={loading}>Refresh</SmartButtonLoader></button><BusinessNotificationLink session={session}/><a className="secondary-action" href="/login?security=1&amp;from=customer">Account security</a><button className="secondary-action" onClick={() => void supabase.auth.signOut()}>Sign out</button></div>
    {error && <p role="alert" className="text-red-700 my-4">{error}</p>}
    {loading ? <SmartSkeleton lines={4} avatar className="my-4" /> : error ? null : !bookings.length ? <p>You have no bookings yet. Choose a service at the salon to book your first appointment.</p> : <SmartInfiniteScroll hasMore={hasMore} loading={loadingMore} onLoadMore={loadMore} label="Load more bookings"><div data-testid="customer-bookings-list" className="space-y-4">{bookings.map((row) => {const { id, status, payload: b,hold_expires_at,web_checkout_method } = row; const due = bookingRemainingDue(row); const partialPaid = isPartialAdvancePaid(row); return <article key={id} data-testid="customer-booking-card" data-booking-id={id} data-booking-status={status} className="border rounded-xl p-4 bg-white shadow-xs">
      <div className="flex justify-between gap-3"><h2 className="font-bold text-base text-slate-900">{b.serviceName}</h2><span className="capitalize font-semibold text-xs px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">{status === 'in_progress' ? 'In Progress' : status.replace(/_/g, ' ')}</span></div>
      {partialPaid && <p className="inline-flex items-center gap-1.5 mt-2 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">{partialAdvanceBadgeText(due)}</p>}
      <p className="text-xs text-slate-500 mt-1">Reference: {row.booking_reference || id} · Slot revision: {row.slot_revision ?? 1}</p><p className="text-sm text-slate-600 mt-1">{b.date} · {b.time} IST · Specialist: {b.stylistName}</p><p className="text-sm font-medium text-slate-800 mt-0.5">Total: ₹{b.servicePrice} · 25% Advance Paid: ₹{b.amountPaid || 0} · Balance Due at Salon: ₹{bookingRemainingAmount(b.servicePrice, b.amountPaid || 0)}</p>
      {status==='confirmed'&&web_checkout_method&&<BookingReceiptActions booking={{...b,id}}/>}
      {emailFeedback[id] && (
        <div className="mt-2.5 p-2 bg-indigo-50 border border-indigo-100 text-indigo-900 text-xs rounded-lg flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
          <span>{emailFeedback[id]}</span>
        </div>
      )}
      {status === 'pending' && <div className="mt-3"><p className="text-amber-800 text-sm">{hold_expires_at&&new Date(hold_expires_at).getTime()>Date.now()?'Reserved until payment is verified.':'Payment reservation expired. Choose a new slot if you have not paid.'}</p>{hold_expires_at&&new Date(hold_expires_at).getTime()>Date.now()&&<StarBorderWrap radius={10} className="mt-2 mr-2" disabled={!!busy}><button disabled={!!busy} className="primary-action" onClick={()=>void payment(id,b,false)}><SmartButtonLoader loading={busy===id}>{web_checkout_method==='online'?'Retry 25% advance':'Pay 25% deposit'}</SmartButtonLoader></button></StarBorderWrap>}<button disabled={!!busy} className="secondary-action mt-2" onClick={()=>void payment(id,b,true)}>Recheck payment status</button></div>}
      <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-slate-100">
        <button
          disabled={sendingEmailId === id || status !== 'confirmed'}
          className="text-xs px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors cursor-pointer"
          onClick={() => void handleSendEmail(id, b, 'confirmation')}
        >
          {sendingEmailId === id ? 'Sending…' : '✉ Email Confirmation'}
        </button>
        <button
          disabled={sendingEmailId === id || status !== 'confirmed'}
          className="text-xs px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors cursor-pointer"
          onClick={() => void handleSendEmail(id, b, 'reminder')}
        >
          {sendingEmailId === id ? 'Sending…' : '⏰ Email Reminder'}
        </button>
        {['pending', 'confirmed'].includes(status) && (
          <button data-testid="customer-booking-cancel" disabled={!!busy} className="text-xs px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg font-medium transition-colors cursor-pointer ml-auto" onClick={() => void cancel(id)}>
            {busy === id ? 'Cancelling…' : 'Cancel appointment'}
          </button>
        )}
      </div>
    </article>;})}</div></SmartInfiniteScroll>}
  </section></main></SmartPullToRefresh>;
}

