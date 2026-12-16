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
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function sendConfirmation(event: FormEvent) {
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
      const { error } = await supabase.auth.updateUser(
        { email: normalized },
        { emailRedirectTo: `${window.location.origin}/customer-app?tab=profile` },
      );
      if (error) throw error;
      setPendingEmail(normalized);
      setFeedback(`A secure confirmation link was sent for ${normalized}. Open the link from this browser to finish linking it to your existing account. Depending on your Auth security settings, Supabase may also require confirmation at your current email address.`);
    } catch (error) {
      const detail = message(error);
      setFeedback(/already|duplicate|unique|registered/i.test(detail)
        ? 'This email is already owned by another Nexora account. Sign in to that original account; two accounts will not be merged automatically.'
        : detail || 'Could not request email verification. Check the address and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function checkConfirmation() {
    if (busy || !pendingEmail) return;
    setBusy(true);
    setFeedback('');
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error) throw error;
      if (data.user?.id !== session.user.id) {
        throw new Error('Your authenticated account changed. Sign in to the original account before linking this email.');
      }
      if (data.user.email?.trim().toLowerCase() !== pendingEmail) {
        setFeedback('Email confirmation is still pending. Open the latest confirmation link from your inbox, then check again.');
        return;
      }
      setEmail(pendingEmail);
      setPendingEmail('');
      setEditing(false);
      setFeedback('Your email is verified and linked to this existing account. Your phone, bookings and loyalty balance are unchanged.');
      await onVerified();
    } catch (error) {
      setFeedback(message(error) || 'Could not check email status. Open the confirmation link and try again.');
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
        <div className="cr-form">
          <p className="cr-muted">Waiting for secure email confirmation at <strong>{pendingEmail}</strong>.</p>
          {feedback && <p role="status">{feedback}</p>}
          <div className="cr-row">
            <button type="button" className="cr-outline" disabled={busy} onClick={() => {
              setPendingEmail('');
              setFeedback('');
            }}>Change email</button>
            <button type="button" className="cr-primary" disabled={busy} onClick={() => void checkConfirmation()}>{busy ? 'Checking…' : 'I confirmed — check status'}</button>
          </div>
        </div>
      ) : (
        <form onSubmit={sendConfirmation} className="cr-form">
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
            <button className="cr-primary" disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Send confirmation link'}</button>
          </div>
        </form>
      )}
      {feedback && !pendingEmail && !editing && <p role="status">{feedback}</p>}
      <p className="cr-muted">The email is not linked until Supabase confirms ownership. An email already owned by another account cannot be attached automatically.</p>
    </section>
  );
}
