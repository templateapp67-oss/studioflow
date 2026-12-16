import React, { useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { normalizeCustomerPhone } from '../../lib/customerPhoneIdentity';
import { message } from './model';

export function CustomerPhoneIdentityVerification({
  session,
  initialPhone,
  onVerified,
}: {
  session: Session;
  initialPhone?: string;
  onVerified: () => void | Promise<void>;
}) {
  const verifiedPhone = session.user.phone_confirmed_at ? session.user.phone || '' : '';
  const [phone, setPhone] = useState(verifiedPhone || initialPhone || '');
  const [pendingPhone, setPendingPhone] = useState('');
  const [code, setCode] = useState('');
  const [editing, setEditing] = useState(!verifiedPhone);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function sendCode(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFeedback('');
    const normalized = normalizeCustomerPhone(phone);
    if (!normalized) {
      setFeedback('Enter a valid mobile number. Use 10 Indian digits or a complete international +country-code number.');
      return;
    }
    if (normalized === verifiedPhone) {
      setFeedback('This phone number is already verified for sign-in.');
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ phone: normalized });
      if (error) throw error;
      setPendingPhone(normalized);
      setCode('');
      setFeedback(`A verification code was requested for ${normalized}. Enter the latest SMS code to link this number to your existing account.`);
    } catch (error) {
      const detail = message(error);
      setFeedback(/already|duplicate|unique|registered/i.test(detail)
        ? 'This number is already linked to another account or conflicts with an existing saved contact. Sign in to the account that owns it; do not create another account.'
        : detail || 'Could not send a verification code. Check that phone authentication and an SMS provider are enabled.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    if (busy || code.length !== 6 || !pendingPhone) return;
    setBusy(true);
    setFeedback('');
    try {
      const { error } = await supabase.auth.verifyOtp({
        phone: pendingPhone,
        token: code,
        type: 'phone_change',
      });
      if (error) throw error;
      setPendingPhone('');
      setCode('');
      setEditing(false);
      setPhone(pendingPhone);
      setFeedback('Your phone number is verified and linked to this account for future sign-in.');
      await onVerified();
    } catch (error) {
      setFeedback(message(error) || 'That code is invalid or expired. Request a new code and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="cr-panel cr-form" aria-labelledby="customer-phone-identity-title">
      <h2 id="customer-phone-identity-title">Phone sign-in</h2>
      {verifiedPhone && !editing ? (
        <>
          <p role="status">Verified sign-in phone: <strong>{verifiedPhone}</strong></p>
          <p className="cr-muted">This verified number belongs to the same account as your email, bookings and loyalty balance.</p>
          <button type="button" className="cr-outline" disabled={busy} onClick={() => {
            setPhone('');
            setEditing(true);
            setFeedback('');
          }}>Change verified phone</button>
        </>
      ) : pendingPhone ? (
        <form onSubmit={verifyCode} className="cr-form">
          <p className="cr-muted">Enter the six-digit SMS code sent to <strong>{pendingPhone}</strong>.</p>
          <label htmlFor="customer-phone-identity-code">Verification code
            <input id="customer-phone-identity-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} disabled={busy} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required />
          </label>
          {feedback && <p role="status">{feedback}</p>}
          <div className="cr-row">
            <button type="button" className="cr-outline" disabled={busy} onClick={() => {
              setPendingPhone('');
              setCode('');
              setFeedback('');
            }}>Change number</button>
            <button className="cr-primary" disabled={busy || code.length !== 6}>{busy ? 'Verifying…' : 'Verify and link phone'}</button>
          </div>
        </form>
      ) : (
        <form onSubmit={sendCode} className="cr-form">
          <p className="cr-muted">Verify a phone number to enable OTP sign-in to this existing account. Merely saving a WhatsApp/contact number does not make it a verified login identity.</p>
          <label htmlFor="customer-phone-identity-input">Mobile number
            <input id="customer-phone-identity-input" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={phone} disabled={busy} onChange={event => setPhone(event.target.value)} placeholder="+91 98765 43210" required />
          </label>
          {feedback && <p role="alert">{feedback}</p>}
          <div className="cr-row">
            {verifiedPhone && <button type="button" className="cr-outline" disabled={busy} onClick={() => {
              setEditing(false);
              setPhone(verifiedPhone);
              setFeedback('');
            }}>Cancel</button>}
            <button className="cr-primary" disabled={busy || !phone.trim()}>{busy ? 'Sending…' : 'Send verification code'}</button>
          </div>
        </form>
      )}
      {feedback && !pendingPhone && verifiedPhone && <p role="status">{feedback}</p>}
      <p className="cr-muted">SMS delivery requires phone authentication and a configured SMS provider in the Supabase project.</p>
    </section>
  );
}
