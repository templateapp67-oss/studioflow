import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(file, 'utf8');
const header = read('src/components/Header.tsx');
const app = read('src/App.tsx');

// The top-left owner brand must return to the platform root, not Workspace Home.
assert.match(header, /<a href="\/"[^>]*aria-label="Go to Nexora Home"/);
assert.match(header, /title="Back to Home"/);
assert.match(header, /cursor-pointer[^"]*transition-opacity[^"]*hover:opacity-80/);
assert.match(header, /onClick=\{goHome\}/);
assert.doesNotMatch(header, /<button[^>]*aria-label="Open workspace home"/);

// A labelled, icon-backed platform Home action sits at the top of the Menu.
// Workspace Home and the salon's own live website remain separately labelled.
assert.match(header, /data-testid="header-nav-home"[^>]*>[\s\S]*?<Home aria-hidden="true"/);
assert.ok(header.indexOf('data-testid="header-nav-home"') < header.indexOf('data-testid="header-nav-dashboard"'), 'Nexora Home is the first menu destination');
assert.match(header, />Nexora Home<\/a>/);
assert.match(header, />Workspace Home<\/button>/);
assert.match(header, />Open Live Website<\/a>/);
assert.match(header, /w-\[min\(19rem,calc\(100%-1\.5rem\)\)\]/, 'menu drawer remains viewport constrained');
assert.match(header, /max-w-full flex-1[^"]*sm:max-w-56/, 'brand link remains flexible at mobile widths');

// Navigation attempts to flush cloud state first. Failed/offline writes are
// retained in the existing local recovery stores and the user can stay put.
const navigateHome = app.match(/const navigateHome=async\(\)=>\{([\s\S]*?)window\.location\.assign\('\/'\);\s*\};/);
assert.ok(navigateHome, 'Owner Workspace supplies a guarded home-navigation handler');
for (const token of [
  'await flush()',
  'persistLocal(latest.current)',
  'localDraftWrite.current',
  'readWorkspaceRecovery(session.user.id,cacheKey)',
  'window.confirm(',
  'localStorage.getItem(cacheKey',
]) {
  assert.ok(navigateHome[1].includes(token), `home navigation preserves edits via ${token}`);
}
assert.match(app, /onNavigateHome=\{navigateHome\}/, 'the guarded navigation callback is connected to the shared header');
assert.match(header, /event\.preventDefault\(\)[\s\S]*void onNavigateHome\(\)/, 'ordinary clicks wait for the save/recovery guard before navigating');

console.log('PASS: owner brand and Menu Home return to Nexora Home, preserve pending drafts, and keep workspace/live-site destinations distinct');
