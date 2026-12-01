import { useEffect, useRef } from 'react';
import { CircleHelp, X } from 'lucide-react';
import type { PricingPlan } from '../../../lib/nexoraPricing';

const formatMoney = (amount: number) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(amount);

/** A plan-selection summary only. This dialog never charges or activates a subscription. */
export function PlanSummaryDialog({
  plan,
  onClose,
}: {
  plan: PricingPlan | null;
  interval?: 'annual';
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!plan) return;
    const activeElement = document.activeElement;
    previousFocusRef.current = activeElement instanceof HTMLElement ? activeElement : null;
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getAttribute('aria-hidden') !== 'true');
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const focused = document.activeElement;
      if (!dialog.contains(focused)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && focused === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && focused === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const previousFocus = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [plan]);

  if (!plan) return null;
  return (
    <div className="sl-dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section ref={dialogRef} className="sl-dialog" role="dialog" aria-modal="true"
        aria-labelledby="sl-dialog-title" aria-describedby="sl-dialog-checkout-note" tabIndex={-1}>
        <button ref={closeRef} type="button" className="sl-dialog__close" aria-label="Close plan summary" onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
        <span className="sl-dialog__kicker">PLAN SELECTION · NOT A PURCHASE</span>
        <h2 id="sl-dialog-title">{plan.name} plan selected</h2>
        <div className="sl-dialog__row">
          <span>Annual subscription · billed once per year</span>
          <b>₹{formatMoney(plan.annualTotal)} / year</b>
        </div>
        <p className="sl-dialog__detail">
          Equivalent to ₹{formatMoney(plan.annualMonthlyEquivalent)} per month. This is an annual-price equivalent,
          not a monthly instalment. The displayed annual total includes GST.
        </p>
        <div className="sl-dialog__alert">
          <CircleHelp size={18} aria-hidden="true" />
          <p id="sl-dialog-checkout-note">
            <b>No subscription payment is taken here.</b><br />
            Your selection is saved for reference only. This page does not charge your payment method or activate a
            paid plan. Monthly billing and online subscription checkout are not available. Razorpay is currently used only
            for salon customer booking deposits, not NEXORA subscription payments. Cancellation, renewal, expiry,
            refund, trial availability and setup-fee terms remain unconfirmed; obtain complete written terms before
            making any separate payment.
          </p>
        </div>
        <button type="button" className="sl-btn sl-btn--primary sl-dialog__done" onClick={onClose}>Got it</button>
      </section>
    </div>
  );
}
