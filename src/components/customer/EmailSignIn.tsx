import React, { useEffect, useRef, useState } from 'react';
import { Mail, Phone } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { normalizeCustomerPhone } from '../../lib/customerPhoneIdentity';
import { normalizeCustomerLoginIdentifier, type CustomerLoginIdentifier } from '../../lib/customerIdentity';
import { AuthPage } from '../AuthPage';

const RESEND_WAIT = 60;

export function CustomerEmailSignIn({
  initialAccountForm = null,
  onAuthenticated,
}: {
  initialAccountForm?: 'signin' | 'signup' | null;
  onAuthenticated?: () => void;
}) {
  const [accountForm, setAccountForm] = useState(initialAccountForm);
  const [method, setMethod] = useState<'email' | 'phone'>('email');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [recipient, setRecipient] = useState('');
  const [recipientKind, setRecipientKind] = useState<CustomerLoginIdentifier['kind']>('email');
  const [code, setCode] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const lastSentTo = useRef('');
  const [remaining, setRemaining] = useState(0);

  const [phone, setPhone] = useState('');
  const [phoneName, setPhoneName] = useState('');
  const [phoneSignup, setPhoneSignup] = useState(false);
  const [phoneRecipient, setPhoneRecipient] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [phoneResendAt, setPhoneResendAt] = useState(0);
  const lastPhoneSentTo = useRef('');
  const [phoneRemaining, setPhoneRemaining] = useState(0);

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
    if (!phoneResendAt) return;
    const tick = () => setPhoneRemaining(Math.max(0, Math.ceil((phoneResendAt - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [phoneResendAt]);

  useEffect(() => {
    if (recipient || phoneRecipient) input.current?.focus();
  }, [recipient, phoneRecipient]);

  async function reuseCurrentSession() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data.session?.user?.id) {
      onAuthenticated?.();
      return true;
    }
    return false;
  }

  async function sendEmailCode(address: string) {
    if (busy || !address) return;
    if (remaining && address === lastSentTo.current) {
      setRecipient(address);
  async function send(rawIdentifier: string) {
    if (busy || !rawIdentifier.trim()) return;

    let normalized: CustomerLoginIdentifier;
    try {
      normalized = normalizeCustomerLoginIdentifier(rawIdentifier);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Enter a valid email address or phone number.');
      return;
    }

    const requestKey = normalized.kind + ':' + normalized.value;
    if (remaining && requestKey === lastSentTo.current) {
      setRecipient(normalized.value);
      setRecipientKind(normalized.kind);
      return;
    }

    setBusy(true);
    setError('');
    try {
      if (await reuseCurrentSession()) return;
      // Email OTP is sign-in only. Account creation remains on the explicit
      // registration form and can never be triggered by an accidental typo.
      const { error } = await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: false } });
      if (error) {
        if (error.status === 429) setError('Too many attempts. Wait a minute and try again.');
        else if (error.code === 'otp_disabled') setError('Email sign-in is unavailable. Use your password or create an account.');
        else setError('Could not send a code. Check your email address or create a customer account.');
      // The Customer App is session-first. A valid shared session must win
      // over another OTP request, including when a modal was opened in a race.
      const current = await supabase.auth.getSession();
      if (current.error) throw current.error;
      if (current.data.session?.user?.id) {
        onAuthenticated?.();
        return;
      }

      // Both routes are sign-in only. Legacy contact numbers cannot create an
      // Auth user or select another customer's account without verified linking.
      const response = normalized.kind === 'email'
        ? await supabase.auth.signInWithOtp({
            email: normalized.value,
            options: { shouldCreateUser: false },
          })
        : await supabase.auth.signInWithOtp({
            phone: normalized.value,
            options: { shouldCreateUser: false },
          });

      if (response.error) {
        if (response.error.status === 429) {
          setError('Too many attempts. Wait a minute and try again.');
        } else if (normalized.kind === 'phone') {
          setError('Phone sign-in is unavailable for this number. Sign in with your existing email once, then verify the phone under Profile → Edit Profile. This step never creates a new account.');
        } else if (response.error.code === 'otp_disabled') {
          setError('Email sign-in is unavailable. Use your password or create an account.');
        } else {
          setError('Could not send a code. Check the address or use your existing account sign-in method.');
        }
        return;
      }

      setRecipient(normalized.value);
      setRecipientKind(normalized.kind);
      setCode('');
      lastSentTo.current = requestKey;
      setResendAt(Date.now() + RESEND_WAIT * 1000);
      setRemaining(RESEND_WAIT);
      input.current?.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not reach Nexora. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyEmailCode() {
    if (busy || code.length !== 6) return;
    setBusy(true);
    setError('');
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: recipient, token: code, type: 'email' });
      if (error) throw error;
      if (!data.session?.user?.id) throw new Error('That code is invalid or expired, or the sign-in session could not be established. Try again or request a new code.');
      onAuthenticated?.();
    } catch (error) {
      const status = (error as { status?: number })?.status;
      setError(status === 429
        ? 'Too many attempts. Wait a minute and try again.'
        : error instanceof Error ? error.message : 'That code is invalid or expired. Try again or request a new code.');
      const current = await supabase.auth.getSession();
      if (current.error) throw current.error;
      if (current.data.session?.user?.id) {
        signedIn = true;
        onAuthenticated?.();
        return;
      }

      const result = recipientKind === 'email'
        ? await supabase.auth.verifyOtp({ email: recipient, token: code, type: 'email' })
        : await supabase.auth.verifyOtp({ phone: recipient, token: code, type: 'sms' });

      signedIn = Boolean(!result.error && result.data.session?.user?.id);
      if (!signedIn) {
        setError(result.error?.status === 429
          ? 'Too many attempts. Wait a minute and try again.'
          : 'That code is invalid or expired. Try again or request a new code.');
      } else {
        onAuthenticated?.();
      }
      // Keep the form locked after success until the shared app session takes over.
    } catch {
      setError('Could not verify the code. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function sendPhoneCode(createUser: boolean) {
    if (busy) return;
    setError('');
    const normalized = normalizeCustomerPhone(phone);
    if (!normalized) {
      setError('Enter a valid Indian mobile number (10 digits) or an international number in +country-code format.');
      return;
    }
    // Return to the already-open verification step when the customer chose
    // Change number and then re-entered the same number during its cooldown.
    if (phoneRemaining > 0 && normalized === lastPhoneSentTo.current) {
      setPhoneRecipient(normalized);
      setPhoneCode('');
      setError('Enter the latest code already sent to this number.');
      return;
    }
    setBusy(true);
    try {
      if (await reuseCurrentSession()) return;
      if (createUser && phoneName.trim().length < 2) throw new Error('Enter your full name to create a new customer account.');

      const { error } = await supabase.auth.signInWithOtp({
        phone: normalized,
        options: {
          shouldCreateUser: createUser,
          ...(createUser ? { data: { full_name: phoneName.trim(), role: 'customer', source: 'studioflow' } } : {}),
        },
      });
      if (error) {
        const detail = error.message || '';
        if (error.status === 429) throw new Error('Too many attempts. Wait a minute and try again.');
        if (/phone.*disabled|sms.*disabled|provider|sms/i.test(detail)) {
          throw new Error('Phone sign-in is not configured yet. The Supabase project must enable Phone Auth and an SMS provider.');
        }
        if (/database error|already.*account|already.*associated|duplicate|unique/i.test(detail)) {
          throw new Error('This phone may already be saved on an existing account. Sign in with that account’s email first, then verify this phone in Profile → Edit Profile. We will not create a second account for an existing contact.');
        }
        throw new Error(createUser
          ? 'Could not create a phone account. Use the original account’s email if this number was previously saved in Nexora.'
          : 'No verified phone sign-in was found for this number, or SMS delivery is unavailable. Sign in with your email first, then verify the phone in Profile → Edit Profile.');
      }

      setPhoneRecipient(normalized);
      setPhoneCode('');
      setPhoneSignup(createUser);
      lastPhoneSentTo.current = normalized;
      setPhoneResendAt(Date.now() + RESEND_WAIT * 1000);
      setPhoneRemaining(RESEND_WAIT);
      input.current?.focus();
      setError(createUser
        ? 'Enter the SMS code to finish creating your customer account. If this number already belongs to an account, verification will sign you into that same account.'
        : 'If this number is already verified on a Nexora account, the sign-in code has been sent.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not send a code. Check your number and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyPhoneCode() {
    if (busy || phoneCode.length !== 6 || !phoneRecipient) return;
    setBusy(true);
    setError('');
    try {
      const { data, error } = await supabase.auth.verifyOtp({ phone: phoneRecipient, token: phoneCode, type: 'sms' });
      if (error) throw error;
      if (!data.session?.user?.id) throw new Error('The SMS code was accepted but no account session was returned. Please sign in again.');
      onAuthenticated?.();
    } catch (error) {
      const status = (error as { status?: number })?.status;
      setError(status === 429
        ? 'Too many attempts. Wait a minute and try again.'
        : error instanceof Error ? error.message : 'That code is invalid or expired. Try again or request a new code.');
    } finally {
      setBusy(false);
    }
  }

  if (accountForm) return <div className="cr-email-signin">
    <AuthPage key={accountForm} compact customerMode initialMode={accountForm}/>
    <button type="button" className="cr-text-button" onClick={() => setAccountForm(null)}>Back to email or phone code</button>
  </div>;

  if (method === 'phone') return <div className="cr-email-signin">
    <Phone size={24} aria-hidden="true"/>
    <h3>{phoneRecipient ? 'Verify your phone code' : phoneSignup ? 'Create a customer account' : 'Sign in with phone'}</h3>
    <p>{phoneRecipient
      ? <>Enter the latest six-digit SMS code sent to <strong>{phoneRecipient}</strong>.</>
      : 'Use a phone number that has been verified on your Nexora account. A saved WhatsApp number alone is not a sign-in credential.'}</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (phoneRecipient) void verifyPhoneCode();
      else void sendPhoneCode(phoneSignup);
    }}>
      {!phoneRecipient && <>
        {phoneSignup && <label>Full name<input value={phoneName} disabled={busy} onChange={event => setPhoneName(event.target.value)} autoComplete="name" maxLength={150} minLength={2} required /></label>}
        <label>Mobile number<input type="tel" value={phone} disabled={busy} onChange={event => setPhone(event.target.value)} autoComplete="tel" inputMode="tel" placeholder="+91 98765 43210" maxLength={20} required /></label>
      </>}
      {phoneRecipient && <label>6-digit code<input ref={input} value={phoneCode} disabled={busy} onChange={event => setPhoneCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" required /></label>}
      {error && <p role="alert" className="cr-email-error">{error}</p>}
      <button className="cr-primary cr-wide" disabled={busy || (phoneRecipient ? phoneCode.length !== 6 : !phone.trim() || phoneSignup && phoneName.trim().length < 2)}>
        {busy ? 'Please wait…' : phoneRecipient ? 'Verify and continue' : phoneSignup ? 'Send sign-up code' : 'Send sign-in code'}
      </button>
    </form>
    {phoneRecipient ? <div className="cr-email-actions">
      <button type="button" className="cr-text-button" disabled={busy} onClick={() => {
        setPhoneRecipient('');
        setPhoneCode('');
        setError('');
      }}>Change number</button>
      <button type="button" className="cr-text-button" disabled={busy || phoneRemaining > 0} onClick={() => void sendPhoneCode(phoneSignup)}>{phoneRemaining ? `Resend in ${phoneRemaining}s` : 'Resend code'}</button>
    </div> : <div className="cr-email-actions">
      {!phoneSignup
        ? <button type="button" className="cr-text-button" disabled={busy} onClick={() => { setPhoneSignup(true); setError(''); }}>Create account with phone</button>
        : <button type="button" className="cr-text-button" disabled={busy} onClick={() => { setPhoneSignup(false); setError(''); }}>Back to phone sign-in</button>}
      <button type="button" className="cr-text-button" disabled={busy} onClick={() => { setMethod('email'); setPhoneSignup(false); setPhoneRecipient(''); setPhoneCode(''); setError(''); }}>Use email instead</button>
    </div>}
  </div>;
  const recipientLabel = recipientKind === 'phone' ? 'phone' : 'email';

  return <div className="cr-email-signin">
    <Mail size={24} aria-hidden="true"/>
    <h3>{recipient ? 'Enter your verification code' : 'Sign in to your customer account'}</h3>
    <p>{recipient
      ? <>Check <strong>{recipient}</strong> for your 6-digit {recipientLabel} code.</>
      : 'Use the email or verified phone number already linked to your Nexora account.'}</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (recipient) void verifyEmailCode();
      else void sendEmailCode(email.trim().toLowerCase());
      if (recipient) void verify();
      else void send(identifier);
    }}>
      {recipient
        ? <label>6-digit code<input ref={input} value={code} disabled={busy} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" required /></label>
        : <label>Email or phone number<input type="text" value={identifier} disabled={busy} onChange={event => setIdentifier(event.target.value)} autoComplete="username" placeholder="you@gmail.com or +91 98765 43210" maxLength={254} required /></label>}
      {error && <p role="alert" className="cr-email-error">{error}</p>}
      <button className="cr-primary cr-wide" disabled={busy || (recipient ? code.length !== 6 : !identifier.trim())}>
        {busy ? 'Please wait…' : recipient ? 'Verify and continue' : 'Send sign-in code'}
      </button>
    </form>
    {recipient ? <div className="cr-email-actions">
      <button type="button" className="cr-text-button" disabled={busy} onClick={() => {
        setRecipient('');
        setCode('');
        setError('');
      }}>Change email</button>
      <button type="button" className="cr-text-button" disabled={busy || remaining > 0} onClick={() => void sendEmailCode(recipient)}>{remaining ? `Resend in ${remaining}s` : 'Resend code'}</button>
      }}>Change email or phone</button>
      <button type="button" className="cr-text-button" disabled={busy || remaining > 0} onClick={() => void send(recipient)}>{remaining ? `Resend in ${remaining}s` : 'Resend code'}</button>
    </div> : <div className="cr-email-actions">
      <button type="button" className="cr-text-button" disabled={busy} onClick={() => setAccountForm('signup')}>Create account</button>
      <button type="button" className="cr-text-button" disabled={busy} onClick={() => setAccountForm('signin')}>Use password</button>
      <button type="button" className="cr-text-button" disabled={busy} onClick={() => { setMethod('phone'); setError(''); }}>Sign in with phone</button>
    </div>}
  </div>;
}
