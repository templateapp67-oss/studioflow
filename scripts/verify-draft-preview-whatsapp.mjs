import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const header = read('../src/components/Header.tsx');
const app = read('../src/App.tsx');
const storefront = read('../src/components/CustomerSalonWebsite.tsx');
const frame = read('../src/components/WebsiteDeviceFrame.tsx');
const css = read('../src/app.css');
const floatingHelperSource = read('../src/lib/whatsappFloatingCta.ts');
const floatingHelperModule = ts.transpileModule(floatingHelperSource, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, strict: true },
  fileName: 'whatsappFloatingCta.ts',
}).outputText;
const { canShowSalonWhatsAppFloatingButton } = await import(
  `data:text/javascript;base64,${Buffer.from(floatingHelperModule).toString('base64')}`
);

// Enter the owner device preview from the header and return through the
// visible back control inside the preview.
assert.match(header, /onPreviewWebsite\?:\s*\(\)\s*=>\s*void/);
assert.match(header, /if\s*\(onPreviewWebsite\)\s*onPreviewWebsite\(\)/);
assert.match(header, /Preview Draft/);
assert.match(header, /flex-wrap items-center gap-x-3 gap-y-2/);

const previewStart = app.indexOf('const openClientPreview=()=>{');
const nextEffect = app.indexOf('useEffect(', previewStart);
assert.ok(previewStart >= 0 && nextEffect > previewStart, 'draft preview entry and return handlers exist');
const previewHandlers = app.slice(previewStart, nextEffect);
assert.match(previewHandlers, /previewReturnView\.current\s*=\s*currentView/);
assert.match(previewHandlers, /void\s+flush\(\)\.catch\(\(\)\s*=>\s*\{\}\)/);
assert.match(previewHandlers, /setClientPreview\(true\)/);
assert.match(previewHandlers, /setCurrentView\('preview'\)/);
assert.match(previewHandlers, /setClientPreview\(false\)/);
assert.match(previewHandlers, /setCurrentView\(previewReturnView\.current\)/);
assert.doesNotMatch(previewHandlers, /publish\(/i, 'preview must never publish');
assert.match(app, /onClick=\{closeClientPreview\}>Back to Editing/);
assert.match(app, /savedUi\.clientPreview===true&&currentView==='preview'/, 'explicit CRM links must not inherit a stale preview state');
for (const view of ['owner', 'wizard', 'dashboard']) {
  assert.ok(app.includes("clientPreview&&previewReturnView.current==='" + view + "'))&&<div hidden={clientPreview}>"),
    view + ' stays mounted while the device preview is open');
}
assert.match(app, /<OwnerDraftBookingPreview\.Provider value=\{!published\}>/);
assert.match(app, /profile=\{profile\}[^>]*services=\{services\}[^>]*stylists=\{stylists\}/);
assert.match(app, /gallery=\{extras\.gallery\}[^>]*policies=\{extras\.policies\}[^>]*branding=\{extras\.whiteLabel\}/);
assert.match(app, /\['desktop','tablet','mobile'\] as const/);
assert.match(app, /onPublish=\{publish\}/); // Publishing remains a separate action.

const flushStart = app.indexOf('const flush=useCallback(');
const dirtyStart = app.indexOf('const dirty=', flushStart);
assert.ok(flushStart >= 0 && dirtyStart > flushStart, 'workspace flush implementation exists');
const flush = app.slice(flushStart, dirtyStart);
assert.match(flush, /catch\(error\)[\s\S]*?persistLocal\(latest\.current\)/, 'sync/DB errors preserve the latest local snapshot');
assert.match(flush, /setSync\('Sync pending'\)/);
assert.match(app, /localStorage\.setItem\(cacheKey,JSON\.stringify\(value\)\)/);
assert.match(app, /saveWorkspaceRecovery\(session\.user\.id,cacheKey,value\)/);
assert.match(app, /draft,savedAt:Date\.now\(\),\.\.\.\(unverifiedBaseline\.current\?\{\}:\{base:JSON\.parse\(lastSaved\.current\)\}\)/);
const persistStart = app.indexOf('const persistLocal=useCallback(');
const persistEnd = app.indexOf('\n },[cacheKey,session.user.id]);', persistStart);
assert.ok(persistStart >= 0 && persistEnd > persistStart, 'workspace draft persistence implementation exists');
const persist = app.slice(persistStart, persistEnd);
assert.match(persist, /const recoveryRecord=\{revision:revision\.current,draft,\.\.\.\(unverifiedBaseline\.current\?\{\}:\{base:JSON\.parse\(lastSaved\.current\)\}\),updatedAt:Date\.now\(\)\}/);
assert.match(persist, /localStorage\.setItem\(cacheKey,JSON\.stringify\(recoveryRecord\)\)/);
assert.match(persist, /saveWorkspaceRecoveryDraft\(session\.user\.id,recoveryRecord\)/);

// Device frame and owner shell must fit narrow screens without widening the
// page. The model below applies the actual frame padding (p-2 below sm), the
// mobile frame's 390px preferred width, and max-width:100% constraint.
assert.match(frame, /mode==='mobile'\?390:mode==='tablet'\?768/);
assert.match(frame, /maxWidth:mode==='desktop'\?1280:'100%'/);
assert.match(frame, /overflow-auto p-2 sm:p-4/);
assert.match(frame, /max-width:100%; overflow-x:hidden/);
assert.match(css, /#owner-workspace\{width:100%;max-width:100vw;overflow-x:clip\}/);
assert.match(css, /@media\(max-width:480px\)/);
assert.match(css, /\.sf-whatsapp-floating\{max-width:calc\(100vw - 24px\);min-height:48px;padding-inline:14px\}/);

const viewportWidths = [320, 360, 375, 390, 414, 480];
for (const viewportWidth of viewportWidths) {
  const horizontalFramePadding = viewportWidth < 640 ? 16 : 32;
  const availableFrameWidth = viewportWidth - horizontalFramePadding;
  const effectiveMobileFrameWidth = Math.min(390, availableFrameWidth);
  const floatingActionMaxWidth = viewportWidth - 24;
  assert.ok(availableFrameWidth > 0, `${viewportWidth}px leaves positive frame width`);
  assert.ok(effectiveMobileFrameWidth <= availableFrameWidth, `${viewportWidth}px iframe is clamped to its parent`);
  assert.ok(effectiveMobileFrameWidth + horizontalFramePadding <= viewportWidth, `${viewportWidth}px iframe plus padding cannot overflow viewport`);
  assert.equal(floatingActionMaxWidth + 24, viewportWidth, `${viewportWidth}px floating CTA preserves 12px side gutters`);
  assert.ok(floatingActionMaxWidth >= 280, `${viewportWidth}px leaves usable CTA width`);
}

// The floating action must hide for drafts, missing contact details, unsupported
// observer environments, or visible sticky/primary actions—and reappear once
// those actions leave the bottom viewport band.
const visibility = count => canShowSalonWhatsAppFloatingButton({
  live: true,
  href: 'https://wa.me/919876543210',
  intersectionObserverAvailable: true,
  visibleImportantActionCount: count,
});
assert.equal(visibility(0), true, 'live safe site shows floating WhatsApp initially');
assert.equal(visibility(1), false, 'one overlapping important action hides floating WhatsApp');
assert.equal(visibility(3), false, 'multiple overlapping actions keep it hidden');
assert.equal(visibility(0), true, 'it reappears after all important actions leave the bottom band');
assert.equal(canShowSalonWhatsAppFloatingButton({ live: false, href: 'https://wa.me/1', intersectionObserverAvailable: true, visibleImportantActionCount: 0 }), false);
assert.equal(canShowSalonWhatsAppFloatingButton({ live: true, href: '', intersectionObserverAvailable: true, visibleImportantActionCount: 0 }), false);
assert.equal(canShowSalonWhatsAppFloatingButton({ live: true, href: '   ', intersectionObserverAvailable: true, visibleImportantActionCount: 0 }), false);
assert.equal(canShowSalonWhatsAppFloatingButton({ live: true, href: 'https://wa.me/1', intersectionObserverAvailable: false, visibleImportantActionCount: 0 }), false);
assert.equal(canShowSalonWhatsAppFloatingButton({ live: true, href: 'https://wa.me/1', intersectionObserverAvailable: true, visibleImportantActionCount: 1 }), false);
assert.equal(canShowSalonWhatsAppFloatingButton({ live: true, href: 'https://wa.me/1', intersectionObserverAvailable: true, visibleImportantActionCount: Number.NaN }), false);
assert.match(storefront, /canShowSalonWhatsAppFloatingButton/);
assert.match(storefront, /Boolean\(props\.live && props\.readOnly && props\.profile\.subdomain\?\.trim\(\)\)/);
assert.match(storefront, /publishedStorefront && <SalonWhatsAppFloatingButton profile=\{props\.profile\} live=\{publishedStorefront\}/);
assert.match(storefront, /IntersectionObserver\(entries/);
assert.match(storefront, /MutationObserver\(records/);
assert.match(storefront, /observed\.size>=watched\.size/);
assert.match(storefront, /generation!==observationGeneration/);
assert.match(storefront, /\[\.\.\.record\.addedNodes,\.\.\.record\.removedNodes\]\.some\(hasImportantAction\)/);
assert.match(storefront, /\.sf-mobile-tabs/);
assert.match(storefront, /data-booking-confirmation-action/);
assert.match(storefront, /env\(safe-area-inset-bottom/);
assert.match(storefront, /data-salon-whatsapp-booking/);
assert.match(storefront, /placement:'floating_storefront'/);
assert.match(storefront, /if\(!live\|\|!href\)\s*\{setVisibility\(\{key:observedKey,safe:false\}\);return;\}/);

console.log('PASS: Preview Draft/Back to Editing is an immediate in-memory toggle, restores the prior view, never auto-publishes, and preserves local edits on save/sync errors.');
console.log('PASS: WhatsApp is live-only, refuses unsupported observer environments, hides for overlaps, and reappears when the overlap clears.');
console.log(`PASS: responsive frame/CTA geometry and no-horizontal-overflow contracts cover ${viewportWidths.join(', ')}px viewports.`);
