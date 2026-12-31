import assert from 'node:assert/strict';
import {
  cleanCurrentAuthUrl,
  hasSensitiveAuthParameters,
  safeAuthNavigationTarget,
} from '../src/lib/authNavigation';
import { canonicalHostRedirect } from '../server/canonicalHost';

const invite = 'a'.repeat(64);
assert.equal(
  safeAuthNavigationTarget(`/login?code=pkce-secret&state=keep&sb_flow_id=flow&connect=pair#access_token=hash-secret&section=one`, { pathname: '/login' }),
  '/login?state=keep&connect=pair#section=one',
  'correlated PKCE credentials are removed without dropping document/callback parameters',
);
assert.equal(
  safeAuthNavigationTarget(`/login?access_token=secret&refresh_token=refresh&token=${invite}&signature=document#access_token=hash&book`, { pathname: '/login' }),
  `/login?token=${invite}&signature=document#book`,
  'invite and signature parameters survive bearer cleanup and plain anchors stay unchanged',
);
assert.equal(
  safeAuthNavigationTarget('/login?error=access_denied&error_description=private&code=document-code&signature=document', { pathname: '/login' }),
  '/login?code=document-code&signature=document',
  'provider errors are not forwarded and an ambiguous document code is retained',
);
assert.equal(
  safeAuthNavigationTarget(`/review/fixture?code=document-code&token=${invite}&signature=document#services-section`, { pathname: '/review/fixture' }),
  `/review/fixture?code=document-code&token=${invite}&signature=document#services-section`,
  'an unrelated document URL is not blanket-scrubbed',
);
for (const target of ['//evil.example', '/\\evil.example', 'https://evil.example', '/%2f%2fevil.example']) {
  assert.equal(safeAuthNavigationTarget(target), null, target);
}
assert.equal(cleanCurrentAuthUrl('https://app.invalid/login?access_token=secret&module=4#book'), 'https://app.invalid/login?module=4#book');
assert.equal(hasSensitiveAuthParameters('?ACCESS_TOKEN=secret&module=4'), true);
assert.equal(hasSensitiveAuthParameters('#error_description=private'), true);
assert.equal(hasSensitiveAuthParameters('?module=4#book'), false);

function canonicalRequest(url: string, host = 'www.nexorasalon.online') {
  const headers: Record<string, string> = {};
  const redirects: Array<{ status: number; target: string }> = [];
  let nextCalls = 0;
  const req = {
    method: 'GET', hostname: host, protocol: 'https', originalUrl: url,
    headers: { host, 'x-forwarded-proto': 'https' },
    get(name: string) { return this.headers[name.toLowerCase()]; },
  };
  const res = {
    setHeader(name: string, value: string) { headers[name.toLowerCase()] = value; },
    redirect(status: number, target: string) { redirects.push({ status, target }); },
  };
  canonicalHostRedirect()(req as any, res as any, () => { nextCalls += 1; });
  return { headers, redirects, nextCalls };
}

const sensitiveRedirect = canonicalRequest('/login?code=secret&state=keep');
assert.equal(sensitiveRedirect.redirects[0].status, 308);
assert.equal(sensitiveRedirect.headers['cache-control'], 'no-store');
assert.equal(sensitiveRedirect.redirects[0].target, 'https://nexorasalon.online/login?code=secret&state=keep');
const ordinaryRedirect = canonicalRequest('/pricing?plan=grow');
assert.equal(ordinaryRedirect.headers['cache-control'], 'public, max-age=3600');
const sensitiveDocument = canonicalRequest('/login?access_token=secret', 'nexorasalon.online');
assert.equal(sensitiveDocument.nextCalls, 1);
assert.equal(sensitiveDocument.headers['cache-control'], 'no-store');
const ordinaryDocument = canonicalRequest('/pricing?plan=grow', 'nexorasalon.online');
assert.equal(ordinaryDocument.nextCalls, 1);
assert.equal(ordinaryDocument.headers['cache-control'], undefined);

console.log('PASS: auth navigation validation, selective credential/error scrubbing, document/hash preservation, and canonical no-store cache policy.');
