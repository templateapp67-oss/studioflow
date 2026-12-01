import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { NEXORA_PRIVACY_NOTICE_VERSION } from '../../lib/nexoraPrivacyNotice';
import { trackNexoraFunnel } from '../../lib/nexoraFunnelTracking';
import {
  createLeadIdempotencyKey,
  isLeadTooFast,
  postLeadToServerRoute,
} from '../../lib/nexoraLeadSubmission';
import { TurnstileWidget, turnstileConfigured } from '../TurnstileWidget';
import { DemoDialogContext } from './demoDialogContext';

export { useDemoDialog, useOptionalDemoDialog } from './demoDialogContext';


type DemoLead = { name: string; email: string; salonName: string; phone: string; city: string; consent: boolean; website: string };
const initialLead: DemoLead = { name: '', email: '', salonName: '', phone: '', city: '', consent: false, website: '' };

export function DemoProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [lead, setLead] = useState(initialLead);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const nameId = useId();
  const emailId = useId();
  const salonId = useId();
  const phoneId = useId();
  const cityId = useId();
  const consentId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // Stable per submission so a retry collapses onto the same stored lead.
  const idempotencyKeyRef = useRef<string>(createLeadIdempotencyKey());
  const formStartedAt = useRef(0);
  const turnstileTokenRef = useRef('');
  const submitLockRef = useRef(false);

  const openDemo = useCallback(() => {
    trackNexoraFunnel('cta_click', { cta_id: 'request_product_walkthrough', destination: 'walkthrough_enquiry' });
    trackNexoraFunnel('form_start', { form_id: 'product_walkthrough', form_type: 'enquiry' });
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setLead(initialLead);
    setMessage('');
    setSubmitted(false);
    turnstileTokenRef.current = '';
    submitLockRef.current = false;
    idempotencyKeyRef.current = createLeadIdempotencyKey();
    formStartedAt.current = Date.now();
    setOpen(true);
  }, []);
  const closeDemo = useCallback(() => {
    turnstileTokenRef.current = '';
    setOpen(false);
    window.requestAnimationFrame(() => returnFocusRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!open) return;
    nameRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeDemo();
      if (event.key !== 'Tab') return;
      const dialog = document.getElementById('nexora-demo-dialog');
      const focusable = dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), a[href]');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, closeDemo]);

  /**
   * One trusted submission path: the same-origin server validates the request,
   * verifies Turnstile through the Edge Function, persists it, and requires CRM
   * delivery before returning { ok: true }. The browser never calls CRM or the
   * Edge Function directly and never treats a partial write as completion.
   */
  const submitLead = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current || submitting) return;
    if (isLeadTooFast(formStartedAt.current)) {
      trackNexoraFunnel('form_validation_error', { form_id: 'product_walkthrough', field_id: 'form_timing' });
      setMessage('Please wait a moment, then try again.');
      return;
    }
    if (!turnstileConfigured) {
      trackNexoraFunnel('form_error', { form_id: 'product_walkthrough', error_category: 'submission_rejected_or_unavailable' });
      setMessage('Walkthrough requests are temporarily unavailable because human verification is not configured. Please contact Nexora support or try again later.');
      return;
    }
    if (!turnstileTokenRef.current) {
      trackNexoraFunnel('form_validation_error', { form_id: 'product_walkthrough', field_id: 'human_verification' });
      setMessage('Please complete the human verification, then try again.');
      return;
    }

    submitLockRef.current = true;
    const turnstileToken = turnstileTokenRef.current;
    turnstileTokenRef.current = ''; // single-use: a retry must solve a new challenge
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('nexora-turnstile-reset'));
    }
    setSubmitting(true);
    setMessage('');
    trackNexoraFunnel('form_submission', { form_id: 'product_walkthrough', form_type: 'enquiry' });

    const pagePath = typeof window === 'undefined' ? '/salon-os' : window.location.pathname;
    const successMessage = 'Your demo request has been received and delivered to the Nexora team. We will contact you using the details you provided.';
    try {
      const outcome = await postLeadToServerRoute('/api/nexora-demo-lead', {
        ...lead,
        pagePath,
        idempotencyKey: idempotencyKeyRef.current,
        formElapsedMs: Math.max(0, Date.now() - formStartedAt.current),
        turnstileToken,
      });
      if (!outcome.ok) {
        trackNexoraFunnel('form_error', { form_id: 'product_walkthrough', error_category: 'submission_rejected_or_unavailable' });
        setMessage(outcome.error || 'We could not confirm delivery of your request. Please retry.');
        return;
      }
      trackNexoraFunnel('form_completion', { form_id: 'product_walkthrough', form_type: 'enquiry', completion_state: 'accepted' });
      setSubmitted(true);
      setMessage(successMessage);
    } catch {
      trackNexoraFunnel('form_error', { form_id: 'product_walkthrough', error_category: 'submission_rejected_or_unavailable' });
      setMessage('We could not confirm delivery of your request. Your details are still in this form. Please try again.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  return <DemoDialogContext.Provider value={{ openDemo }}>
    {children}
    {open && <div className="np-demo-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !submitting) closeDemo(); }}>
      <section id="nexora-demo-dialog" className="np-demo-dialog" role="dialog" aria-modal="true" aria-labelledby="nexora-demo-title" aria-describedby="nexora-demo-description">
        <button className="np-demo-close" type="button" aria-label="Close demo request" disabled={submitting} onClick={closeDemo}><X size={20}/></button>
        {!submitted ? <>
          <span className="np-section-kicker">NEXORA SALONOS</span>
          <h2 id="nexora-demo-title">Request a Product Walkthrough</h2>
          <p id="nexora-demo-description">Tell us about your salon and the workflows you want to explore. Our team will contact you using the details you provide to arrange a walkthrough.</p>
          <form className="np-demo-form" onSubmit={submitLead}
            onInvalidCapture={event => {
              const target = event.target as HTMLInputElement;
              const fieldId = target.type === 'email' ? 'email'
                : target.type === 'tel' ? 'phone'
                : target.type === 'checkbox' ? 'consent'
                : target.autocomplete === 'organization' ? 'salon_name'
                : target.name === 'website' ? 'unknown' : 'name';
              trackNexoraFunnel('form_validation_error', { form_id: 'product_walkthrough', field_id: fieldId });
            }}>
            <label htmlFor={nameId}>Your name<input ref={nameRef} id={nameId} autoComplete="name" maxLength={100} required value={lead.name} onChange={event => setLead({ ...lead, name: event.target.value })}/></label>
            <label htmlFor={emailId}>Work email<input id={emailId} type="email" autoComplete="email" maxLength={254} required value={lead.email} onChange={event => setLead({ ...lead, email: event.target.value })}/></label>
            <label htmlFor={salonId}>Salon or business name<input id={salonId} autoComplete="organization" maxLength={120} required value={lead.salonName} onChange={event => setLead({ ...lead, salonName: event.target.value })}/></label>
            <div className="np-demo-form-row"><label htmlFor={phoneId}>Phone <span>(optional)</span><input id={phoneId} type="tel" autoComplete="tel" inputMode="tel" maxLength={20} value={lead.phone} onChange={event => setLead({ ...lead, phone: event.target.value })}/></label><label htmlFor={cityId}>City <span>(optional)</span><input id={cityId} autoComplete="address-level2" maxLength={80} value={lead.city} onChange={event => setLead({ ...lead, city: event.target.value })}/></label></div>
            <label className="np-demo-honeypot" aria-hidden="true">Leave this field empty<input name="website" tabIndex={-1} autoComplete="off" value={lead.website} onChange={event => setLead({ ...lead, website: event.target.value })}/></label>
            <label className="np-demo-consent" htmlFor={consentId}><input id={consentId} type="checkbox" required checked={lead.consent} onChange={event => setLead({ ...lead, consent: event.target.checked })}/><span>I agree that Nexora may use these details to respond to my demo request.</span></label>
            <TurnstileWidget onToken={token => { turnstileTokenRef.current = token; }} />
            {message && <p className="np-demo-message" role="status">{message}</p>}
            <button className="np-demo-submit" type="submit" disabled={submitting}>{submitting ? 'Sending request…' : 'Send Walkthrough Request'}</button>
            <small className="np-demo-privacy">Your details are sent to Nexora through the secure submission endpoint and stored in the private Nexora lead register. No API keys or CRM credentials are exposed in the browser. <a href="/privacy">Read the privacy notice</a>. Submitting this form does not select a paid plan or start a subscription.</small>
          </form>
        </> : <div className="np-demo-success"><span aria-hidden="true">✓</span><h2 id="nexora-demo-title">Request received</h2><p id="nexora-demo-description" role="status">{message}</p><button className="np-demo-submit" type="button" onClick={closeDemo}>Done</button></div>}
      </section>
    </div>}
  </DemoDialogContext.Provider>;
}
