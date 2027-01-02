import { PRICING_COMPARISON_ROWS } from './nexoraComparisonMatrix';

/**
 * Public-facing descriptions and plan access for NEXORA AI capabilities.
 * Plan access is derived from the approved public comparison matrix.
 * Voice Booking is intentionally kept separate because the public plan matrix
 * does not publish a plan-by-plan entitlement for that supported flow.
 */
const planNames = ['Free Forever', 'Lite', 'Grow', 'Standard', 'Premium'] as const;

function publicPlanAccess(title: string): string {
  const row = PRICING_COMPARISON_ROWS.find(([label]) => label === title);
  if (!row) return 'No approved plan-by-plan entitlement row is published.';
  return row.slice(1).flatMap((access, index) =>
    access == null ? [] : [planNames[index] + ': ' + access]).join(' · ') ||
    'No plan access is published.';
}

export const NEXORA_AI_TOOLS = [
  {
    id: 'ai-offer-creator',
    title: 'AI Offer Creator',
    category: 'Salon marketing',
    description: 'Use AI-assisted copy tools in Promo Studio to draft and refine salon offers and promotional messages. Review service prices, discount conditions and expiry details before publishing.',
    planAccess: publicPlanAccess('AI Offer Creator'),
    href: '/pricing#comparison',
  },
  {
    id: 'ai-poster-creator',
    title: 'AI Poster Creator',
    category: 'Salon marketing',
    description: 'Prepare visual promotional artwork for salon campaigns. Review the generated image, offer wording, salon details and final creative before you export or share it.',
    planAccess: publicPlanAccess('AI Poster Creator'),
    href: '/pricing#comparison',
  },
  {
    id: 'ai-business-assistant',
    title: 'AI Business Assistant',
    category: 'Owner workspace',
    description: 'The approved plan comparison lists AI Business Assistant. A separate business-assistant workflow is not independently verified; confirm its availability and scope for your workspace before relying on it.',
    planAccess: publicPlanAccess('AI Business Assistant'),
    href: '/pricing#comparison',
  },
  {
    id: 'ai-voice-booking',
    title: 'AI Voice Booking',
    category: 'Customer booking',
    description: 'Customers can speak to the NEXORA AI Voice Assistant for booking guidance. They complete service, date, time and any required verification on the official booking screen; the voice assistant does not reserve an appointment by itself.',
    planAccess: 'Supported voice flow; no plan-by-plan entitlement row is published.',
    href: '/salon-os#ai-voice-booking',
  },
] as const;

export const NEXORA_AI_TOOL_ACCURACY_NOTE =
  'AI access follows the published plan comparison. AI-generated offers and posters must be reviewed before use. Voice assistance is guidance only: the appointment is confirmed only after the connected booking system successfully creates it and returns the result.';
