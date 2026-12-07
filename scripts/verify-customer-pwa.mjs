import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const manifest=JSON.parse(fs.readFileSync('dist/customer.webmanifest','utf8'));
assert.equal(manifest.start_url,'/customer-app');assert.equal(manifest.display,'standalone');assert.equal(manifest.prefer_related_applications,false);
for(const size of [192,512]){const icon=manifest.icons.find(x=>x.sizes===`${size}x${size}`&&x.purpose==='any');assert.ok(icon);const bytes=fs.readFileSync(`dist${icon.src}`);assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);}
assert.match(fs.readFileSync('dist/index.html','utf8'),/rel="manifest"/);
const events={};let calls=0;const offline={offline:true};
const context={self:{location:{origin:'https://salon.test'},addEventListener:(n,f)=>events[n]=f,skipWaiting(){},clients:{claim(){}}},URL,fetch:async()=>{calls++;throw new Error('offline')},caches:{match:async path=>{assert.equal(path,'/customer-offline.html');return offline}}};
vm.runInNewContext(fs.readFileSync('dist/customer-sw.js','utf8'),context);
for(const request of [{method:'POST',mode:'navigate',url:'https://salon.test/?app=1'},{method:'GET',mode:'cors',url:'https://salon.test/api/account'},{method:'GET',mode:'navigate',url:'https://database.test/profile'}]){events.fetch({request,respondWith:()=>assert.fail('Must not intercept API, mutations or cross-origin requests')});}
let response;events.fetch({request:{method:'GET',mode:'navigate',url:'https://salon.test/customer-app'},respondWith:p=>response=p});assert.equal(await response,offline);assert.equal(calls,1);
context.fetch=async()=>({online:true});events.fetch({request:{method:'GET',mode:'navigate',url:'https://salon.test/customer-app'},respondWith:p=>response=p});assert.equal((await response).online,true);
events.fetch({request:{method:'GET',mode:'navigate',url:'https://salon.test/?app=1'},respondWith:p=>response=p});assert.equal((await response).online,true,'legacy customer launch URLs remain online-compatible');
console.log('PASS: manifest launch route, standalone mode, PNG icon sizes; online-first navigation; offline fallback; no API/mutation interception.');

const homepage = fs.readFileSync('dist/index.html', 'utf8');
const appShell = fs.readFileSync('dist/customer-app/index.html', 'utf8');
assert.match(homepage, /href="\/customer-app"[^>]*>Customer App<\/a>/);
assert.match(homepage, /href="\/customer-app"[^>]*>.*?Open Customer App/s);
assert.match(appShell, /<title>Nexora Customer App<\/title>/);
assert.match(appShell, /name="robots" content="noindex, nofollow"/);
assert.match(appShell, /rel="manifest" href="\/customer.webmanifest"/);
assert.match(appShell, /<div id="root"><\/div>/);
assert.doesNotMatch(appShell, /public-home-title|nexora-home-jsonld/);
const builtManifest = JSON.parse(fs.readFileSync('dist/.vite/manifest.json', 'utf8'));
const customerEntry = builtManifest['customer-app/index.html'];
assert.ok(customerEntry?.isEntry, 'Customer App must have an independent Vite entry');
assert.notEqual(customerEntry.file, builtManifest['index.html']?.file, 'Customer App must not copy the homepage module');
assert.ok(appShell.includes('/' + customerEntry.file), 'Customer shell loads its own built JavaScript');
assert.ok(fs.existsSync('dist/' + customerEntry.file), 'Customer entry asset exists');
const customerMain = fs.readFileSync('src/customer-main.tsx', 'utf8');
assert.match(customerMain, /createRoot\(root\)\.render/);
assert.match(customerMain, /<CustomerAppRoute\s*\/>/);
assert.doesNotMatch(customerMain, /AppRouter|from ['"]\.\/App['"]/);
const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
const entryIndex = vercel.rewrites.findIndex(({source}) => source === '/customer-app');
const storefrontIndex = vercel.rewrites.findIndex(({destination}) => destination === '/api/storefront?path=/:path*');
assert.ok(entryIndex >= 0 && entryIndex < storefrontIndex);
assert.equal(vercel.rewrites[entryIndex].destination, '/customer-app/index.html');
assert.equal(vercel.headers.find(({source}) => source === '/customer-app').headers[0].value, 'noindex, nofollow');
console.log('PASS: Customer App navigation, separate app shell, PWA metadata and Vercel routing.');

const appRouter = fs.readFileSync('src/AppRouter.tsx', 'utf8');
const customerRoute = fs.readFileSync('src/components/CustomerAppRoute.tsx', 'utf8');
assert.match(appRouter, /import\(['"]\.\/components\/CustomerAppRoute['"]\)/);
assert.match(customerRoute, /import \{ useAuthSession \} from ['"]\.\.\/lib\/useAuthSession['"]/);
assert.match(customerRoute, /import \{ CustomerApp \} from ['"]\.\/CustomerApp['"]/);
assert.match(customerRoute, /useAuthSession\(\)[\s\S]*?NexoraCustomerApp|CustomerApp session=\{session\}/);
const dedicatedEntry = appRouter.indexOf("if (publicPath === '/customer-app') return withApplicationLoading(<NexoraCustomerAppRoute />);");
const legacyApplicationFallback = appRouter.indexOf('if (!showApplication) return withNexoraPublicSupport');
assert.ok(dedicatedEntry >= 0 && dedicatedEntry < legacyApplicationFallback, 'The dedicated Customer App path resolves before the generic app fallback');
assert.ok(appRouter.includes("'app'"), 'Legacy /?app=1 routing remains available');
assert.doesNotMatch(appRouter, /from ['"]\.\/lib\/useAuthSession['"]/, 'Public router does not statically import customer auth/session machinery');
console.log('PASS: /customer-app lazy-loads a customer-only session route before the owner workspace fallback; public marketing routes remain free of the customer auth chunk and legacy /?app=1 remains supported.');

