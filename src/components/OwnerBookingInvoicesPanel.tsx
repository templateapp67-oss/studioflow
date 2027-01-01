import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Appointment, SalonProfile } from '../types';
import { supabase } from '../lib/supabase';
import { SkeletonGrid, useSkeletonVisibility } from './loaders/NexoraLoaders';

type ProcessedRefundRow = { provider_refund_id: string; amount_paise: number; processed_at: string };

type BookingRecipientDetails = {
  legal_name: string;
  gstin: string;
  address: string;
  state_code: string;
  postal_code: string;
  email: string;
  phone: string;
};

function defaultBookingRecipient(booking: Appointment): BookingRecipientDetails {
  return {
    legal_name: booking.clientName || '',
    gstin: '',
    address: '',
    state_code: '',
    postal_code: '',
    email: booking.clientEmail || '',
    phone: booking.clientPhone || '',
  };
}

type DocumentRow = {
  id: string;
  document_type: 'proforma' | 'tax_invoice' | 'credit_note';
  document_number: string;
  environment: 'test';
  gross_paise: number;
  refund_provider_id?: string | null;
  original_document_id?: string | null;
  issued_at: string;
};

type InvoiceSettings = {
  legal_name: string;
  gstin: string;
  billing_address: string;
  state_code: string;
  postal_code: string;
  sac_code: string;
  tax_rate_percent: string;
  tax_details_confirmed: boolean;
  auto_issue_enabled: boolean;
};

const EMPTY_SETTINGS: InvoiceSettings = {
  legal_name: '',
  gstin: '',
  billing_address: '',
  state_code: '',
  postal_code: '',
  sac_code: '',
  tax_rate_percent: '5',
  tax_details_confirmed: false,
  auto_issue_enabled: false,
};

function errorMessage(error: any, data?: any): string {
  const code = data?.error || error?.message || 'Please try again.';
  const messages: Record<string, string> = {
    TEST_ISSUANCE_NOT_ENABLED: 'Test invoice issuance is currently disabled. The feature has not been enabled in this environment.',
    PROCESSED_REFUND_EVENT_REQUIRED: 'A credit note requires a provider refund that is marked processed in the payment ledger.',
    REFUND_DOES_NOT_MATCH_BOOKING_PAYMENT: 'The refund reference does not match this booking’s payment ledger.',
    ORIGINAL_TAX_INVOICE_NOT_FOUND: 'Generate or locate the original Final Tax Invoice before issuing a credit note.',
    CREDIT_NOTE_REASON_REQUIRED: 'Enter a reason for the credit note.',
    PROFORMA_ONLY_WHILE_UNPAID: 'This booking is already fully paid. Use the Final Tax Invoice after confirming the tax details.',
    FULL_PAYMENT_REQUIRED_FOR_FINAL_TAX_INVOICE: 'Final Tax Invoice can be issued only after the booking is fully paid.',
    PAYMENT_REFUND_STATE_BLOCKS_TAX_INVOICE: 'A refund is pending or recorded. Resolve the refund before issuing the Final Tax Invoice.',
    VERIFIED_GST_BILLING_PROFILE_REQUIRED: 'Complete and verify the salon legal name, address, GSTIN, state and PIN code first.',
    TAX_CONFIGURATION_INCOMPLETE_OR_UNSUPPORTED: 'Add the SAC code and GST rate, and confirm the tax details have been checked. This release requires booking prices to include GST.',
    TAX_DETAILS_NOT_CONFIRMED: 'Confirm that the GSTIN, SAC, rate and registered business details have been verified before issuing a Final Tax Invoice.',
    PLACE_OF_SUPPLY_REQUIRED: 'Save the customer service-address state code in the booking tax details before issuing the Final Tax Invoice.',
    RECIPIENT_DETAILS_REQUIRED: 'Add the customer service address, state code and six-digit PIN code before issuing the Final Tax Invoice.',
    INVALID_BOOKING_INVOICE_RECIPIENT: 'Enter a customer name, full service address, two-digit state code and six-digit PIN. An optional GSTIN must match that state code.',
    RECIPIENT_DETAILS_SAVE_FAILED: 'Customer invoice details could not be saved. Check the fields and retry.',
    FINAL_TAX_INVOICE_ALREADY_ISSUED: 'Final Tax Invoices are immutable. Use a Credit Note for a later adjustment.',
    INVOICE_EMAIL_PROVIDER_NOT_CONFIGURED: 'Email delivery is unavailable because the transactional email provider is not configured.',
    CUSTOMER_EMAIL_UNAVAILABLE: 'This booking does not have a valid customer email address.',
    CUSTOMER_WHATSAPP_NUMBER_UNAVAILABLE: 'This booking does not have a valid customer phone number.',
  };
  return messages[code] || String(code).replaceAll('_', ' ').toLowerCase();
}

function money(paise: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })
    .format(Math.max(0, Number(paise || 0)) / 100);
}

export function OwnerBookingInvoicesPanel({
  appointments,
  profile,
}: {
  appointments: Appointment[];
  profile: SalonProfile;
}) {
  const [settings, setSettings] = useState<InvoiceSettings>(EMPTY_SETTINGS);
  const [documents, setDocuments] = useState<Record<string, DocumentRow[]>>({});
  const [autoByBooking, setAutoByBooking] = useState<Record<string, boolean>>({});
  const [processedRefunds, setProcessedRefunds] = useState<Record<string, ProcessedRefundRow[]>>({});
  const [creditReasons, setCreditReasons] = useState<Record<string, string>>({});
  const [recipientByBooking, setRecipientByBooking] = useState<Record<string, BookingRecipientDetails>>({});
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const settingsSkeletonVisible = useSkeletonVisibility(!settingsLoaded);
  const [issuanceEnabled, setIssuanceEnabled] = useState(false);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const autoTried = useRef(new Set<string>());
  const [page, setPage] = useState(0);
  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(appointments.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const pageAppointments = useMemo(
    () => appointments.slice(currentPage * pageSize, (currentPage + 1) * pageSize),
    [appointments, currentPage],
  );
  const appointmentIds = useMemo(() => pageAppointments.map(item => item.id).join('|'), [pageAppointments]);

  const invoke = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    const { data, error } = await supabase.functions.invoke('studioflow-booking-invoices', {
      body: { action, ...extra },
    });
    if (error || data?.error) throw new Error(errorMessage(error, data));
    return data;
  }, []);

  const loadSettings = useCallback(async () => {
    const result = await invoke('get_settings');
    const profileData = result.settings?.billing_profile || {};
    const invoiceData = result.settings?.invoice_settings || {};
    setSettings({
      legal_name: profileData.legal_name || profile.businessName || '',
      gstin: profileData.gstin || '',
      billing_address: profileData.billing_address || profile.address || '',
      state_code: profileData.state_code || '',
      postal_code: profileData.postal_code || profile.postalCode || '',
      sac_code: invoiceData.sac_code || '',
      tax_rate_percent: '5',
      tax_details_confirmed: invoiceData.tax_details_confirmed === true
        && Number(invoiceData.tax_rate_bps) === 500
        && /^99972[0-9]$/.test(String(invoiceData.sac_code || '')),
      auto_issue_enabled: invoiceData.auto_issue_enabled === true,
    });
    setIssuanceEnabled(result.issuance_enabled === true);
    setSettingsLoaded(true);
  }, [invoke, profile.address, profile.businessName, profile.postalCode]);

  const loadBookingDocuments = useCallback(async (bookingId: string) => {
    const result = await invoke('list', { booking_id: bookingId });
    const rows = Array.isArray(result.documents) ? result.documents : [];
    setDocuments(previous => ({ ...previous, [bookingId]: rows }));
    const refunds = Array.isArray(result.processed_refunds) ? result.processed_refunds : [];
    setProcessedRefunds(previous => ({ ...previous, [bookingId]: refunds }));
    const preference = result.preference || {};
    if (preference.recipient_legal_name || preference.recipient_address || preference.recipient_state_code) {
      setRecipientByBooking(previous => ({
        ...previous,
        [bookingId]: {
          legal_name: preference.recipient_legal_name || previous[bookingId]?.legal_name || '',
          gstin: preference.recipient_gstin || previous[bookingId]?.gstin || '',
          address: preference.recipient_address || previous[bookingId]?.address || '',
          state_code: preference.recipient_state_code || previous[bookingId]?.state_code || '',
          postal_code: preference.recipient_postal_code || previous[bookingId]?.postal_code || '',
          email: preference.recipient_email || previous[bookingId]?.email || '',
          phone: preference.recipient_phone || previous[bookingId]?.phone || '',
        },
      }));
    }
    const enabled = result.preference && typeof result.preference.auto_enabled === 'boolean'
      ? result.preference.auto_enabled
      : false;
    setAutoByBooking(previous => ({ ...previous, [bookingId]: enabled }));
    return { rows, enabled, refunds };
  }, [invoke]);

  useEffect(() => {
    let active = true;
    void loadSettings().catch(error => {
      if (active) {
        setSettingsLoaded(true);
        setError(error instanceof Error ? error.message : 'Invoice settings could not be loaded.');
      }
    });
    return () => { active = false; };
  }, [loadSettings]);

  useEffect(() => {
    if (!settingsLoaded || !appointmentIds) return;
    let active = true;
    const ids = appointmentIds.split('|').filter(Boolean);
    void (async () => {
      for (const id of ids) {
        if (!active) return;
        try {
          const result = await loadBookingDocuments(id);
          if (result.enabled) {
            const apt = pageAppointments.find(item => item.id === id);
            const autoKey = apt ? id + ':' + (apt.payment_status || apt.paymentStatus) + ':' + apt.paidAmount : id;
            if (apt && !autoTried.current.has(autoKey)) {
              autoTried.current.add(autoKey);
              const generated = await invoke('auto_process', { booking_id: id });
              if (generated.generated) await loadBookingDocuments(id);
            }
          }
        } catch {
          // An unavailable invoice edge function must not block the booking list.
        }
      }
    })();
    return () => { active = false; };
  }, [appointmentIds, pageAppointments, settingsLoaded, loadBookingDocuments, invoke]);

  async function saveSettings(event: React.FormEvent) {
    event.preventDefault();
    setBusy('settings');
    setError('');
    setNotice('');
    try {
      await invoke('save_settings', {
        legal_name: settings.legal_name,
        gstin: settings.gstin,
        billing_address: settings.billing_address,
        state_code: settings.state_code,
        postal_code: settings.postal_code,
        sac_code: settings.sac_code,
        tax_rate_percent: settings.tax_rate_percent,
        tax_details_confirmed: settings.tax_details_confirmed,
        prices_include_tax: true,
        auto_issue_enabled: settings.auto_issue_enabled,
      });
      setNotice(settings.auto_issue_enabled
        ? 'Invoice settings saved. Auto is enabled for new bookings; existing bookings need their own Auto Invoice toggle.'
        : 'Invoice settings saved. Auto Invoice has been disabled for existing and future bookings.');
      if (!settings.auto_issue_enabled) {
        setAutoByBooking(Object.fromEntries(appointments.map(booking => [booking.id, false])));
      }
      await loadSettings();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Invoice settings could not be saved.');
    } finally {
      setBusy('');
    }
  }

  async function saveRecipient(booking: Appointment, details: BookingRecipientDetails) {
    setBusy('recipient:' + booking.id);
    setError('');
    setNotice('');
    try {
      const result = await invoke('save_recipient', {
        booking_id: booking.id,
        legal_name: details.legal_name,
        gstin: details.gstin,
        address: details.address,
        state_code: details.state_code,
        postal_code: details.postal_code,
        email: details.email,
        phone: details.phone,
      });
      setRecipientByBooking(previous => ({ ...previous, [booking.id]: details }));
      setNotice(result.final_invoice_queued
        ? 'Customer invoice details saved. The Final Tax Invoice has been queued for automatic generation.'
        : 'Customer invoice details saved. Final Tax Invoice generation will still require full payment and verified tax setup.');
      await loadBookingDocuments(booking.id);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Customer invoice details could not be saved.');
    } finally {
      setBusy('');
    }
  }

  async function toggleAuto(bookingId: string, enabled: boolean) {
    setBusy('auto:' + bookingId);
    setError('');
    try {
      await invoke('set_auto', { booking_id: bookingId, enabled });
      setAutoByBooking(previous => ({ ...previous, [bookingId]: enabled }));
      if (enabled) {
        const result = await invoke('auto_process', { booking_id: bookingId });
        if (result.generated) {
          setNotice(result.generated === 'tax_invoice' ? 'Final Tax Invoice generated automatically.' : 'Proforma / Estimate generated automatically.');
          await loadBookingDocuments(bookingId);
        }
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Automatic invoice setting could not be updated.');
    } finally {
      setBusy('');
    }
  }

  async function issue(bookingId: string, type: 'proforma' | 'tax_invoice') {
    setBusy(type + ':' + bookingId);
    setError('');
    setNotice('');
    try {
      const result = await invoke(type === 'proforma' ? 'issue_proforma' : 'issue_final', { booking_id: bookingId });
      setNotice((type === 'proforma' ? 'Proforma / Estimate' : 'Final Tax Invoice') +
        ' ' + result.document.document_number + (result.document.already_issued ? ' is already on file.' : ' created.'));
      await loadBookingDocuments(bookingId);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Document could not be generated.');
    } finally {
      setBusy('');
    }
  }

  async function openDocument(bookingId: string, document: DocumentRow, action: 'download' | 'preview' | 'share_whatsapp') {
    const target = action === 'share_whatsapp' ? window.open('about:blank', '_blank') : window.open('about:blank', '_blank');
    setBusy(action + ':' + document.id);
    setError('');
    try {
      const result = await invoke(action, { booking_id: bookingId, document_id: document.id });
      const destination = action === 'share_whatsapp' ? result.whatsapp_url : result.signed_url;
      if (!destination) throw new Error('Document link is unavailable.');
      if (target) target.location.href = destination;
      else window.location.assign(destination);
      if (action === 'share_whatsapp') setNotice('WhatsApp opened with a 15-minute private PDF link.');
    } catch (error) {
      target?.close();
      setError(error instanceof Error ? error.message : 'Document link could not be opened.');
    } finally {
      setBusy('');
    }
  }

  async function issueCreditNote(bookingId: string, refundProviderId: string, reason: string) {
    setBusy('credit:' + bookingId);
    setError('');
    setNotice('');
    try {
      const result = await invoke('issue_credit_note', {
        booking_id: bookingId,
        refund_provider_id: refundProviderId,
        adjustment_reason: reason,
      });
      setNotice('Credit Note ' + result.document.document_number +
        (result.document.already_issued ? ' is already on file.' : ' created for the processed refund.'));
      await loadBookingDocuments(bookingId);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Credit Note could not be generated.');
    } finally {
      setBusy('');
    }
  }

  async function emailDocument(bookingId: string, document: DocumentRow) {
    setBusy('email:' + document.id);
    setError('');
    setNotice('');
    try {
      await invoke('send_email', { booking_id: bookingId, document_id: document.id });
      setNotice('Invoice PDF accepted by the email provider.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Invoice email could not be sent.');
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="workspace-card rounded-2xl border border-gray-200 bg-white p-5 space-y-4" aria-label="Booking invoices">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Finance · Bookings</p>
          <h2>Booking invoices</h2>
          <p className="muted text-sm">Unpaid bookings use a Proforma / Estimate. A Final Tax Invoice is available only after full payment is verified.</p>
        </div>
        <span className="rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold">
          {issuanceEnabled ? 'Test issuance enabled' : 'Issuance disabled'}
        </span>
      </div>

      {!issuanceEnabled && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        Document issuance is disabled in this environment. Settings can be prepared, but no live or production invoice can be issued.
      </p>}
      {error && <p role="alert" className="text-sm text-red-700">{error} <button type="button" className="ml-2 underline" onClick={() => { setError(''); setSettingsLoaded(false); void loadSettings().catch(cause => { setSettingsLoaded(true); setError(cause instanceof Error ? cause.message : 'Invoice settings could not be loaded.'); }); }}>Retry settings</button></p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}

      {!settingsLoaded
        ? (settingsSkeletonVisible
          ? <SkeletonGrid count={2} variant="metric" label="Loading invoice settings" />
          : <p role="status" className="sr-only">Loading invoice settings</p>)
        : <form onSubmit={saveSettings} className="space-y-3 rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold">Business tax details</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="block text-sm">Legal business name
            <input required minLength={2} maxLength={200} className="workspace-input mt-1" value={settings.legal_name} onChange={event => setSettings(s => ({ ...s, legal_name: event.target.value }))}/>
          </label>
          <label className="block text-sm">GSTIN
            <input maxLength={15} className="workspace-input mt-1 uppercase" value={settings.gstin} onChange={event => setSettings(s => ({ ...s, gstin: event.target.value.toUpperCase() }))} placeholder="15-character GSTIN"/>
          </label>
          <label className="block text-sm md:col-span-2">Registered billing address
            <textarea required minLength={5} maxLength={1000} className="workspace-input mt-1 min-h-20" value={settings.billing_address} onChange={event => setSettings(s => ({ ...s, billing_address: event.target.value }))}/>
          </label>
          <label className="block text-sm">GST state code
            <input required pattern="[0-9]{2}" maxLength={2} inputMode="numeric" className="workspace-input mt-1" value={settings.state_code} onChange={event => setSettings(s => ({ ...s, state_code: event.target.value }))} placeholder="e.g. 08"/>
          </label>
          <label className="block text-sm">PIN code
            <input required pattern="[1-9][0-9]{5}" maxLength={6} inputMode="numeric" className="workspace-input mt-1" value={settings.postal_code} onChange={event => setSettings(s => ({ ...s, postal_code: event.target.value }))}/>
          </label>
          <label className="block text-sm">SAC code (required for Final Tax Invoice)
            <input pattern="99972[0-9]" maxLength={6} inputMode="numeric" className="workspace-input mt-1" value={settings.sac_code} onChange={event => setSettings(s => ({ ...s, sac_code: event.target.value }))} placeholder="e.g. 999721"/>
          </label>
          <label className="block text-sm">GST rate for eligible salon services
            <input type="number" min="5" max="5" step="0.01" readOnly aria-readonly="true" className="workspace-input mt-1" value="5"/>
          </label>
        </div>
        <p className="text-xs text-slate-600">This invoice flow covers eligible beauty and physical well-being services in SAC Group 99972 at 5% GST from 22 September 2025. The 5% entry is conditional on not claiming input tax credit. Intra-state supply is split into 2.5% CGST + 2.5% SGST; inter-state supply uses 5% IGST. Booking totals are GST-inclusive. Product sales and services outside Group 99972 are not covered by this invoice flow.</p>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={settings.tax_details_confirmed} onChange={event => setSettings(s => ({ ...s, tax_details_confirmed: event.target.checked }))} className="mt-1"/>
          <span><strong>I confirm this booking is an eligible service under SAC Group 99972, the mandatory 5% rate applies, and input tax credit is not claimed on inputs used for this supply. I have verified the GSTIN, registered address and customer place of supply.</strong><small className="block text-slate-500">This is the owner’s attestation, not an independent GST portal verification. Do not confirm until these conditions are checked for the actual supply.</small></span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked disabled className="mt-1"/>
          <span>Booking prices include GST (required by the current payment-ledger integration).</span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={settings.auto_issue_enabled} onChange={event => setSettings(s => ({ ...s, auto_issue_enabled: event.target.checked }))} className="mt-1"/>
          <span><strong>Auto-generate booking documents</strong><small className="block text-slate-500">Applies automatically to bookings created after you enable it: Proforma while unpaid, Final Tax Invoice after full payment and verified tax setup. Existing bookings require their own toggle. Queued documents are generated by the scheduled payment worker; email and WhatsApp remain manual.</small></span>
        </label>
        <button type="submit" disabled={busy === 'settings'} className="primary-action">{busy === 'settings' ? 'Saving…' : 'Save invoice settings'}</button>
      </form>}

      <div className="space-y-3">
        <h3 className="font-semibold">Booking document controls</h3>
        {!appointments.length && <p className="muted text-sm">Bookings will appear here when customers make reservations.</p>}
        {pageAppointments.map(booking => {
          const rows = documents[booking.id] || [];
          const proforma = rows.find(item => item.document_type === 'proforma');
          const finalInvoice = rows.find(item => item.document_type === 'tax_invoice');
          const isPaid = booking.payment_status === 'paid_full' || booking.paymentStatus === 'paid_full';
          const isCancelled = booking.status === 'cancelled';
          const recipient = recipientByBooking[booking.id] || defaultBookingRecipient(booking);
          return (
            <article key={booking.id} className="rounded-xl border border-slate-200 p-3 space-y-3">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <strong>{booking.clientName || 'Customer'}</strong>
                  <p className="text-xs text-slate-600">{booking.serviceName} · {booking.date} {booking.time}</p>
                  <p className="text-xs text-slate-600">Booking {booking.id.slice(0, 8)} · Total {money(Math.round(Number(booking.totalAmount ?? booking.servicePrice ?? 0) * 100))}</p>
                </div>
                <span className="text-xs font-semibold">{isPaid ? 'Fully paid' : 'Payment pending / partial'}</span>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={autoByBooking[booking.id] ?? false}
                  onChange={event => void toggleAuto(booking.id, event.target.checked)} disabled={busy === 'auto:' + booking.id}/>
                <span>Auto Invoice for this booking</span>
              </label>
              <details className="rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-semibold">Customer tax details · required for Final Tax Invoice</summary>
                <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void saveRecipient(booking, recipient); }}>
                  <fieldset disabled={!!finalInvoice || busy === 'recipient:' + booking.id} className="space-y-3">
                    <div className="grid gap-3 md:grid-cols-2">
                      <label className="block text-xs">Customer / recipient legal name
                        <input required minLength={2} maxLength={180} className="workspace-input mt-1" value={recipient.legal_name}
                          onChange={event => setRecipientByBooking(previous => ({ ...previous, [booking.id]: { ...recipient, legal_name: event.target.value } }))}/>
                      </label>
                      <label className="block text-xs">Customer GSTIN (optional for B2C)
                        <input maxLength={15} className="workspace-input mt-1 uppercase" placeholder="15-character GSTIN" value={recipient.gstin}
                          onChange={event => setRecipientByBooking(previous => ({ ...previous, [booking.id]: { ...recipient, gstin: event.target.value.toUpperCase() } }))}/>
                      </label>
                      <label className="block text-xs md:col-span-2">Customer service / billing address
                        <textarea required minLength={5} maxLength={500} className="workspace-input mt-1 min-h-16" value={recipient.address}
                          onChange={event => setRecipientByBooking(previous => ({ ...previous, [booking.id]: { ...recipient, address: event.target.value } }))}/>
                      </label>
                      <label className="block text-xs">Customer place-of-supply state code
                        <input required pattern="[0-9]{2}" maxLength={2} inputMode="numeric" className="workspace-input mt-1" placeholder="e.g. 08" value={recipient.state_code}
                          onChange={event => setRecipientByBooking(previous => ({ ...previous, [booking.id]: { ...recipient, state_code: event.target.value } }))}/>
                      </label>
                      <label className="block text-xs">Customer PIN code
                        <input required pattern="[1-9][0-9]{5}" maxLength={6} inputMode="numeric" className="workspace-input mt-1" value={recipient.postal_code}
                          onChange={event => setRecipientByBooking(previous => ({ ...previous, [booking.id]: { ...recipient, postal_code: event.target.value } }))}/>
                      </label>
                      <label className="block text-xs">Invoice email
                        <input type="email" maxLength={254} className="workspace-input mt-1" value={recipient.email}
                          onChange={event => setRecipientByBooking(previous => ({ ...previous, [booking.id]: { ...recipient, email: event.target.value } }))}/>
                      </label>
                      <label className="block text-xs">WhatsApp / phone
                        <input type="tel" maxLength={20} className="workspace-input mt-1" value={recipient.phone}
                          onChange={event => setRecipientByBooking(previous => ({ ...previous, [booking.id]: { ...recipient, phone: event.target.value } }))}/>
                      </label>
                    </div>
                    <p className="text-xs text-slate-600">Use the customer’s actual service location for place of supply; do not copy the salon state unless it is correct. GSTIN is optional for an unregistered/B2C customer.</p>
                    <button type="submit" className="secondary-action text-xs" disabled={busy === 'recipient:' + booking.id}>
                      {busy === 'recipient:' + booking.id ? 'Saving customer details…' : 'Save customer invoice details'}
                    </button>
                  </fieldset>
                  {finalInvoice && <p className="text-xs text-slate-500">Recipient details are locked because the Final Tax Invoice is immutable. Use a Credit Note for later adjustments.</p>}
                </form>
              </details>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="secondary-action text-xs" disabled={!!busy || isPaid || isCancelled || !!proforma || !issuanceEnabled}
                  onClick={() => void issue(booking.id, 'proforma')}>Generate Proforma / Estimate</button>
                <button type="button" className="primary-action text-xs" disabled={!!busy || !isPaid || isCancelled || !!finalInvoice || !issuanceEnabled}
                  onClick={() => void issue(booking.id, 'tax_invoice')}>Generate Final Tax Invoice</button>
                {!isPaid && <span className="self-center text-xs text-slate-500">Final Tax Invoice unlocks after full payment.</span>}
              </div>
              {finalInvoice && (processedRefunds[booking.id] || []).map(refund => {
                const reasonKey = booking.id + ':' + refund.provider_refund_id;
                const alreadyCredited = rows.some(item =>
                  item.document_type === 'credit_note' && item.refund_provider_id === refund.provider_refund_id
                );
                return (
                  <div key={refund.provider_refund_id} className="flex flex-wrap items-end gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                    <div className="min-w-0 flex-1 text-xs">
                      <strong>Processed refund · {money(Number(refund.amount_paise))}</strong>
                      <p className="text-slate-600">Refund reference {refund.provider_refund_id}</p>
                      {alreadyCredited && <p className="text-emerald-700">Credit Note already recorded for this refund.</p>}
                    </div>
                    {!alreadyCredited && <>
                      <label className="min-w-0 flex-1 text-xs">Credit note reason
                        <input maxLength={300} className="workspace-input mt-1" value={creditReasons[reasonKey] || ''}
                          onChange={event => setCreditReasons(previous => ({ ...previous, [reasonKey]: event.target.value }))}/>
                      </label>
                      <button type="button" className="secondary-action text-xs"
                        disabled={!!busy || !issuanceEnabled || (creditReasons[reasonKey] || '').trim().length < 3}
                        onClick={() => void issueCreditNote(booking.id, refund.provider_refund_id, creditReasons[reasonKey] || '')}>
                        Generate Credit Note
                      </button>
                    </>}
                    <p className="w-full text-xs text-slate-600">Only the matching processed payment-provider refund and original Final Tax Invoice are accepted.</p>
                  </div>
                );
              })}
              {!!rows.length && <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Invoice history</p>
                {rows.map(document => (
                  <div key={document.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div>
                      <strong>{document.document_type === 'tax_invoice' ? 'Final Tax Invoice' : document.document_type === 'credit_note' ? 'Credit Note' : 'Proforma / Estimate'}</strong>
                      <p className="text-xs text-slate-500">{document.document_number} · {money(Number(document.gross_paise))}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="text-xs underline" disabled={!!busy} onClick={() => void openDocument(booking.id, document, 'preview')}>Preview</button>
                      <button type="button" className="text-xs underline" disabled={!!busy} onClick={() => void openDocument(booking.id, document, 'download')}>Download PDF</button>
                      <button type="button" className="text-xs underline" disabled={!!busy} onClick={() => void openDocument(booking.id, document, 'share_whatsapp')}>WhatsApp</button>
                      <button type="button" className="text-xs underline" disabled={!!busy} onClick={() => void emailDocument(booking.id, document)}>Email</button>
                    </div>
                  </div>
                ))}
              </div>}
            </article>
          );
        })}
        {appointments.length > pageSize && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <p className="text-xs text-slate-500">Showing {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, appointments.length)} of {appointments.length} bookings</p>
            <div className="flex gap-2">
              <button type="button" className="secondary-action text-xs" disabled={currentPage === 0} onClick={() => setPage(value => Math.max(0, value - 1))}>Previous</button>
              <span className="self-center text-xs text-slate-500">Page {currentPage + 1} / {pageCount}</span>
              <button type="button" className="secondary-action text-xs" disabled={currentPage >= pageCount - 1} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}>Next</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
