# Staff Commission & Payroll

## Scope

The Staff Commission & Payroll owner module adds commission rules, a product-sale commission register, monthly incentive targets, salary settings, monthly payroll generation, approval, external-payment recording and CSV payslips.

It reuses the existing `staff`, `staff_payroll_records`, `staff_payroll_commissions`, `staff_payout_runs` and `staff_payout_items` tables. The migration is additive; it does not fabricate or backfill historical sales or payroll.

## Commission calculation

- Eligible salon services come from completed appointments in `public.bookings` (staff ID assigned directly) and `public.studioflow_bookings` (booking stylist ID mapped to a payroll staff member).
- Cancelled, pending and uncompleted appointments are excluded.
- A salon owner must link each booking stylist identifier to a staff record before that stylist's completed appointments can be paid as commission. Payroll generation surfaces unmapped bookings, and the server refuses approval until all completed sales can be attributed to active staff.
- Service and product rules can be global or staff-specific, and can optionally target a service/product. Monthly minimum and maximum sales values define the matching slab. The highest applicable slab is used for all eligible sales in that slab's item scope; rates are not progressive marginal tiers.
- When no custom slab matches, the staff member's existing commission percentage/rate is used.
- Product commission is calculated on the product sale value after the recorded discount.
- For each selected metric (service, product or combined sales), the highest achieved active monthly incentive target pays once. Different metrics are evaluated independently.
- Money is rounded to two decimal places by PostgreSQL numeric arithmetic.

## Payroll workflow

1. Set the monthly base salary, allowance and fallback commission rate for each staff member.
2. Configure service/product commission slabs and optional monthly sales targets.
3. Record completed product sales with the responsible staff member.
4. Map booking stylist IDs to payroll staff.
5. Generate or refresh a full-calendar-month draft. Drafts are idempotently regenerated; approved or paid periods are locked.
6. Review per-sale commission lines, adjust other deductions / advance recovery through the owner-checked adjustment RPC, and export payslips.
7. Approve the draft. After making transfers outside NEXORA, record the bank/UPI batch reference to mark it paid.

The module records payment status and references; it does not initiate bank or UPI transfers. Salary settings and payroll deductions use explicit owner-checked RPCs; payroll records are only directly readable to authenticated users and are not browser-updatable.

## Important boundaries

- The product register is a separate commission ledger. It does **not** deduct stock from `studioflow_branch_inventory`, and sales are entered in this module rather than imported from an inventory/POS checkout. Inventory-aware POS / stock reconciliation requires a separate integration.
- Existing staff attendance and leave records are not automatically converted into salary proration or deductions. Apply the salon's approved attendance/leave policy through draft payroll adjustments; no attendance penalty is inferred by the system.
- This feature calculates salon salary, commission and incentives. It does not file statutory payroll returns or calculate PF, ESI, TDS or gratuity.
- Branch-level commission overrides and payment-provider disbursements are not included.
- Salon-level row-level security and explicit owner checks protect rules, mappings, products, sales and payroll operations.
- Historical booking or product sales are not auto-imported. Only new completed sales, and existing completed bookings that can be safely mapped, qualify.

## Deployment

The migration is committed for review in the feature PR. Do not apply it to production until CI, SQL review and the owner-approved release process have passed.
