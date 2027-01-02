/**
 * Public Android app enquiry offers from the Rogentara / NEXORA About page.
 *
 * These are separate product enquiry prices, not SalonOS subscription fees.
 * The exact deliverables, licence, deployment, maintenance and support scope
 * must be confirmed in the written offer before purchase.
 */
export const NEXORA_ANDROID_APP_OFFERS = [
  {
    id: 'ready-made-android-app',
    title: 'Ready-made Android app',
    pricePaise: 2_500_000,
    description: 'For salon owners who want a branded app with service categories, service information and an appointment-booking interface.',
    action: 'Enquire about the Android app',
    message: 'Hi Rogentara Technologies, I would like a demo and purchase details for the ₹25,000 Android Salon Booking App.',
  },
  {
    id: 'android-studio-source-code',
    title: 'Android Studio source code',
    pricePaise: 2_000_000,
    description: 'For developers, freelancers and agencies who want an Android Studio project to adapt for a client or their own beauty business.',
    action: 'Enquire about source code',
    message: 'Hi Rogentara Technologies, I would like the scope and licensing details for the ₹20,000 Android Studio salon app source code.',
  },
] as const;

export const NEXORA_ANDROID_APP_OFFER_DISCLOSURE =
  'These are separate app-development enquiry prices, not NEXORA SalonOS subscription prices. These are enquiry-only offers. Exact deliverables, source-code licence, branding/customisation, Play Store publishing, maintenance, updates, support and any additional charges must be agreed in an individual written quotation before purchase; none of those services or rights is automatically included.';
