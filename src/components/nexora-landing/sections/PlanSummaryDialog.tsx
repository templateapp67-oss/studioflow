import { useEffect, useRef } from 'react';
import { CircleHelp, X } from 'lucide-react';
import { PLAN_PRICE_PAISE, type BillingInterval, type PricingPlan } from '../../../lib/nexoraPricing';
import { formatNexoraMoney as formatMoney } from '../../nexora-pricing/ui';

/** A plan-selection summary only. This dialog never charges or activates a subscription. */
export function PlanSummaryDialog({
  plan,
  interval,
  onClose,
  onContinue,
}: {
  plan: PricingPlan | null;
  interval: BillingInterval;
  onClose: () => void;
  onContinue: () => void;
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
  const yearly = interval === 'annual';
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
          <span>{yearly ? 'Yearly plan' : 'Monthly plan'} · GST inclusive</span>
          <b>₹{formatMoney(PLAN_PRICE_PAISE[plan.id][interval] / 100)} / {yearly ? 'year' : 'month'}</b>
        </div>
        {yearly && <p className="sl-dialog__detail">Billed once per year. ₹{formatMoney(plan.annualMonthlyEquivalent)}/mo equivalent.</p>}
        <div className="sl-dialog__alert">
          <CircleHelp size={18} aria-hidden="true" />
          <p id="sl-dialog-checkout-note">Review your billing details before paying. Selecting a plan does not charge or activate a subscription.</p>
        </div>
        <button type="button" className="sl-btn sl-btn--primary sl-dialog__done" onClick={onContinue}>Continue to checkout</button>
        <button type="button" className="sl-btn sl-btn--secondary" onClick={onClose}>Back to plans</button>
      </section>
    </div>
  );
}
