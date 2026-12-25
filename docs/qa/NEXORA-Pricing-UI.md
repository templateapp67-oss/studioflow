# Nexora pricing UI

## Overview

The Pricing page helps salon owners understand subscription terms, compare plans, request a walkthrough and review the selected subscription before payment. The visual system also covers the walkthrough dialog on SalonOS. The owner workspace uses its existing information and payment rules.

## Tokens and foundations

`nexoraCommerceTokens.css` owns the theme. Spacing follows the four-pixel grid, with fluid section spacing and fixed accessible control sizes. Each surface uses local Poppins.

| Surface | Colours | Typography | Spacing, shape and elevation |
| --- | --- | --- | --- |
| Pricing hero and note | `night`, `night-raised`, `white`, `on-night-muted`, `lavender`, `line-night` | `text-title`, `leading-title`, `track-title`, `weight-heavy`, `text-body` | `section`, `space-3` through `space-7`, `radius-card`, `shadow-card` |
| Billing toggle, plan cards and buttons | `primary`, `link`, `white`, `surface-soft`, `night`, `night-raised`, `ink`, `muted`, `lavender`, `line`, `success`, `success-bg` | `text-body`, `text-card`, `text-price`, `text-small` | `space-1`, `space-3`, `space-5`, `space-6`, `space-7`, `control-size`, `radius-pill`, `radius-card`, `radius-control`, `shadow-card`, `shadow-raised`, `shadow-cta` |
| Navigation and existing help panel | `white`, `ink`, `night`, `link`, `line`, `surface-soft`, `primary` | Inherits the page or header size | `radius-card`, `radius-control`, `shadow-card`, `shadow-raised` |
| Walkthrough dialog | `scrim`, `white`, `ink`, `ink-soft`, `line`, `muted`, `primary`, `link`, `field-border`, `surface-soft`, `lavender`, `warm-bg`, `warm-ink`, `error`, `success-bg`, `success` | `text-card`, `text-body`, `text-label`, `text-small`, `leading-tight`, `leading-body` | `space-1` through `space-6`, `control-size`, `dialog-width`, `radius-control`, `radius-card`, `radius-pill`, `shadow-raised`, `shadow-cta`, `layer-dialog` |
| Billing details and order summary | `surface-soft`, `line`, `ink`, `muted`, `link`, `white`, `night-raised` | `text-card`, `text-small`, `weight-heavy` | `space-2`, `space-4` through `space-6`, `order-width`, `control-size`, `radius-control`, `radius-card` |

Interactive controls use `focus`, `ring`, `stroke` and `motion`. Reduced-motion preferences suppress themed transitions.

## Anatomy and variants

| Component | Parts and variants | Responsive layout |
| --- | --- | --- |
| Pricing | Hero, billing note, Monthly/Yearly buttons, standard and recommended plans, active or locked plan state | Four plan columns at desktop, two at tablet and one at narrow widths. The billing note stacks under the hero introduction. |
| Navigation and support | Existing Nexora header, Explore disclosure, compact menu and Contact Nexora panel | The shared header chooses compact mode based on available width. The help panel remains within the viewport. |
| Walkthrough | Title, description, labeled details, consent, status and submit. The success view replaces the form with confirmation and Done. | The dialog scrolls within the viewport. The phone and city fields stack on narrow screens. |
| Checkout | Existing profile fields and Save action, order amount, gateway action and checkout status | Billing details and order summary sit side by side on desktop and stack in reading order on narrow screens. |

## States and interactions

| State | Expected behaviour |
| --- | --- |
| Default | Show the configured billing period, labels, existing plan terms and the matching checkout price. |
| Hover and active | Change the control surface or shadow without moving the layout. Pressed billing options keep their selected state. |
| Focus | Show a visible offset ring. Tab follows document order, Enter or Space activates native controls, and disclosure controls collapse with Escape. |
| Disabled and loading | Unavailable checkout actions stay disabled. Checking, saving or submitting text explains the transient state through the existing billing and lead logic. |
| Error | Keep entered details and expose validation or retry feedback. Payment failures continue to use the existing checkout notice. |
| Empty | An unopened dialog has no focusable fields. A missing billing profile shows the existing save-before-payment instruction. |
| Success | The walkthrough reports success only on confirmed submission and focuses Done. Closing returns to the opening control. Subscription confirmation remains driven by the existing verified receipt flow. |

## Accessibility

The billing interval is a named group with `aria-pressed` native buttons. Dialog labels and descriptions identify the modal. Focus starts in the name field, cycles within the open dialog, moves to Done on success and returns on close. Use real labels for form fields and preserve status and alert regions. Check text contrast against the actual surface, the visibility of the focus ring, and touch and keyboard operation at 320 px and desktop widths.

## Content guidelines

Keep plan names, partner terms, disclosures and prices attached to the existing Nexora data. Use sentence case, keep control labels short, and let long totals and support references wrap. Use full INR amounts and identify the billing period beside the total.

## Anti-patterns

- A mock amount beside the Pay button can misstate the charge. Use the selected Nexora plan total in both the summary and the gateway action.
- A CTA covering the entire plan card can make pricing text hard to select and create nested controls. Keep the paid action as one labeled button.
- Fixed card heights and clipped dialog text can obscure required terms. Let cards grow and the dialog scroll.
- A success state based on a client click can falsely confirm a lead or payment. Keep the existing confirmation rules.

### QA checklist

- [ ] Verify one billing-period control, four paid plan cards and the selected plan’s total.
- [ ] Verify the billing fields, save action and payment action remain in reading order.
- [ ] Verify the walkthrough with pointer, keyboard, error, retry and confirmed success.
- [ ] Verify empty profile and unavailable payment states with local fixtures.
- [ ] Verify at 320 px, tablet and desktop, including reduced motion and visible focus.
- [ ] Verify that payment, subscription, consent and partner calculations still pass their existing checks.
