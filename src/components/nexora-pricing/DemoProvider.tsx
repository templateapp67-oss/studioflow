import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { NEXORA_PRIVACY_NOTICE_VERSION, submitLandingLead } from '../../lib/nexoraLandingData';
import { trackNexoraFunnel } from '../../lib/nexoraFunnelTracking';
import {
  createLeadIdempotencyKey,
  isLeadSubmissionSuccess,
  isLeadTooFast,
  shouldFallbackLead,
  postLeadToServerRoute,
} from '../../lib/nexoraLeadSubmission';
import { TurnstileWidget, turnstileConfigured } from '../TurnstileWidget';
import { AsyncActionButton } from '../loaders/NexoraLoaders';
import { DemoDialogContext } from './demoDialogContext';
import './nexoraCommerceDemo.css';

export { useDemoDialog, useOptionalDemoDialog } from './demoDialogContext';


type DemoLead = { name: string; email: string; salonName: string; phone: string; city: string; consent: boolean; website: string };
const initialLead: DemoLead = { name: '', email: '', salonName: '', phone: '', city: '', consent: false, website: '' };

export function DemoProvider({ children, appearance }: { children: ReactNode; appearance?: 'commerce' }) {
  const [open, setOpen] = useState(false);
  const [lead, setLead] = useState(initialLead);
  const [submitting, setSubmitting] = useState(false);
  const submitInFlightRef = useRef(false);
  const [submissionError, setSubmissionError] = useState(false);
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const nameId = useId();
  const emailId = useId();
  const salonId = useId();
  const phoneId = useId();
  const cityId = useId();
  const consentId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // Stable per submission so a retry collapses onto the same stored lead.
  const idempotencyKeyRef = useRef<string>(createLeadIdempotencyKey());
  const formStartedAt = useRef(0);
  const turnstileTokenRef = useRef('');

  const openDemo = useCallback(() => {
    trackNexoraFunnel('cta_click', { cta_id: 'request_product_walkthrough', destination: 'walkthrough_enquiry' });
    trackNexoraFunnel('form_start', { form_id: 'product_walkthrough', form_type: 'enquiry' });
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setLead(initialLead);
    setMessage('');
    setSubmissionError(false);
    setSubmitted(false);
    idempotencyKeyRef.current = createLeadIdempotencyKey();
    formStartedAt.current = Date.now();
    setOpen(true);
  }, []);
  const closeDemo = useCallback(() => {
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
      if (!dialog?.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, closeDemo]);

  useEffect(() => {
    if (open && submitted) doneRef.current?.focus();
  }, [open, submitted]);

  /**
   * Sends the enquiry to the `submit-landing-lead` Edge Function. The browser
   * never writes to the leads table itself — it only calls the public
   * submission endpoint. If that call cannot be made (offline, blocked
   * origin, function outage) the same-origin server route is used, which
   * forwards to the very same Edge Function. Success is only reported after a
   * real `{ ok: true }` answer; the form keeps the visitor's input on failure.
   */
  const submitLead = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || submitInFlightRef.current) return;
    if (isLeadTooFast(formStartedAt.current)) {
      trackNexoraFunnel('form_validation_error', { form_id: 'product_walkthrough', field_id: 'form_timing' });
      setSubmissionError(true);
      setMessage('Please wait a moment, then try again.');
      return;
    }
    if (turnstileConfigured && !turnstileTokenRef.current) {
      trackNexoraFunnel('form_validation_error', { form_id: 'product_walkthrough', field_id: 'human_verification' });
      setSubmissionError(true);
      setMessage('Please complete the human verification, then try again.');
      return;
    }
    const turnstileToken = turnstileTokenRef.current;
    turnstileTokenRef.current = ''; // single-use: never replayed by a later manual retry
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('nexora-turnstile-reset'));
    submitInFlightRef.current = true;
    setSubmitting(true);
    setSubmissionError(false);
    setMessage('');
    trackNexoraFunnel('form_submission', { form_id: 'product_walkthrough', form_type: 'enquiry' });
    const pagePath = typeof window === 'undefined' ? '/salon-os' : window.location.pathname;
    const successMessage =
      'Your demo request has been received. Nexora will contact you using the details you provided.';
    const idempotencyKey = idempotencyKeyRef.current;
    try {
      await submitLandingLead({
        lead_type: 'demo_request',
        full_name: lead.name.trim(),
        business_name: lead.salonName.trim(),
        email: lead.email.trim().toLowerCase(),
        phone: lead.phone.trim() || undefined,
        city: lead.city.trim() || undefined,
        preferred_contact: lead.phone.trim() ? 'phone' : 'email',
        page_path: pagePath,
        consent_given: true,
        privacy_notice_version: NEXORA_PRIVACY_NOTICE_VERSION,
        website: lead.website,
        idempotency_key: idempotencyKey,
        form_elapsed_ms: Math.max(0, Date.now() - formStartedAt.current),
        turnstile_token: turnstileToken || undefined,
      });
      trackNexoraFunnel('form_completion', { form_id: 'product_walkthrough', form_type: 'enquiry', completion_state: 'accepted' });
      setSubmitted(true);
      setMessage(successMessage);
    } catch (primaryError) {
      if (!shouldFallbackLead(primaryError)) {
        trackNexoraFunnel('form_error', { form_id: 'product_walkthrough', error_category: 'submission_rejected_or_unavailable' });
        setSubmissionError(true);
        setMessage(primaryError instanceof Error ? primaryError.message : 'We could not send your request. Please try again later.');
        return;
      }
      // The Edge Function could not be reached. The same-origin server route
      // forwards to the very same lead service; its answer is validated with
      // the shared contract, so an HTML or empty response can never be shown
      // as a successful request.
      let outcome;
      try {
        outcome = await postLeadToServerRoute('/api/nexora-demo-lead', {
          ...lead,
          pagePath,
          idempotencyKey,
          formElapsedMs: Math.max(0, Date.now() - formStartedAt.current),
          turnstileToken: turnstileToken || undefined,
        });
      } catch (fallbackError) {
        setSubmissionError(true);
        setMessage(fallbackError instanceof Error ? fallbackError.message : 'The request could not be confirmed. Please retry.');
        return;
      }
      if (!isLeadSubmissionSuccess(outcome)) {
        trackNexoraFunnel('form_error', { form_id: 'product_walkthrough', error_category: 'fallback_submission_failed' });
        const reason =
          outcome.error ||
          (primaryError instanceof Error && primaryError.message
            ? primaryError.message
            : 'We could not send your request. No request was confirmed. Please try again later.');
        setSubmissionError(true);
        setMessage(reason);
      } else {
        setSubmitted(true);
        setMessage(successMessage);
      }
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return <DemoDialogContext.Provider value={{ openDemo }}>
    {children}
    {open && <div className={appearance === 'commerce' ? 'np-demo-backdrop nx-commerce-demo' : 'np-demo-backdrop'} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !submitting) closeDemo(); }}>
      <section id="nexora-demo-dialog" className="np-demo-dialog" role="dialog" aria-modal="true" aria-labelledby="nexora-demo-title" aria-describedby="nexora-demo-description">
        <button className="np-demo-close" type="button" aria-label="Close demo request" disabled={submitting} onClick={closeDemo}><X size={20}/></button>
        {!submitted ? <>
          {appearance !== 'commerce' && <span className="np-section-kicker">NEXORA SALONOS</span>}
          <h2 id="nexora-demo-title">Request a Product Walkthrough</h2>
          <p id="nexora-demo-description">Tell us about your salon and the workflows you want to explore. Our team will contact you using the details you provide to arrange a walkthrough.</p>
          <form className="np-demo-form" onSubmit={submitLead}
            onInvalidCapture={event => trackNexoraFunnel('form_validation_error', {
              form_id: 'product_walkthrough',
              field_id: (event.target as HTMLInputElement).id || 'unknown',
            })}>
            <label htmlFor={nameId}>Your name<input ref={nameRef} id={nameId} autoComplete="name" maxLength={100} required value={lead.name} onChange={event => setLead({ ...lead, name: event.target.value })}/></label>
            <label htmlFor={emailId}>Work email<input id={emailId} type="email" autoComplete="email" maxLength={254} required value={lead.email} onChange={event => setLead({ ...lead, email: event.target.value })}/></label>
            <label htmlFor={salonId}>Salon or business name<input id={salonId} autoComplete="organization" maxLength={120} required value={lead.salonName} onChange={event => setLead({ ...lead, salonName: event.target.value })}/></label>
            <div className="np-demo-form-row"><label htmlFor={phoneId}>Phone <span>(optional)</span><input id={phoneId} type="tel" autoComplete="tel" inputMode="tel" maxLength={20} value={lead.phone} onChange={event => setLead({ ...lead, phone: event.target.value })}/></label><label htmlFor={cityId}>City <span>(optional)</span><input id={cityId} autoComplete="address-level2" maxLength={80} value={lead.city} onChange={event => setLead({ ...lead, city: event.target.value })}/></label></div>
            <label className="np-demo-honeypot" aria-hidden="true">Leave this field empty<input name="website" tabIndex={-1} autoComplete="off" value={lead.website} onChange={event => setLead({ ...lead, website: event.target.value })}/></label>
            <label className="np-demo-consent" htmlFor={consentId}><input id={consentId} type="checkbox" required checked={lead.consent} onChange={event => setLead({ ...lead, consent: event.target.checked })}/><span>I agree that Nexora may use these details to respond to my demo request.</span></label>
            <TurnstileWidget onToken={token => { turnstileTokenRef.current = token; }} />
            {message && <p className="np-demo-message" role={submissionError ? 'alert' : 'status'}>{message}</p>}
            <AsyncActionButton className="np-demo-submit" type="submit"
              status={submitting ? 'loading' : submissionError ? 'error' : 'idle'}
              loadingLabel="Sending request…"
              disabled={submitting}>
              Send Walkthrough Request
            </AsyncActionButton>
            <small className="np-demo-privacy">Your details are sent to Nexora through the secure submission endpoint and stored in the private Nexora lead register. No API keys or CRM credentials are exposed in the browser. <a href="/privacy">Read the privacy notice</a>. Submitting this form does not select a paid plan or start a subscription.</small>
          </form>
        </> : <div className="np-demo-success"><span aria-hidden="true">✓</span><h2 id="nexora-demo-title">Request received</h2><p id="nexora-demo-description" role="status">{message}</p><button className="np-demo-submit" type="button" ref={doneRef} onClick={closeDemo}>Done</button></div>}
      </section>
    </div>}
  </DemoDialogContext.Provider>;
}
