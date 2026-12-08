import React, { useEffect, useRef, useState } from 'react';
import { Mail } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { AuthPage } from '../AuthPage';

const RESEND_WAIT = 60;

export function CustomerEmailSignIn({ initialAccountForm = null }: { initialAccountForm?: 'signin' | 'signup' | null }) {
  const [accountForm, setAccountForm] = useState(initialAccountForm);
  const [email, setEmail] = useState('');
  const [recipient, setRecipient] = useState('');
  const [code, setCode] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const lastSentTo = useRef('');
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!resendAt) return;
    const tick = () => setRemaining(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [resendAt]);

  useEffect(() => {
    if (recipient) input.current?.focus();
  }, [recipient]);

  async function send(address: string) {
    if (busy || !address) return;
    if (remaining && address === lastSentTo.current) {
      setRecipient(address);
      return;
    }
    setBusy(true);
    setError('');
    try {
      // Account creation keeps the existing customer registration and consent flow.
      const { error } = await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: false } });
      if (error) {
        if (error.status === 429) setError('Too many attempts. Wait a minute and try again.');
        else if (error.code === 'otp_disabled') setError('Email sign-in is unavailable. Use your password or create an account.');
        else setError('Could not send a code. Check your email address or create a customer account.');
        return;
      }
      setRecipient(address);
      setCode('');
      lastSentTo.current = address;
      setResendAt(Date.now() + RESEND_WAIT * 1000);
      setRemaining(RESEND_WAIT);
      input.current?.focus();
    } catch {
      setError('Could not reach Nexora. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (busy || code.length !== 6) return;
    setBusy(true);
    setError('');
    let signedIn = false;
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: recipient, token: code, type: 'email' });
      signedIn = Boolean(!error && data.session);
      if (!signedIn) setError(error?.status === 429
        ? 'Too many attempts. Wait a minute and try again.'
        : 'That code is invalid or expired. Try again or request a new code.');
      // Keep the form locked until the app restores the booking with the verified session.
    } catch {
      setError('Could not reach Nexora. Check your connection and try again.');
    } finally {
      if (!signedIn) setBusy(false);
    }
  }

  if (accountForm) return <div className="cr-email-signin">
    <AuthPage key={accountForm} compact customerMode initialMode={accountForm}/>
    <button type="button" className="cr-text-button" onClick={() => setAccountForm(null)}>Back to email code</button>
  </div>;

  return <div className="cr-email-signin">
    <Mail size={24} aria-hidden="true"/>
    <h3>{recipient ? 'Enter your email code' : 'Sign in with email'}</h3>
    <p>{recipient ? <>Check <strong>{recipient}</strong> for your 6-digit code.</> : 'Get a 6-digit code in Gmail or your usual email inbox.'}</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (recipient) void verify();
      else void send(email.trim().toLowerCase());
    }}>
      {recipient
        ? <label>6-digit code<input ref={input} value={code} disabled={busy} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" required /></label>
        : <label>Email address<input type="email" value={email} disabled={busy} onChange={event => setEmail(event.target.value)} autoComplete="email" placeholder="you@gmail.com" maxLength={254} required /></label>}
      {error && <p role="alert" className="cr-email-error">{error}</p>}
      <button className="cr-primary cr-wide" disabled={busy || (recipient ? code.length !== 6 : !email.trim())}>
        {busy ? 'Please wait…' : recipient ? 'Verify and continue' : 'Send email code'}
      </button>
    </form>
    {recipient ? <div className="cr-email-actions">
      <button type="button" className="cr-text-button" disabled={busy} onClick={() => {
        setRecipient('');
        setCode('');
        setError('');
      }}>Change email</button>
      <button type="button" className="cr-text-button" disabled={busy || remaining > 0} onClick={() => void send(recipient)}>{remaining ? `Resend in ${remaining}s` : 'Resend code'}</button>
    </div> : <div className="cr-email-actions">
      <button type="button" className="cr-text-button" disabled={busy} onClick={() => setAccountForm('signup')}>Create account</button>
      <button type="button" className="cr-text-button" disabled={busy} onClick={() => setAccountForm('signin')}>Use password</button>
    </div>}
  </div>;
}
