import React, { useState } from 'react';
import { Phone, ShieldCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { bookingMobileValid } from '../../lib/platformPayments';

type Props = {
  name: string;
  phone: string;
  onNameChange: (value: string) => void;
  onPhoneChange: (value: string) => void;
};

/**
 * Passwordless customer verification for the booking journey.
 * The browser only receives a Supabase Auth session after the SMS OTP succeeds;
 * the existing authenticated booking RPC and RLS policies remain authoritative.
 */
export function CustomerPhoneOtp({ name, phone, onNameChange, onPhoneChange }: Props) {
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const digits = phone.replace(/\D/g, '');
  const mobile = digits.length >= 10 ? digits.slice(-10) : digits;
  const e164 = mobile.length === 10 ? '+91' + mobile : '';

  function changePhone(value: string) {
    const nextDigits = value.replace(/\D/g, '');
    onPhoneChange(nextDigits.length > 10 ? nextDigits.slice(-10) : nextDigits);
    setSentTo('');
    setCode('');
    setError('');
    setNotice('');
  }

  async function sendCode() {
    setError('');
    setNotice('');
    if (name.trim().length < 2) {
      setError('Enter your name to continue.');
      return;
    }
    if (!bookingMobileValid(phone) || !e164) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    setBusy(true);
    try {
      const { error: sendError } = await supabase.auth.signInWithOtp({
        phone: e164,
        options: { shouldCreateUser: true, data: { full_name: name.trim() } },
      });
      if (sendError) throw sendError;
      setSentTo(e164);
      setCode('');
      setNotice('Verification code sent by SMS.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not send the SMS code.';
      setError(/phone.*not enabled|sms.*not configured|provider/i.test(message)
        ? 'Mobile OTP is not configured for this project yet. Enable a Supabase phone provider to accept guest bookings.'
        : message || 'Could not send the SMS code. Check the number and retry.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode() {
    if (!sentTo || code.length !== 6 || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        phone: sentTo,
        token: code,
        type: 'sms',
      });
      if (verifyError) throw verifyError;
      if (!data.session) throw new Error('The mobile number could not be verified. Request a new code.');
      setNotice('Mobile verified. Your booking is ready to confirm.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That code is invalid or expired. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="cr-phone-otp" aria-label="Customer details and mobile verification">
      <div className="cr-phone-otp-heading">
        <span><Phone size={17} /></span>
        <div>
          <strong>Your details</strong>
          <small>Only your name and mobile number are needed.</small>
        </div>
      </div>
      <label>
        Full name
        <input
          required
          minLength={2}
          maxLength={150}
          autoComplete="name"
          value={name}
          disabled={busy}
          onChange={event => onNameChange(event.target.value)}
          placeholder="Your name"
        />
      </label>
      <label>
        Mobile number
        <div className="cr-phone-otp-number">
          <span>+91</span>
          <input
            required
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            maxLength={15}
            value={mobile}
            disabled={busy}
            onChange={event => changePhone(event.target.value)}
            placeholder="10-digit mobile number"
          />
        </div>
      </label>
      {sentTo ? (
        <>
          <p className="cr-phone-otp-hint">Enter the 6-digit code sent to {sentTo}.</p>
          <label>
            Verification code
            <input
              value={code}
              onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              disabled={busy}
              placeholder="••••••"
            />
          </label>
          <div className="cr-phone-otp-actions">
            <button type="button" className="cr-outline" disabled={busy} onClick={() => { setSentTo(''); setCode(''); setNotice(''); setError(''); }}>
              Change number
            </button>
            <button type="button" className="cr-outline" disabled={busy} onClick={() => void sendCode()}>
              Resend code
            </button>
            <button type="button" className="cr-primary" disabled={busy || code.length !== 6} onClick={() => void verifyCode()}>
              {busy ? 'Verifying…' : 'Verify mobile'}
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="cr-primary cr-wide" disabled={busy} onClick={() => void sendCode()}>
          {busy ? 'Sending code…' : 'Send verification code'}
        </button>
      )}
      {notice && <p className="cr-phone-otp-success" role="status"><ShieldCheck size={14} />{notice}</p>}
      {error && <p className="cr-phone-otp-error" role="alert">{error}</p>}
      <p className="cr-phone-otp-privacy">No password or long registration form required. Your booking is saved only after verification.</p>
    </section>
  );
}
