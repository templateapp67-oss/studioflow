import React, { useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { message } from './model';

export function CustomerEmailIdentityVerification({
  session,
  onVerified,
}: {
  session: Session;
  onVerified: () => void | Promise<void>;
}) {
  const currentEmail = session.user.email || '';
  const [editing, setEditing] = useState(!currentEmail);
  const [email, setEmail] = useState(currentEmail);
  const [pendingEmail, setPendingEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function sendCode(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFeedback('');
    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setFeedback('Enter a valid email address.');
      return;
    }
    if (normalized === currentEmail.trim().toLowerCase()) {
      setFeedback('This email address is already attached to this account.');
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ email: normalized });
      if (error) throw error;
      setPendingEmail(normalized);
      setCode('');
      setFeedback(`A verification code was requested for ${normalized}. This email will be linked only after you verify the code.`);
    } catch (error) {
      const detail = message(error);
      setFeedback(/already|duplicate|unique|registered/i.test(detail)
        ? 'This email is already owned by another Nexora account. Sign in to that original account; two accounts will not be merged automatically.'
        : detail || 'Could not request email verification. Check the address and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    if (busy || code.length !== 6 || !pendingEmail) return;
    setBusy(true);
    setFeedback('');
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: pendingEmail,
        token: code,
        type: 'email_change',
      });
      if (error) throw error;
      if (!data.user?.id || data.user.id !== session.user.id) {
        throw new Error('Email verification did not return the same account. Sign in again before continuing.');
      }
      setPendingEmail('');
      setCode('');
      setEmail(pendingEmail);
      setEditing(false);
      setFeedback('Your email is verified and linked to this existing account. Your phone, bookings and loyalty balance are unchanged.');
      await onVerified();
    } catch (error) {
      setFeedback(message(error) || 'That code is invalid or expired. Request a new code and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="cr-panel cr-form" aria-labelledby="customer-email-identity-title">
      <h2 id="customer-email-identity-title">Email sign-in</h2>
      {!editing && currentEmail ? (
        <>
          <p role="status">Email on this account: <strong>{currentEmail}</strong></p>
          <button type="button" className="cr-outline" disabled={busy} onClick={() => {
            setEmail(currentEmail);
            setEditing(true);
            setFeedback('');
          }}>Change email</button>
        </>
      ) : pendingEmail ? (
        <form onSubmit={verifyCode} className="cr-form">
          <p className="cr-muted">Enter the six-digit verification code sent to <strong>{pendingEmail}</strong>.</p>
          <label htmlFor="customer-email-identity-code">Verification code
            <input id="customer-email-identity-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} disabled={busy} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required />
          </label>
          {feedback && <p role="status">{feedback}</p>}
          <div className="cr-row">
            <button type="button" className="cr-outline" disabled={busy} onClick={() => {
              setPendingEmail('');
              setCode('');
              setFeedback('');
            }}>Change email</button>
            <button className="cr-primary" disabled={busy || code.length !== 6}>{busy ? 'Verifying…' : 'Verify and link email'}</button>
          </div>
        </form>
      ) : (
        <form onSubmit={sendCode} className="cr-form">
          <p className="cr-muted">Link an email to this existing account so you can sign in by email or verified phone without creating a second account.</p>
          <label htmlFor="customer-email-identity-input">Email address
            <input id="customer-email-identity-input" type="email" autoComplete="email" maxLength={254} value={email} disabled={busy} onChange={event => setEmail(event.target.value)} required />
          </label>
          {feedback && <p role="alert">{feedback}</p>}
          <div className="cr-row">
            {currentEmail && <button type="button" className="cr-outline" disabled={busy} onClick={() => {
              setEditing(false);
              setEmail(currentEmail);
              setFeedback('');
            }}>Cancel</button>}
            <button className="cr-primary" disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Send verification code'}</button>
          </div>
        </form>
      )}
      {feedback && !pendingEmail && !editing && <p role="status">{feedback}</p>}
      <p className="cr-muted">The email is not linked until Supabase verifies ownership. An email already owned by another account cannot be attached automatically.</p>
    </section>
  );
}
