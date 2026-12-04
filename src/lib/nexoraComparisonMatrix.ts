type Access = 'Included' | 'Basic' | 'Limited' | 'Advanced' | 'Add-on' | 'Unlimited' | number | null;
type ComparisonRow = readonly [feature: string, free: Access, lite: Access, grow: Access, standard: Access, premium: Access];

const included = 'Included';
const basic = 'Basic';
const limited = 'Limited';
const advanced = 'Advanced';

export const PRICING_COMPARISON_ROWS: readonly ComparisonRow[] = [
  ['Marketplace Listing', included, included, included, included, included],
  ['Business Profile', included, included, included, included, included],
  ['White-Label Website', null, included, included, included, included],
  ['16 Template Choices', null, included, included, included, included],
  ['Appointment Booking', limited, included, included, included, included],
  ['Staff Limit', 1, 4, 8, 15, 'Unlimited'],
  ['Customer CRM', basic, basic, included, advanced, advanced],
  ['Customer Reviews', included, included, included, included, included],
  ['POS & GST Billing', null, basic, included, included, included],
  ['Inventory', null, null, included, included, included],
  ['Staff Attendance', null, null, included, included, included],
  ['Payroll & Commission', null, null, basic, included, included],
  ['Memberships & Packages', null, null, included, included, included],
  ['Coupons & Offers', null, basic, included, included, included],
  ['WhatsApp Reminders', null, null, basic, included, included],
  ['WhatsApp API', null, null, null, included, included],
  ['AI Offer Creator', null, null, limited, included, included],
  ['AI Poster Creator', null, null, limited, included, included],
  ['AI Business Assistant', null, null, null, included, advanced],
  ['Customer Retention', null, null, basic, included, advanced],
  ['Business Analytics', null, basic, included, advanced, advanced],
  ['Custom Domain Connection', null, null, included, included, included],
  ['Multi-Staff Services', null, null, null, included, included],
  ['Multi-Branch Management', null, null, null, 'Add-on', included],
  ['Security & Data Protection', included, included, included, included, included],
  ['Advanced Security Reports', null, null, null, included, included],
  ['Priority Support', null, null, null, included, included],
];
