import assert from 'node:assert/strict';
import {
  captureAuthCallbackContext,
  clearCapturedAuthCallbackContext,
  hasAuthCallbackQuery,
  hasAuthErrorParams,
  hasOAuthExchangeParams,
  readAuthUrlError,
  scrubAuthCallbackUrl,
} from '../src/lib/authEntry';
import { isSafeRelativePath, resolveSafeRelativeUrl } from '../src/lib/urlSafety';
import { authSessionKey, canRetainVerifiedSession } from '../src/lib/authSessionPolicy';
import {
  captureAuthCallback as captureVedaCallback,
  resetAuthCallbackCapture,
  scrubAuthCallbackUrl as scrubVedaCallbackUrl,
} from '../veda-sanjeevani/src/lib/authCallback';

const origin = 'https://app.invalid';
const inviteToken = 'a'.repeat(64);
const queryOf = (value: string) => new URL(value, origin).searchParams;

// Implicit bearer callbacks are recognizable after their credentials are gone.
clearCapturedAuthCallbackContext();
const implicitSearch = `?access_token=access-secret&refresh_token=refresh-secret&expires_in=3600&token_type=bearer&state=keep-me&token=${inviteToken}`;
captureAuthCallbackContext(implicitSearch, '', '/login');
const implicitClean = scrubAuthCallbackUrl(implicitSearch, '', '/login');
const implicitQuery = queryOf(implicitClean);
assert.equal(implicitQuery.get('access_token'), null);
assert.equal(implicitQuery.get('refresh_token'), null);
assert.equal(implicitQuery.get('expires_in'), null);
assert.equal(implicitQuery.get('state'), 'keep-me');
assert.equal(implicitQuery.get('token'), inviteToken, 'staff invite token is not an auth bearer field');
assert.equal(hasAuthCallbackQuery(''), true, 'captured callback keeps the auth route selected');
assert.equal(hasOAuthExchangeParams('', ''), true, 'captured exchange keeps OAuth intent forwarding alive');

// Errors and recovery remain forwardable without retaining bearer credentials.
clearCapturedAuthCallbackContext();
const errorHash = '#error=access_denied&error_description=Cancelled&access_token=secret&type=signup';
captureAuthCallbackContext('', errorHash, '/login');
const errorClean = scrubAuthCallbackUrl('', errorHash, '/login');
assert.equal(new URL(errorClean, origin).hash.includes('access_token'), false);
assert.equal(readAuthUrlError('', ''), 'Cancelled');
assert.equal(hasAuthErrorParams('', ''), true);
assert.equal(hasOAuthExchangeParams('', ''), false);

clearCapturedAuthCallbackContext();
const recoveryHash = '#access_token=secret&refresh_token=secret&type=recovery';
captureAuthCallbackContext('', recoveryHash, '/login');
const recoveryClean = scrubAuthCallbackUrl('', recoveryHash, '/login');
assert.equal(new URL(recoveryClean, origin).hash.includes('access_token'), false);
assert.match(new URL(recoveryClean, origin).hash, /type=recovery/);
assert.equal(hasOAuthExchangeParams('', ''), false);

// Bare recovery/flow credentials are recognized even without a bearer token.
clearCapturedAuthCallbackContext();
const tokenHashSearch = '?token_hash=recovery-secret&type=recovery&signature=document';
captureAuthCallbackContext(tokenHashSearch, '', '/login');
const tokenHashClean = scrubAuthCallbackUrl(tokenHashSearch, '', '/login');
assert.equal(queryOf(tokenHashClean).get('token_hash'), null);
assert.equal(queryOf(tokenHashClean).get('signature'), 'document');
clearCapturedAuthCallbackContext();
const flowOnlySearch = '?sb_flow_id=flow-only&state=keep';
captureAuthCallbackContext(flowOnlySearch, '', '/login');
assert.equal(scrubAuthCallbackUrl(flowOnlySearch, '', '/login'), '/login?state=keep');
clearCapturedAuthCallbackContext();
const refreshQuery = '?refresh_token=refresh-secret&module=4';
captureAuthCallbackContext(refreshQuery, '', '/login');
assert.equal(scrubAuthCallbackUrl(refreshQuery, '', '/login'), '/login?module=4');

// An error must not turn an unrelated document code into an auth credential.
clearCapturedAuthCallbackContext();
const errorWithDocumentCode = '?error=access_denied&code=document-code&signature=document-signature&state=document-state';
captureAuthCallbackContext(errorWithDocumentCode, '', '/login');
assert.equal(scrubAuthCallbackUrl(errorWithDocumentCode, '', '/login'), `/login${errorWithDocumentCode}`);
clearCapturedAuthCallbackContext();
const implicitWithDocumentCode = '?access_token=secret&code=document-code&signature=document-signature';
captureAuthCallbackContext(implicitWithDocumentCode, '', '/login');
assert.equal(scrubAuthCallbackUrl(implicitWithDocumentCode, '', '/login'), '/login?code=document-code&signature=document-signature');

// PKCE code and flow correlation are removed, not unrelated state parameters.
clearCapturedAuthCallbackContext();
const pkceSearch = '?code=pkce-secret&sb_flow_id=flow12345&state=keep-me&connect=pairing-secret';
captureAuthCallbackContext(pkceSearch, '', '/login');
const pkceClean = scrubAuthCallbackUrl(pkceSearch, '', '/login');
const pkceQuery = queryOf(pkceClean);
assert.equal(pkceQuery.get('code'), null);
assert.equal(pkceQuery.get('sb_flow_id'), null);
assert.equal(pkceQuery.get('state'), 'keep-me');
assert.equal(pkceQuery.get('connect'), 'pairing-secret');
assert.equal(hasOAuthExchangeParams('', ''), true);

// A document code/token on a non-auth route is not globally scrubbed.
clearCapturedAuthCallbackContext();
const documentUrl = `/review/fixture?code=document-code&token=${inviteToken}&signature=document-signature&state=document-state`;
captureAuthCallbackContext(`?code=document-code&token=${inviteToken}&signature=document-signature&state=document-state`, '', '/review/fixture');
assert.equal(scrubAuthCallbackUrl(`?code=document-code&token=${inviteToken}&signature=document-signature&state=document-state`, '', '/review/fixture'), documentUrl);
const rootDocumentUrl = '/?code=document-code&token=document-token&signature=document-signature&state=document-state';
captureAuthCallbackContext('?code=document-code&token=document-token&signature=document-signature&state=document-state', '', '/');
assert.equal(scrubAuthCallbackUrl('?code=document-code&token=document-token&signature=document-signature&state=document-state', '', '/'), rootDocumentUrl, 'a bare root code is not globally treated as an auth credential');
clearCapturedAuthCallbackContext();
const inviteOnly = `/staff/accept?token=${inviteToken}`;
assert.equal(captureAuthCallbackContext(`?token=${inviteToken}`, '', '/staff/accept'), null);
assert.equal(scrubAuthCallbackUrl(`?token=${inviteToken}`, '', '/staff/accept'), inviteOnly);

// Encoded authority/control forms are rejected consistently, not just by the
// raw WHATWG parser. Safe routing and invite URLs remain valid.
for (const value of [
  '//evil.example', '/\\evil.example', 'https://evil.example',
  '/%5C%5Cevil.example', '/%5cevil.example', '/%2f%2fevil.example',
  '/%09/evil.example', '/%0a//evil.example', '/%2f%5cevil.example',
  '/%252f%252fevil.example',
]) assert.equal(isSafeRelativePath(value), false, value);
for (const value of [
  '/workspace?tab=preview', `/staff/accept?token=${inviteToken}`,
  '/login?return=%2Fsafe', '/pricing#comparison',
]) assert.equal(isSafeRelativePath(value), true, value);
assert.equal(resolveSafeRelativeUrl('//evil.example', origin), null);
assert.equal(resolveSafeRelativeUrl('/%2f%2fevil.example', origin), null);
assert.equal(resolveSafeRelativeUrl('https://evil.example', origin), null);
assert.equal(resolveSafeRelativeUrl('/pricing?plan=grow', origin)?.pathname, '/pricing');

// Veda uses the same credential boundary with its own standalone helper.
resetAuthCallbackCapture();
captureVedaCallback('?code=pkce-secret&state=keep-me&token=invite&connect=pairing', '', '/admin/login');
const vedaClean = scrubVedaCallbackUrl('?code=pkce-secret&state=keep-me&token=invite&connect=pairing', '', '/admin/login');
const vedaQuery = queryOf(vedaClean);
assert.equal(vedaQuery.get('code'), null);
assert.equal(vedaQuery.get('state'), 'keep-me');
assert.equal(vedaQuery.get('token'), 'invite');
assert.equal(vedaQuery.get('connect'), 'pairing');
resetAuthCallbackCapture();
const vedaErrorWithCode = '?error=access_denied&code=document-code&signature=document-signature';
captureVedaCallback(vedaErrorWithCode, '', '/admin/login');
assert.equal(scrubVedaCallbackUrl(vedaErrorWithCode, '', '/admin/login'), `/admin/login${vedaErrorWithCode}`);
resetAuthCallbackCapture();
captureVedaCallback('?code=document-code&signature=document-signature', '', '/review/fixture');
assert.equal(scrubVedaCallbackUrl('?code=document-code&signature=document-signature', '', '/review/fixture'), '/review/fixture?code=document-code&signature=document-signature');
resetAuthCallbackCapture();

// Captured callback state is route-local after the SDK cleans the URL.
clearCapturedAuthCallbackContext();
captureAuthCallbackContext('?error=access_denied&code=pkce-secret&sb_flow_id=flow12345', '', '/login');
const previousWindow = (globalThis as any).window;
(globalThis as any).window = { location: { pathname: '/pricing' } };
assert.equal(hasAuthCallbackQuery(''), false);
assert.equal(hasAuthErrorParams('', ''), false);
assert.equal(hasOAuthExchangeParams('', ''), false);
assert.equal(readAuthUrlError('', ''), '');
(globalThis as any).window = { location: { pathname: '/login' } };
assert.equal(hasAuthErrorParams('', ''), true);
assert.equal(readAuthUrlError('', ''), 'Google sign-in was cancelled. You can try again or use email.');
if (previousWindow === undefined) delete (globalThis as any).window;
else (globalThis as any).window = previousWindow;
clearCapturedAuthCallbackContext();

// A transient verification failure cannot promote a new candidate. Only the
// same, already verified session can be retained during an outage.
const verified = authSessionKey({ user: { id: 'user-a' }, access_token: 'verified-token' });
const candidate = authSessionKey({ user: { id: 'user-b' }, access_token: 'new-token' });
assert.equal(canRetainVerifiedSession({ previousReady: false, previousKey: '', candidateKey: candidate, verifiedKey: '' }), false);
assert.equal(canRetainVerifiedSession({ previousReady: true, previousKey: verified, candidateKey: verified, verifiedKey: verified }), true);
assert.equal(canRetainVerifiedSession({ previousReady: true, previousKey: verified, candidateKey: candidate, verifiedKey: verified }), false);
assert.equal(canRetainVerifiedSession({ previousReady: true, previousKey: verified, candidateKey: '', verifiedKey: verified }), true);
assert.equal(canRetainVerifiedSession({ previousReady: false, previousKey: verified, candidateKey: verified, verifiedKey: verified }), false);

console.log('PASS: auth callback matrices, credential scrub boundaries, encoded URL validation, Veda cleanup, and verified-session retention.');
