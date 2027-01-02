import {NEXORA_AI_TOOLS} from './nexoraAiTools';
import {NEXORA_ABOUT_FAQS} from './nexoraAboutFaqs';
import {NEXORA_TEMPLATE_META,nexoraTemplatePagePath} from './nexoraTemplateCatalogue';
import {NEXORA_WEBSITE_FAQ_ENTRIES} from './nexoraWebsiteFaqs';
import {PRICING_PLANS, FEATURE_CATEGORIES, PUBLISHED_COMPARISON_FEATURE_IDS, ENTRY_PLANS, TRIAL_POLICY} from './nexoraPricing';

const pages=[
  ['SalonOS features','/salon-os','salon management inventory staff appointment POS bill booking CRM'],
  ['Plans and pricing','/pricing#pricing','free forever standard trial monthly annual'],
  ['Compare plan features','/pricing#comparison','entitlements whatsapp limits'],
  ['Salon website templates','/salon-onboarding#templates','designs free website'],
  ['Customer App','/customer-app','salon near me book appointment'],
  ['Help and FAQ','/faq','support questions'],
  ['Contact NEXORA','/faq#nwf-contact-title','support whatsapp'],
  ['About NEXORA','/about','company'],
  ['Why NEXORA','/why-nexora','benefits'],
  ['B2B Beauty Marketplace','/b2b-beauty-marketplace','suppliers products'],
  ['Salon Job Portal','/salon-job-portal','jobs salary vacancies hiring'],
  ['Growth Partner Network','/growth-partner-network','referrals partners'],
  ['Growth Partner Rewards','/growth-partner-rewards','programme'],
  ['Salon growth','/salon-growth','marketing'],
  ['Privacy notice','/privacy','data cookies consent security'],
  ['Sign in','/login','login dashboard'],
  ['Create a salon account','/login?auth=signup','register signup'],
  ['NEXORA homepage','/','home'],
];
export const publicItems=[
  ...pages.map(([title,href,keywords])=>({title,href,keywords,group:'Website'})),
  ...NEXORA_AI_TOOLS.map(tool=>({title:tool.title,group:'AI tools',href:'/about#ai-tools',keywords:tool.description})),
  ...NEXORA_ABOUT_FAQS.map(q=>({title:q.question,group:'About FAQ',href:'/about#about-faq',keywords:q.answer})),
  ...ENTRY_PLANS.map(plan=>({title:plan.name,group:'Pricing',href:'/pricing#pricing'})),
  {title:TRIAL_POLICY.days+'-Day Standard Trial',group:'Pricing',href:'/pricing#pricing',keywords:'free trial no credit card'},
  ...PRICING_PLANS.map(plan=>({title:plan.name+' plan',group:'Pricing',href:'/pricing#pricing',keywords:plan.description+' '+plan.positioning})),
  ...FEATURE_CATEGORIES.flatMap(c=>c.items.filter(f=>PUBLISHED_COMPARISON_FEATURE_IDS.includes(f.id)).map(f=>({title:f.label,group:'Compare plans · '+c.label,href:'/pricing#comparison',keywords:f.description}))),
  ...NEXORA_TEMPLATE_META.map(t=>({title:t.displayName,group:'Template · '+t.categoryName,href:nexoraTemplatePagePath(t.templateId),keywords:[t.salonBrand,t.bestFor,...t.services].join(' ')})),
  ...NEXORA_WEBSITE_FAQ_ENTRIES.map(q=>({title:q.question,group:'FAQ',href:'/faq#'+q.id,keywords:q.answer})),
];
