import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {build} from 'esbuild';
const pwRoot=process.env.PLAYWRIGHT_PACKAGE_ROOT;
assert.ok(pwRoot,'Set PLAYWRIGHT_PACKAGE_ROOT to an isolated pinned Playwright installation');
const {chromium}=createRequire(join(pwRoot,'package.json'))('playwright');
const built=await build({entryPoints:['scripts/verify-openwa-registration-browser.tsx'],bundle:true,platform:'browser',format:'iife',write:false,jsx:'automatic',
  define:{'import.meta.env':'{"VITE_NEXORA_REGISTRATION_OTP_ENABLED":"true","VITE_NEXORA_REGISTRATION_TURNSTILE_SITE_KEY":"fixture-registration-site-key"}','process.env.NODE_ENV':'"test"'},
  loader:{'.css':'empty','.png':'dataurl','.jpg':'dataurl','.jpeg':'dataurl','.webp':'dataurl','.svg':'dataurl'}});
const js=built.outputFiles[0].text;
const server=createServer((request,response)=>{
  if(request.url==='/fixture.js'){response.writeHead(200,{'Content-Type':'text/javascript'});response.end(js);return;}
  response.writeHead(200,{'Content-Type':'text/html'});response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox']});
  for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
    const context=await browser.newContext({viewport});
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=await context.newPage();
    await page.goto(origin+'/login?role=customer&auth=signup');
    await page.getByTestId('auth-full-name').fill('New Customer');
    await page.getByTestId('auth-dob').fill('1995-01-01');
    await page.getByTestId('auth-whatsapp').fill('9876543210');
    assert.equal(await page.getByTestId('auth-email').count(),0);
    assert.equal(await page.getByRole('button',{name:'Continue with Google'}).isDisabled(),true);
    assert.equal(await page.getByTestId('auth-password').count(),0);
    assert.equal(await page.getByTestId('auth-submit').count(),0);
    assert.equal(await page.evaluate(()=>window.__registrationFixture.google),0);
    const otp=page.getByRole('region',{name:'WhatsApp registration verification'});
    await otp.getByRole('checkbox').check();
    await otp.getByRole('button',{name:'Send WhatsApp OTP'}).click();
    await otp.getByLabel('Six-digit WhatsApp OTP').fill('000000');
    await otp.getByRole('button',{name:'Verify OTP'}).click();
    await otp.getByRole('alert').waitFor();
    await otp.getByLabel('Six-digit WhatsApp OTP').fill('123456');
    await otp.getByRole('button',{name:'Verify OTP'}).click();
    await page.getByText('WhatsApp number verified ✓').waitFor();
    assert.equal(await page.getByRole('button',{name:'Continue with Google'}).isDisabled(),false);
    await page.getByTestId('auth-whatsapp').fill('9876543211');
    assert.equal(await page.getByRole('button',{name:'Continue with Google'}).isDisabled(),true);
    assert.equal(await page.evaluate(()=>window.__registrationFixture.google),0);
    await otp.getByRole('checkbox').check();
    await otp.getByRole('button',{name:'Send WhatsApp OTP'}).click();
    await otp.getByLabel('Six-digit WhatsApp OTP').fill('123456');
    await otp.getByRole('button',{name:'Verify OTP'}).click();
    await page.getByText('WhatsApp number verified ✓').waitFor();
    await page.getByRole('button',{name:'Continue with Google'}).click();
    await page.waitForFunction(()=>window.__registrationFixture.google===1);
    const intent=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('nexora_google_oauth_intent_v1')));
    assert.equal(intent.registrationProof.proof,'a'.repeat(64));
    assert.equal(intent.whatsappNumber,'+919876543211');
    assert.equal(await page.getByText('Verify your email address',{exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>window.__registrationFixture.signups.length),0);
    // A new Gmail entered through Sign in must not launch Google OAuth.
    for(const role of ['customer','owner']){
      const target=origin+'/login?auth=signin&role='+role+(role==='owner'?'&ownerFixture=1':'');
      await page.goto(target);
      const email=page.getByTestId('auth-email');
      await email.fill('fresh@example.test');
      await page.getByTestId('google-signin-checked').click();
      await page.getByText('Verify WhatsApp number',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>window.__registrationFixture.google),0);
      assert.equal(await page.getByRole('button',{name:'Continue with Google'}).isDisabled(),true);
      await page.goto(target);
      await page.getByTestId('auth-email').fill('registered@example.test');
      await page.getByTestId('google-signin-checked').click();
      await page.waitForFunction(()=>window.__registrationFixture.google===1);
      const checked=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('nexora_google_oauth_intent_v1')));
      assert.equal(checked.expectedGoogleEmail,'registered@example.test');
      assert.equal(checked.mode,'signin');
    }
    // Google completion form follows the same verification boundary.
    await page.goto(origin+'/login?profile=1');
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    await page.getByText('Verify your WhatsApp number to continue.').waitFor();
    const google=page.getByRole('region',{name:'WhatsApp registration verification'});
    await google.getByRole('checkbox').check();
    await google.getByRole('button',{name:'Send WhatsApp OTP'}).click();
    await google.getByLabel('Six-digit WhatsApp OTP').fill('123456');
    await google.getByRole('button',{name:'Verify OTP'}).click();
    await page.getByText('WhatsApp number verified ✓').waitFor();
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    await page.getByText('Registration complete',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.__registrationFixture.completed),1);
    console.log('PASS actual Chromium signup + Google completion fixture at '+viewport.width+'px');
    await context.close();
  }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
