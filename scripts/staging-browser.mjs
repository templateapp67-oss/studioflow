// Guided checks use the real staging Auth UI. No traces, storage files or synthetic logins.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stagingTarget } from './staging-target.mjs';
import assert from 'node:assert/strict';
const { url } = stagingTarget();
const pw = createRequire(resolve(process.env.PLAYWRIGHT_PACKAGE_ROOT,'package.json'))('playwright');
const origin = 'http://localhost:3000';
const answer = createInterface({input:process.stdin,output:process.stdout});
const roles = [
  ['CUSTOMER','Book an available no-charge test slot in salon A. Note its ID.'],
  ['STAFF','Check the assigned appointment and confirm no salon B data appears.'],
  ['OWNER','Find the same booking in the owner calendar. Check its price and assigned staff.'],
  ['ADMIN','Review an authorized admin-only staging record. Verify a reversible test action and undo it.'],
  ['CUSTOMER','Cancel the booking, reload and confirm the cancellation persists.'],
  ['OWNER','Reload the calendar and confirm the cancellation and released slot.'],
];
try {
  for (const engine of ['chromium','firefox']) {
    const browser = await pw[engine].launch({headless:false});
    try {
      for (const [role,task] of roles) {
        const context = await browser.newContext({serviceWorkers:'block'});
        await context.routeWebSocket('**/*', socket=>socket.close());
        await context.route('**/*', route=>{
          const request = route.request();
          const target = new URL(request.url());
          if (target.origin !== origin && target.origin !== url) return route.abort();
          if (target.pathname.includes('studioflow-payments') || target.pathname.includes('studioflow-subscriptions')) return route.abort();
          return route.continue();
        });
        const page = await context.newPage();
        await page.goto(origin+'/login');
        console.log(engine,role,task);
        assert.equal(await answer.question('After signing in and checking the result, type VERIFIED or press Enter to stop: '),'VERIFIED');
        const authenticated = await page.evaluate(async project=>{
          const stored=JSON.parse(localStorage.getItem('studioflow_supabase_session')||'null');
          if (!stored?.access_token) return false;
          const res=await fetch(project.url+'/auth/v1/user',{headers:{apikey:project.key,Authorization:'Bearer '+stored.access_token},redirect:'error'});
          return res.ok ? (await res.json()).email : false;
        },stagingTargetPublic());
        assert.ok(authenticated && authenticated.toLowerCase()===process.env['QA_'+role+'_EMAIL']?.toLowerCase(),'Wrong staging account or session');
        console.log(engine,role,'Auth confirmed. Workflow result is operator-attested.');
        await context.close();
      }
    } finally { await browser.close(); }
  }
} finally { answer.close(); }
function stagingTargetPublic() {
  const {url,key} = stagingTarget();
  return {url,key};
}
