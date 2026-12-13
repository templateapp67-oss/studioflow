import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CircleHelp, X } from 'lucide-react';
import type { BillingInterval, PricingPlan } from '../../../lib/nexoraPricing';
import { formatNexoraMoney as money } from '../ui';
import { RecurringPlanPreview } from './RecurringPlanPreview';

export function SelectionDialog({
  plan,
  interval = 'annual',
  onClose,
}: {
  plan: PricingPlan | null;
  interval?: BillingInterval;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!plan) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [plan, onClose]);

  return (
    <AnimatePresence>
      {plan && (
        <motion.div
          className="np-dialog-backdrop"
          role="presentation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : .18 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.section
            className="np-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="np-dialog-title"
            aria-describedby="np-recurring-title pricing-setup-note"
            initial={{ y: 18, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 12, opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : .18 }}
          >
            <button ref={closeRef} className="np-dialog-close" aria-label="Close plan summary" onClick={onClose}>
              <X size={20} />
            </button>
            <span className="np-section-kicker">PLAN SELECTION · NOT A PURCHASE</span>
            <h2 id="np-dialog-title">{plan.name} plan selected</h2>
            <div className="np-summary-row">
              <span>{interval === 'annual' ? 'Annual subscription · billed once per year' : 'Monthly subscription price'}</span>
              <b>₹{money(interval === 'annual' ? plan.annualTotal : plan.monthlyPrice ?? 0)} / {interval === 'annual' ? 'year' : 'month'}</b>
            </div>
            <p className="np-summary-detail">
              {interval === 'annual' ? `Equivalent to ₹${money(plan.annualMonthlyEquivalent)} per month, not an instalment. ` : ''}
              Price includes GST.
            </p>
            <RecurringPlanPreview plan={plan} interval={interval} />
            <div className="np-setup-alert" id="pricing-setup-note">
              <CircleHelp size={19} />
              <p>
                <b>No subscription payment is taken here.</b><br />
                Recurring checkout requires approved mandate policies, verified Razorpay Test Mode plan mappings, and a configured server-backed consent flow.
                This preview does not collect consent, create a mandate, or activate a paid plan. Existing one-time Orders remain a separate option.
                Salon booking deposits are a separate customer-facing payment flow.
              </p>
            </div>
            <button className="np-dialog-done" onClick={onClose}>Got it</button>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
