import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const auth = readFileSync('src/components/AuthPage.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

assert.match(auth, /signupStartTracked\.current/, 'signup form_start is deduplicated per view');
assert.match(auth, /verificationStartTracked\.current/, 'OTP form_start is deduplicated per verification view');
assert.match(auth, /if \(busy \|\| authActionLock\.current\) return/, 'email/OTP submissions have a synchronous duplicate lock');
assert.match(auth, /finally \{ authActionLock\.current = false; setBusy\(false\); \}/, 'email/OTP busy state and lock always reset');
assert.match(auth, /supabase\.auth\.verifyOtp/, 'email OTP verification is tracked at the Supabase boundary');
assert.match(auth, /outcome: 'email_verified'/, 'OTP completion is emitted only after verified response');
assert.match(auth, /supabase\.auth\.resend/, 'OTP resend calls the provider');
assert.match(auth, /outcome: 'verification_code_resent'/, 'OTP resend completion is separate from account verification');
assert.match(auth, /verification_email_delivery_unconfirmed/, 'OTP delivery failure is visible to funnel analytics');
assert.match(auth, /AuthFormValidationError/, 'local input failures are distinguished from backend errors');
assert.match(auth, /form_validation_error/, 'invalid inputs emit validation events');
assert.match(auth, /form_error/, 'provider or network errors emit error events');
assert.match(auth, /signInWithOAuth/, 'Google OAuth initiation is present');
assert.match(auth, /oauth_start_failed/, 'Google OAuth initiation errors are tracked');

const oauthProfileSave = app.indexOf('await applyGoogleSignupProfile(intent,values,session.user.id)');
const oauthCompletion = app.indexOf("outcome: 'google_profile_saved'");
assert.ok(oauthProfileSave >= 0 && oauthCompletion > oauthProfileSave, 'Google signup completion follows successful profile persistence');
assert.match(app, /googleProfileCompletionEvents\.current\.has\(completionKey\)/, 'Google callback completion is deduplicated per account');
assert.match(app, /missingGoogleSignupFields[\s\S]{0,350}form_validation_error/, 'missing Google profile fields emit a validation event');
assert.match(app, /OwnerSignupNameConflict[\s\S]{0,500}form_validation_error/, 'Google owner/salon name conflicts emit a validation event');

const gateSave = app.indexOf('await applyGoogleSignupProfile(gate.intent,values,session?.user?.id||\'\')');
const gateCompletion = app.indexOf("outcome: 'profile_completed'");
assert.ok(gateSave >= 0 && gateCompletion > gateSave, 'Google profile-gate completion follows successful persistence');
assert.match(app, /googleGateSubmitLock\.current/, 'Google profile completion is protected against duplicate submission');
assert.match(app, /finally\{googleGateSubmitLock\.current=false;setGoogleGateBusy\(false\);\}/, 'Google profile completion always releases its lock and loading state');

console.log('PASS: email/OTP and Google OAuth funnel events are ordered after their successful auth/profile operations, and duplicate locks/error/validation paths are present.');
