// Only fixed UI identifiers cross the booking voice boundary; never read text,
// input values, coordinates, account state, salon names, prices or URL values.
export const BOOKING_VIEW_LABELS = {
  home_search:'Search services, salons or areas; Search',
  home_shortcuts:'Filters, Available Today, Evening Slots, Active Offers, Reels',
  popular:'Popular treatments',
  browse:'Browse by service',
  discover:'Explore Salons',
  recommended:'Recommended Salons',
  reels:'Trending Salon Reels & Looks',
  explore_search:'Search by salon name, treatment, area or stylist; Advanced Filters',
  explore_views:'List and Map View',
  categories:'Salon categories',
  date:'Date: Any, Today, Tomorrow',
  slot:'Slot: Any, Morning, Afternoon, Evening',
  deals:'Deals: All, Active Offers, Active Codes, Packages',
  sort:'Sort salons; Reset filters',
  treatments:'Treatments',
  results:'Salon results',
  advanced:'Advanced Salon Filters; Show Matching Salons',
} as const;
export type BookingControl=keyof typeof BOOKING_VIEW_LABELS;
export type BookingView={scope:'booking_directory';tab:'home'|'explore';controls:BookingControl[];view:'list'|'map'|'directory'};
const home=['home_search','home_shortcuts','popular','browse','discover','recommended','reels'] as const;
const explore=['explore_search','explore_views','categories','date','slot','deals','sort','treatments','results','advanced'] as const;
export function parseBookingView(raw:unknown):BookingView|null {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const v=raw as Record<string,unknown>;
  if(Object.keys(v).length!==4||v.scope!=='booking_directory'||(v.tab!=='home'&&v.tab!=='explore')||!Array.isArray(v.controls))return null;
  const allowed:readonly string[]=v.tab==='home'?home:explore;
  if(v.controls.length>allowed.length||new Set(v.controls).size!==v.controls.length||v.controls.some(x=>typeof x!=='string'||!allowed.includes(x)))return null;
  if(v.tab==='home'?v.view!=='directory':v.view!=='list'&&v.view!=='map')return null;
  return {scope:'booking_directory',tab:v.tab,controls:v.controls as BookingControl[],view:v.view as BookingView['view']};
}
export function activePublicBookingRoute(location:Pick<Location,'origin'|'pathname'|'search'|'hash'>,tab:BookingView['tab']) {
  if(location.origin!=='https://nexorasalon.online'||location.pathname!=='/customer-app'||location.hash)return false;
  const q=new URLSearchParams(location.search),keys=[...q.keys()];
  const allowed=['tab','voice_booking','city','e_query','e_group','e_treatment','e_city','e_stylist','e_minPrice','e_maxPrice','e_deals','e_sort','e_includeDemos','e_day','e_period','e_advanced','e_view'];
  return new Set(keys).size===keys.length&&keys.every(k=>allowed.includes(k))
    &&(tab==='home'?!q.has('tab'):q.get('tab')==='explore')&&(!q.has('voice_booking')||q.get('voice_booking')==='1');
}
const selectors:Record<BookingControl,string>={
  home_search:'.cr-directory-search',home_shortcuts:'.cr-directory-shortcuts',popular:'.cr-directory-popular',
  browse:'.cr-main-categories',discover:'.cr-discover',recommended:'.cr-zip-recommended',reels:'.cr-zip-stories',
  explore_search:'.cr-explore-search',explore_views:'.cr-explore-views',categories:'.cr-explore-categories',
  date:'.cr-explore-filter-row > div:nth-child(1)',slot:'.cr-explore-filter-row > div:nth-child(2)',deals:'.cr-explore-filter-row > div:nth-child(3)',
  sort:'.cr-explore-sort',treatments:'.cr-explore-treatment-chips',results:'.cr-explore-results',advanced:'.cr-zip-filter-dialog[aria-label="Advanced Salon Filters"]',
};
export function captureBookingView(doc:Document,tab:BookingView['tab']):BookingView|null {
  const win=doc.defaultView;
  if(!win||doc.visibilityState!=='visible'||!activePublicBookingRoute(win.location,tab))return null;
  const root=doc.querySelector(tab==='home'?'.cr-main .cr-home-directory':'.cr-explore');
  if(!root)return null;
  const visible=(el:Element|null)=>{
    if(!el)return false;
    const r=el.getBoundingClientRect(),s=win.getComputedStyle(el);
    return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<win.innerHeight&&r.left<win.innerWidth&&s.display!=='none'&&s.visibility!=='hidden';
  };
  const dialogs=Array.from(doc.querySelectorAll('[role="dialog"],[aria-modal="true"]')).filter(visible);
  // Private drawers, payment, auth, profile, media and any unknown modal
  // suspend sharing entirely. Only the public advanced filters are allowed.
  if(dialogs.some(el=>!el.matches(selectors.advanced)))return null;
  const modal=dialogs.find(el=>el.matches(selectors.advanced));
  const ids=tab==='home'?home:explore;
  const controls=modal?(tab==='explore'?['advanced'] as BookingControl[]:[]):ids.filter(id=>visible(doc.querySelector('.cr-main '+selectors[id])));
  const map=doc.querySelector('.cr-explore-views button:nth-child(2)[aria-pressed="true"]');
  return {scope:'booking_directory',tab,controls,view:tab==='home'?'directory':map?'map':'list'};
}
export function describeBookingView(view:BookingView){
  return {status:'current',section:view.tab==='home'?'Customer Home — Book your next salon visit':'Book — Explore & Discover Salons',view:view.view,visibleControls:view.controls.map(id=>BOOKING_VIEW_LABELS[id]),instruction:'Only these fixed public section/control labels are available. Guide the user to click manually. No screen pixels, typed values, salon names, prices, slots, personal information or checkout data are included. Do not claim to see unavailable details or complete a booking.'};
}
