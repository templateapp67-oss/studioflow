import React, { useEffect, useRef, useState, useId } from 'react';
import {captureCustomerReferral,rememberCustomerReferral,clearCustomerReferral} from '../lib/customerReferral';
import { cleanCustomerAppReturnPath, clearOAuthIntent, isSafeRelativePath, readAuthUrlError, saveOAuthIntent } from '../lib/authEntry';
import { isPlatformRootHost, isStorefrontRootHost } from '../lib/resolveSite';
import {whatsappNational,validCustomerWhatsApp,customerWhatsApp} from '../lib/customerWhatsApp';
import {customerToday,validCustomerBirthDate} from '../lib/customerBirthDate';
import { requestedTemplate } from '../lib/templateEntry';
import { saveGoogleOAuthIntent, clearGoogleOAuthIntent } from '../lib/googleOAuth';
import { entryPlanResumePath, isBillingInterval, isEntryPlanId, isPricingPlanId, pricingResumePath } from '../lib/nexoraPricing';
import {
  AUTH_ROLE_OPTIONS,
  CUSTOMER_APP_PATH,
  metadataRole,
  OWNER_DASHBOARD_PATH,
  ownerDestination,
  readOwnerSiteState,
  resolveSelectedRole,
  roleEntrySearch,
  roleMetadata,
  type AuthRole,
} from '../lib/authRole';
import { authCallbackPath, authModeForPath, isAuthEntryPath, isPlainOwnerAuthLocation } from '../lib/authRoutes';
import { Eye, EyeOff, MailCheck } from 'lucide-react';
import { supabase, captureReferral } from '../lib/supabase';
import { ownerPasswordExamples, ownerPasswordMinimum, ownerSignupPasswordError } from '../lib/ownerSignupPassword';
import { checkOwnerSignupNames, normalizeOwnerSignupName, ownerSignupNameConflict, type OwnerSignupNameIssues } from '../lib/ownerSignupNames';
import { trackNexoraFunnel } from '../lib/nexoraFunnelTracking';

const RESEND_DELAY_SECONDS = 60;

function emailRateLimited(error: { code?: string; status?: number } | null) {
  return error?.code === 'over_email_send_rate_limit' || error?.status === 429;
}

function authEmailDeliveryFailure(error: unknown) {
  const candidate = error as { code?: string; status?: number; message?: unknown } | null;
  if (emailRateLimited(candidate)) return true;
  const message = typeof candidate?.message === 'string' ? candidate.message : '';
  return /Unexpected status code returned from hook: (?:401|5\d{2})|Error running hook URI|Failed to reach hook|Error sending (?:confirmation|signup) email/i.test(message);
}

function authErrorMessage(error: unknown, fallback: string) {
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message !== 'string' || !message) return fallback;
  if (/Unexpected status code returned from hook: (?:401|5\d{2})|Error running hook URI|Failed to reach hook|Error sending (?:confirmation|signup) email/i.test(message)) {
    return 'We couldn’t send your email right now. If a previous email arrived, check Inbox, Spam or Promotions. Otherwise, try again shortly.';
  }
  return message;
}

export function AuthPage({ compact = false, recovery = false, onRecovered, customerMode, initialMode, returnSlug, invitationMode=false, redirectPathOverride }: { key?:React.Key; compact?: boolean; recovery?: boolean; onRecovered?: () => void; customerMode?:boolean; initialMode?:'signin'|'signup'; returnSlug?:string; invitationMode?:boolean; redirectPathOverride?:string }) {
  const passwordId = useId(); const confirmId = useId();
  const otpId = useId();
  const fullNameId = useId();
  const salonNameId = useId();
  const [confirmVisible, setConfirmVisible] = useState(false);
  const search = typeof location === 'undefined' ? '' : (location.search || '');
  const hash = typeof location === 'undefined' ? '' : (location.hash || '');
  const origin = typeof location === 'undefined' ? '' : (location.origin || '');
  const loginParams=new URLSearchParams(search);
  // The selector owns the role; `customer` is its derived view so field
  // visibility, copy and redirects can never disagree with the cards.
  const [role, setRole] = useState<AuthRole>(() => resolveSelectedRole({ search, customerMode }));
  const customer = role === 'customer';
  const customerReturn=returnSlug||loginParams.get('return');
  const selectedTemplate=requestedTemplate(search);
  const pricingPlanId=loginParams.get('pricing_plan');
  const pricingBilling=loginParams.get('billing_interval');
  const entryPlan = loginParams.get('pricing_entry');
  const pricingReturnPath = isPricingPlanId(pricingPlanId)
    ? pricingResumePath({ planId: pricingPlanId, billingInterval: isBillingInterval(pricingBilling) ? pricingBilling : 'annual' })
    : isEntryPlanId(entryPlan) ? entryPlanResumePath(entryPlan) : '';
  const pathname = typeof location === 'undefined' ? '' : (location.pathname || '');
  const safePathname = isSafeRelativePath(pathname) ? pathname : '/login';
  // `/sign-in` and `/sign-up` are first-class aliases of the same document;
  // their path selects the mode when no explicit `?auth=` override is present.
  const pathAuthMode = authModeForPath(safePathname);
  const safeRedirectPathOverride = isSafeRelativePath(redirectPathOverride) ? redirectPathOverride : '';
  const cleanCustomerReturn = customerReturn && (/^[a-z0-9-]+$/i.test(customerReturn) || isSafeRelativePath(customerReturn)) ? customerReturn : '';
  const pendingCustomerRef=customer?captureCustomerReferral():'';
  const customerAppReturn=loginParams.has('app')?cleanCustomerAppReturnPath(search,''):'';
  // A link that already targets one customer (a salon site, the customer app or
  // an invite) keeps its destination; the role card alone opens the customer app.
  const explicitCustomerEntry = Boolean(customerMode) || loginParams.has('customer');
  const customerHomePath = `/?customer=1${cleanCustomerReturn?'&return='+encodeURIComponent(cleanCustomerReturn):''}`;
  const baseRedirectPath=loginParams.has('app')?customerAppReturn:safeRedirectPathOverride?safeRedirectPathOverride:customer?(explicitCustomerEntry?customerHomePath:CUSTOMER_APP_PATH):selectedTemplate?`/?template=${encodeURIComponent(selectedTemplate.id)}&create=1`:pricingReturnPath||'/';
  const redirectPath=baseRedirectPath+(pendingCustomerRef?(baseRedirectPath.includes('?')?'&':'?')+'customer_ref='+encodeURIComponent(pendingCustomerRef):'');
  const authQueryMode = loginParams.get('auth');
  const [mode, setMode] = useState<'signin'|'signup'|'forgot'>(
    authQueryMode === 'signin' || authQueryMode === 'signup' || authQueryMode === 'forgot'
      ? authQueryMode
      : pathAuthMode || initialMode || ((customer ? pendingCustomerRef : captureReferral()) ? 'signup' : 'signin'),
  );
  const signup = mode === 'signup';
  /**
   * Switching role keeps the page mounted: the fields, the copy and the
   * post-login destination all follow `role`, and the address bar is updated in
   * place so a shared link reproduces the same choice.
   */
  const chooseRole = (next: AuthRole) => {
    if (busy || next === role) return;
    setRole(next);
    setMessage('');
    setCheckedNames(undefined);
    if (typeof location !== 'undefined' && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
      try {
        const url = new URL(location.href);
        for (const key of ['role', 'customer']) url.searchParams.delete(key);
        const patched = new URLSearchParams(roleEntrySearch(url.search, next));
        patched.forEach((value, key) => url.searchParams.set(key, value));
        history.replaceState(null, '', url);
      } catch {
        // A blocked history write must not stop the role change.
      }
    }
  };
  /**
   * A visitor who followed a targeted link (a salon site, the customer app, a
   * template, an invitation or a plan) keeps the destination that link asked
   * for; everyone else gets the destination their role implies.
   */
  const targetedAuthEntry = compact || Boolean(customerMode) || Boolean(safeRedirectPathOverride) || Boolean(returnSlug)
    || invitationMode || Boolean(selectedTemplate) || Boolean(pricingReturnPath)
    || explicitCustomerEntry || loginParams.has('app');
  const roleDestination = async (userId: string | undefined): Promise<string> => {
    if (customer) return targetedAuthEntry ? signupRedirect : CUSTOMER_APP_PATH;
    return ownerDestination(await readOwnerSiteState(userId));
  };
  const [welcomeWhatsApp,setWelcomeWhatsApp]=useState(false);
  const [birthDate,setBirthDate]=useState('');const [whatsapp,setWhatsapp]=useState('');
  const [name, setName] = useState(''); const [salon, setSalon] = useState('');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const normalizedEmail = email.trim().toLowerCase();
  const [confirm, setConfirm] = useState(''); const [visible, setVisible] = useState(false);
  const [ref, setRef] = useState(()=>customer?captureCustomerReferral():captureReferral()); const [busy, setBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState<{ factorId: string; challengeId: string } | null>(null);
  const [mfaEnrollment, setMfaEnrollment] = useState<{ factorId: string; qrCode: string; secret: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [message, setMessage] = useState(() => readAuthUrlError(search, hash) || (loginParams.has('recovery') && !recovery ? 'Reset link expired or could not be verified. Request a new link using Forgot password.' : '')); const [confirmationPending, setConfirmationPending] = useState(false);
  const [message, setMessage] = useState(() => readAuthUrlError(search, hash) || (loginParams.has('recovery') && !recovery ? 'Reset link expired or could not be verified. Request a new link using Forgot password.' : ''));
  const [verificationEmail, setVerificationEmail] = useState('');
  const [otpToken, setOtpToken] = useState('');
  const [verificationError, setVerificationError] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendError, setResendError] = useState(false);
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [resendSeconds, setResendSeconds] = useState(0);
  const otpInput = useRef<HTMLInputElement>(null);
  const otpPending = Boolean(verificationEmail);
  const signupStartTracked = useRef(false);
  const verificationStartTracked = useRef(false);

  useEffect(() => {
    if (otpPending) {
      if (!verificationStartTracked.current) {
        trackNexoraFunnel('form_start', { form_type: 'account_signup_verification' });
        verificationStartTracked.current = true;
      }
      return;
    }
    verificationStartTracked.current = false;
    if (!signup || recovery) {
      signupStartTracked.current = false;
      return;
    }
    if (!signupStartTracked.current) {
      trackNexoraFunnel('form_start', {
        form_type: 'account_signup',
        plan_id: isPricingPlanId(pricingPlanId) ? pricingPlanId : undefined,
        billing_interval: isBillingInterval(pricingBilling) ? pricingBilling : 'annual',
      });
      signupStartTracked.current = true;
    }
  }, [signup, otpPending, recovery, pricingPlanId, pricingBilling]);

  const ownerSignup = signup && !customer && !recovery && !otpPending;
  const passwordLength = [...password].length;
  const ownerPasswordError = ownerSignup ? ownerSignupPasswordError(password, { email, name, salon }) : '';
  const showOwnerPasswordError = ownerSignup && Boolean(password && ownerPasswordError);
  const fullName = ownerSignup ? normalizeOwnerSignupName(name) : name.trim();
  const salonName = normalizeOwnerSignupName(salon);
  const [checkedNames, setCheckedNames] = useState<{ fullName: string; salonName: string; issues: OwnerSignupNameIssues }>();
  const nameIssues = checkedNames?.fullName === fullName && checkedNames.salonName === salonName
    ? checkedNames.issues : {};

  useEffect(() => {
    if (!ownerSignup || busy || (!fullName && !salonName)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkOwnerSignupNames(fullName, salonName).then(issues => {
        if (active) setCheckedNames({ fullName, salonName, issues });
      }).catch(() => {
        // The submit check reports lookup failures without allowing registration.
      });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [ownerSignup, busy, fullName, salonName]);

  const validateOwnerNames = async () => {
    if (!fullName || !salonName) throw new Error('Enter your full name and salon name.');
    const issues = await checkOwnerSignupNames(fullName, salonName);
    setCheckedNames({ fullName, salonName, issues });
    return !issues.fullName && !issues.salonName;
  };

  useEffect(() => {
    if (!resendAvailableAt) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((resendAvailableAt - Date.now()) / 1000));
      setResendSeconds(seconds);
      if (seconds === 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendAvailableAt]);

  const startResendCountdown = () => {
    setResendSeconds(RESEND_DELAY_SECONDS);
    setResendAvailableAt(Date.now() + RESEND_DELAY_SECONDS * 1000);
  };
  const updateOtp = (value: string) => {
    setOtpToken(value.replace(/\D/g, '').slice(0, 6));
    if (verificationError) {
      setVerificationError(false);
      setMessage('');
    }
  };
  const openVerification = (address: string) => {
    setVerificationEmail(address);
    setPassword('');
    setOtpToken('');
    setVerificationError(false);
    setResendError(false);
  };
  const closeVerification = () => {
    setVerificationEmail('');
    setOtpToken('');
    setVerificationError(false);
    setResendError(false);
    setResendAvailableAt(0);
    setResendSeconds(0);
    setMessage('');
  };

  const requestPasswordReset = async (isResend = false) => {
    const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo: `${origin}${redirectPath}${redirectPath.includes('?') ? '&' : '?'}recovery=1`,
    });
    if (emailRateLimited(error)) {
      startResendCountdown();
      throw new Error('A reset link was requested recently. Wait for the resend timer before trying again.');
    }
    if (error) throw error;
    setResetSent(true);
    startResendCountdown();
    setMessage(isResend
      ? 'A new reset link has been requested. Check Inbox, Spam or Promotions, and use only the newest email link.'
      : 'If an account exists for this email, a password reset link has been requested. Check Inbox, Spam or Promotions. You can resend it after the 60-second timer.');
  };

  const resendPasswordReset = async () => {
    if (busy || !resetSent || Date.now() < resendAvailableAt) return;
    setBusy(true);
    setMessage('');
    try {
      await requestPasswordReset(true);
    } catch (error) {
      setMessage(authErrorMessage(error, 'Could not request a new password reset link. Please try again shortly.'));
    } finally {
      setBusy(false);
    }
  };

  const normalizedRef = ref.trim().toUpperCase();
  const signupRedirect = invitationMode ? `${CUSTOMER_APP_PATH}?tab=rewards` : customer
    ? baseRedirectPath + (normalizedRef
      ? (baseRedirectPath.includes('?') ? '&' : '?') + 'customer_ref=' + encodeURIComponent(normalizedRef)
      : '')
    : redirectPath;
  const cleanOwnerAuthSearch = (() => {
    const q = new URLSearchParams(search);
    for (const k of ['ref', 'auth', 'code', 'state', 'error', 'error_code', 'error_description', 'type']) q.delete(k);
    const s = q.toString();
    return s ? '?' + s : '';
  })();
  const preserveOwnerAuthEntry = !customer && !loginParams.has('app') && (isAuthEntryPath(safePathname) || loginParams.has('auth') || loginParams.has('owner') || loginParams.has('panel'));
  const oauthFallbackPath = customer && signup ? baseRedirectPath : redirectPath;
  const authReturnPath = pricingReturnPath || (selectedTemplate ? redirectPath : preserveOwnerAuthEntry ? authCallbackPath(safePathname, cleanOwnerAuthSearch) : oauthFallbackPath);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    trackNexoraFunnel('form_submission', {
      form_type: otpPending ? 'account_signup_verification' : signup ? 'account_signup' : mode === 'forgot' ? 'password_reset' : 'sign_in',
      auth_method: 'email',
      plan_id: isPricingPlanId(pricingPlanId) ? pricingPlanId : undefined,
    });
    setBusy(true); setMessage(''); setVerificationError(false); setResendError(false);
    try {
      if (mfaEnrollment) {
        const code = mfaCode.trim();
        if (!/^\d{6,8}$/.test(code)) throw new Error('Enter the 6–8 digit code from your authenticator app.');
        const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: mfaEnrollment.factorId });
        if (challengeError) throw challengeError;
        const { error: verifyError } = await supabase.auth.mfa.verify({
          factorId: mfaEnrollment.factorId,
          challengeId: challenge.id,
          code,
        });
        if (verifyError) throw verifyError;
        setMfaEnrollment(null);
        setMfaCode('');
        location.assign(authReturnPath);
        return;
      }
      if (mfaChallenge) {
        const code = mfaCode.trim();
        if (!/^\d{6,8}$/.test(code)) throw new Error('Enter the 6–8 digit code from your authenticator app.');
        const { error } = await supabase.auth.mfa.verify({
          factorId: mfaChallenge.factorId,
          challengeId: mfaChallenge.challengeId,
          code,
        });
        if (error) throw error;
        setMfaChallenge(null);
        setMfaEnrollment(null);
        setMfaCode('');
        location.assign(authReturnPath);
        return;
      }
      if ((signup || recovery) && password.length < 12) throw new Error('Use a password with at least 12 characters.');
      if (otpPending) {
        if (!/^\d{6}$/.test(otpToken)) throw new Error('Enter the six-digit verification code.');
        const { data, error } = await supabase.auth.verifyOtp({
          email: verificationEmail,
          token: otpToken,
          type: 'signup',
        });
        if (error?.code === 'otp_expired') throw new Error('This code is incorrect or expired. Check the latest email or request a new code.');
        if (error) throw error;
        if (!data.session) throw new Error('Email verification did not create a session. Request a new code and try again.');
        trackNexoraFunnel('form_completion', {
          form_type: 'account_signup',
          auth_method: 'email',
          plan_id: isPricingPlanId(pricingPlanId) ? pricingPlanId : undefined,
          outcome: 'email_verified',
        });
        closeVerification();
        if (invitationMode) { clearCustomerReferral(); location.assign(`${CUSTOMER_APP_PATH}?tab=rewards`); return; }
        if (pricingReturnPath) { location.assign(pricingReturnPath); return; }
        location.assign(targetedAuthEntry ? redirectPath : await roleDestination(data.session.user.id));
        return;
      }
      if (ownerSignup && ownerPasswordError) throw new Error(ownerPasswordError);
      if (!ownerSignup && (signup || recovery) && password.length < 12) throw new Error('Use at least 12 characters for your password.');
      if (!ownerSignup && (signup || recovery) && new TextEncoder().encode(password).length > 72) throw new Error('Use a password of at most 72 bytes.');
      if (recovery) {
        if (password !== confirm) throw new Error('Passwords do not match.');
        const { error } = await supabase.auth.updateUser({ password }); if (error) throw error;
        sessionStorage.removeItem('studioflow_recovery');
        await supabase.auth.signOut({ scope: 'local' });
        location.assign(`${redirectPath}${redirectPath.includes('?') ? '&' : '?'}passwordUpdated=1`); return;
      }
      if (mode === 'forgot') {
        await requestPasswordReset(false);
        return;
      }
      if(signup&&customer&&(!whatsapp||!validCustomerWhatsApp(whatsapp)))throw new Error('Enter a valid 10-digit WhatsApp number. +91 is already added.');
      if(signup&&customer&&(!birthDate||!validCustomerBirthDate(birthDate)))throw new Error('Enter a valid date of birth from 1900 through today.');
      if (signup && normalizedRef) {
        const { data, error } = await supabase.rpc(customer?'studioflow_customer_validate_ref':'studioflow_validate_ref', { p_code: normalizedRef });
        if (error) throw new Error(error.message); if (!data) throw new Error('Referral code is invalid or inactive. Check it or leave it empty.');
      }
      if (ownerSignup && !await validateOwnerNames()) return;
      if(signup&&customer)rememberCustomerReferral(ref);
      if (signup && !customer) {
        localStorage.removeItem('studioflow_pending_ref');
        const url = new URL(location.href); url.searchParams.delete('ref'); history.replaceState(null, '', url);
        if (normalizedRef) localStorage.setItem('studioflow_pending_ref', normalizedRef);
      }
      if(invitationMode&&signup){const current=await supabase.auth.getSession();if(current.error)throw new Error(current.error.message);if(current.data.session){const out=await supabase.auth.signOut({scope:'local'});if(out.error)throw new Error(out.error.message);}}
      clearGoogleOAuthIntent();
      clearOAuthIntent();
      const result = signup ? await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${origin}${invitationMode?'/?app=1&tab=rewards':customer?baseRedirectPath+(normalizedRef?(baseRedirectPath.includes('?')?'&':'?')+'customer_ref='+encodeURIComponent(normalizedRef):''):redirectPath}`, data: { full_name: name.trim(), salon_name: salon.trim(), ...(customer?{customer_referral_code:normalizedRef,date_of_birth:birthDate||null,whatsapp_number:customerWhatsApp(whatsapp),whatsapp_welcome_opt_in:welcomeWhatsApp}:{referral_code:normalizedRef}), source: 'studioflow' } } }) : await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) throw new Error(result.error.message);
      if (!signup && result.data.session) {
        const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assuranceError) throw assuranceError;
        if (assurance?.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
          const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
          if (factorsError) throw factorsError;
          const verifiedTotp = factors?.totp?.find((factor) => factor.status === 'verified');
          if (!verifiedTotp) {
            const { data: enrollment, error: enrollmentError } = await supabase.auth.mfa.enroll({
              factorType: 'totp',
              friendlyName: 'NEXORA authenticator',
            });
            if (enrollmentError) throw enrollmentError;
            setMfaEnrollment({
              factorId: enrollment.id,
              qrCode: enrollment.totp.qr_code,
              secret: enrollment.totp.secret,
            });
            setMessage('Scan this QR code with an authenticator app, then enter its current code to finish setting up MFA.');
            return;
          }
          const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: verifiedTotp.id });
          if (challengeError) throw challengeError;
          setMfaChallenge({ factorId: verifiedTotp.id, challengeId: challenge.id });
          setMessage('Enter the current code from your authenticator app to finish signing in.');
          return;
        }
      const result = signup ? await supabase.auth.signUp({ email: normalizedEmail, password, options: { emailRedirectTo: `${origin}${signupRedirect}`, data: { full_name: fullName, ...(ownerSignup ? { salon_name: salonName } : {}), ...roleMetadata(role), ...(customer?{customer_referral_code:normalizedRef,date_of_birth:birthDate||null,whatsapp_number:customerWhatsApp(whatsapp),whatsapp_welcome_opt_in:welcomeWhatsApp}:{referral_code:normalizedRef}), source: 'studioflow' } } }) : await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
      if (signup && (
        result.error?.code === 'user_already_exists' ||
        result.error?.code === 'email_exists' ||
        (!result.error && !result.data.session && result.data.user?.identities?.length === 0)
      )) {
        // Supabase may mask an existing confirmed account as a signup response with no identities.
        closeVerification();
        setEmail(normalizedEmail);
        setPassword('');
        setVisible(false);
        setMode('signin');
        setMessage('This email address is already registered. Sign in below to continue.');
        trackNexoraFunnel('form_error', { form_type: 'account_signup', auth_method: 'email', error_code: 'email_already_registered' });
        return;
      }
      if (signup && authEmailDeliveryFailure(result.error)) {
        // Auth may have created the unconfirmed user before the email provider
        // failed. Keep the address on screen and offer the signup OTP resend
        // path instead of sending the customer back to a blank registration.
        openVerification(normalizedEmail);
        startResendCountdown();
        trackNexoraFunnel('form_error', { form_type: 'account_signup', auth_method: 'email', error_code: 'verification_email_delivery_unconfirmed' });
        setMessage('Your registration may be saved, but we could not confirm that the verification email was sent. Check Inbox, Spam and Promotions. After the timer, request a new code. If no pending registration is found, return and submit the form again.');
        return;
      }
      if (!signup && result.error?.code === 'email_not_confirmed') {
        openVerification(normalizedEmail);
        setMessage('Check your email for the latest code, or request a new one.');
        return;
      }
      if (result.error) {
        if (ownerSignup) {
          let issues = ownerSignupNameConflict(result.error);
          // GoTrue can mask a profile trigger constraint as a database error.
          if (!issues.fullName && !issues.salonName && (result.error.status === 500 || result.error.code === 'unexpected_failure')) {
            issues = await checkOwnerSignupNames(fullName, salonName).catch(() => ({}));
          }
          if (issues.fullName || issues.salonName) {
            setCheckedNames({ fullName, salonName, issues });
            return;
          }
        }
        throw result.error;
      }
      if (signup && result.data.session) {
        trackNexoraFunnel('form_completion', {
          form_type: 'account_signup',
          auth_method: 'email',
          plan_id: isPricingPlanId(pricingPlanId) ? pricingPlanId : undefined,
          outcome: 'session_created',
        });
      }
      const replaceLocation = (target: string) => {
        if (typeof location.replace === 'function') location.replace(target);
        else location.assign(target);
      };
      // Accounts created before the role selector have no stored role. Record the
      // card they just used, but never rewrite a role the account already has:
      // this session's card decides the destination, the profile keeps its history.
      const sessionUser = result.data.session?.user;
      if (sessionUser && !metadataRole(sessionUser.user_metadata)) {
        try { await supabase.auth.updateUser({ data: roleMetadata(role) }); } catch { /* routing must not depend on this */ }
      }
      // A customer never needs the owner workspace, so the customer app opens
      // instead of the workspace bootstrapping behind the login form.
      if (result.data.session && customer && !targetedAuthEntry) {
        replaceLocation(await roleDestination(sessionUser?.id));
        return;
      }
      // A brand-new owner with no finished website continues into the website
      // creation wizard; an owner who already has one keeps the in-place
      // workspace boot so the dashboard never reloads needlessly.
      if (result.data.session && signup && !customer && !targetedAuthEntry) {
        const destination = await roleDestination(sessionUser?.id);
        if (destination !== OWNER_DASHBOARD_PATH) { replaceLocation(destination); return; }
      }
      if(invitationMode&&result.data.session){clearCustomerReferral();location.assign(`${CUSTOMER_APP_PATH}?tab=rewards`);return;}
      if(result.data.session&&pricingReturnPath){location.assign(pricingReturnPath);return;}
      // Auto-confirmed owner sign-up with a chosen template but without ?create=1
      // normalises onto the template creation entry so OnboardingWizard seeds it.
      if(signup&&result.data.session&&!compact&&!customer&&!invitationMode&&selectedTemplate&&loginParams.get('create')!=='1'){replaceLocation(redirectPath);return;}
      // Owner sign-in from the plain /login, /sign-in or /sign-up entry on a platform host
      // replaces history with the home page (no Back-button loop). Storefront subdomains,
      // customer, invitation, template, pricing, workspace deep-link and ?app flows keep their targets.
      const currentLocation = typeof location === 'undefined' ? undefined : location;
      const storefrontHost = isStorefrontRootHost(currentLocation);
      const platformHost = isPlatformRootHost(currentLocation);
      if (!signup && result.data.session && !compact && !customer && !invitationMode && !selectedTemplate
        && !returnSlug && !safeRedirectPathOverride && platformHost && !storefrontHost
        && isPlainOwnerAuthLocation(safePathname, search)) {
        const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel(result.data.session.access_token);
        if (!assurance.error && (assurance.data.nextLevel !== 'aal2' || assurance.data.currentLevel === 'aal2')) {
          // Owners without a finished website land in the creation wizard, owners
          // who already published go straight to the workspace.
          replaceLocation(await roleDestination(result.data.session.user.id));
        }
        return;
      }
      if (signup && !result.data.session) {
        openVerification(normalizedEmail);
        startResendCountdown();
      }
    } catch (error) {
      if (otpPending) setVerificationError(true);
      trackNexoraFunnel('form_error', {
        form_type: otpPending ? 'account_signup_verification' : signup ? 'account_signup' : mode === 'forgot' ? 'password_reset' : 'sign_in',
        auth_method: 'email',
        error_code: otpPending ? 'verification_failed' : signup ? 'signup_rejected' : 'auth_request_failed',
      });
      setMessage(authErrorMessage(error, 'Could not complete this request. Please try again.'));
    }
    finally { setBusy(false); }
  };
  const signInWithGoogle = async () => {
    if (busy) return;
    if (signup) {
      trackNexoraFunnel('form_submission', {
        form_type: 'account_signup',
        auth_method: 'google',
        plan_id: isPricingPlanId(pricingPlanId) ? pricingPlanId : undefined,
      });
    }
    setBusy(true); setMessage('');
    try {
      if (signup) {
        if (!name.trim()) throw new Error('Enter your full name before continuing with Google.');
        if (customer && (!whatsapp || !validCustomerWhatsApp(whatsapp))) throw new Error('Enter a valid 10-digit WhatsApp number. +91 is already added.');
        if (customer && (!birthDate || !validCustomerBirthDate(birthDate))) throw new Error('Enter a valid date of birth from 1900 through today.');
        if (customer && welcomeWhatsApp) throw new Error('To request the automatic WhatsApp welcome message, use email sign-up. Turn off that option to continue with Google.');
        if (normalizedRef) {
          const { data, error } = await supabase.rpc(customer ? 'studioflow_customer_validate_ref' : 'studioflow_validate_ref', { p_code: normalizedRef });
          if (error) throw new Error(error.message);
          if (!data) throw new Error('Referral code is invalid or inactive. Check it or leave it empty.');
        }
        if (ownerSignup && !await validateOwnerNames()) return;
        if (customer) {
          // Keep Google signup referrals only in the short-lived OAuth intent.
          // CustomerReferralBridge must not claim it before we know this is a new user.
          clearCustomerReferral();
        } else {
          try { localStorage.removeItem('studioflow_pending_ref'); } catch {}
          if (typeof location !== 'undefined' && location.href && typeof history !== 'undefined') {
            const url = new URL(location.href);
            url.searchParams.delete('ref');
            history.replaceState(null, '', url);
          }
          if (normalizedRef) {
            try { localStorage.setItem('studioflow_pending_ref', normalizedRef); } catch {}
          }
        }
      }
      if (invitationMode) {
        const current = await supabase.auth.getSession();
        if (current.error) throw new Error(current.error.message);
        if (current.data.session) {
          const out = await supabase.auth.signOut({ scope: 'local' });
          if (out.error) throw new Error(out.error.message);
        }
      }
      saveGoogleOAuthIntent({
        role: customer ? 'customer' : 'owner',
        mode: signup ? 'signup' : 'signin',
        fullName: signup ? fullName : '',
        salonName: signup && !customer ? salonName : '',
        dateOfBirth: signup && customer ? birthDate : '',
        whatsappNumber: signup && customer ? customerWhatsApp(whatsapp) || '' : '',
        referralCode: signup && customer ? normalizedRef : '',
        welcomeWhatsApp: false,
      });
      const targetPath = invitationMode ? `${CUSTOMER_APP_PATH}?tab=rewards` : authReturnPath;
      saveOAuthIntent({
        path: targetPath,
        flow: invitationMode ? 'invite' : loginParams.has('app') ? 'app' : customer ? 'customer' : 'owner',
      });
      const redirectTo = location.origin + (invitationMode ? `${CUSTOMER_APP_PATH}?tab=rewards` : authReturnPath);
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, queryParams: { prompt: 'select_account' } },
      });
      if (error) throw new Error(error.message);
      if (!data?.url) setBusy(false);
    } catch (error) {
      clearGoogleOAuthIntent();
      clearOAuthIntent();
      if (signup) trackNexoraFunnel('form_error', { form_type: 'account_signup', auth_method: 'google', error_code: 'oauth_start_failed' });
      setMessage(error instanceof Error ? error.message : (typeof (error as { message?: unknown })?.message === 'string' && (error as { message: string }).message) || 'Google sign-in could not start. Please try again.');
      setBusy(false);
    }
  };
  const resend = async () => {
    if (busy || !verificationEmail || Date.now() < resendAvailableAt) return;
    setBusy(true); setResending(true); setMessage(''); setVerificationError(false); setResendError(false);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: verificationEmail,
        options: { emailRedirectTo: `${origin}${signupRedirect}` },
      });
      if (emailRateLimited(error)) {
        startResendCountdown();
        throw new Error('A code was requested recently. Wait for the timer before trying again.');
      }
      if (error) throw error;
      setOtpToken('');
      startResendCountdown();
      setMessage('A new verification code has been requested. Check Inbox, Spam and Promotions, and use only the newest code.');
      otpInput.current?.focus();
    } catch (error) {
      setResendError(true);
      setMessage(authErrorMessage(error, 'Could not request a new code. Please try again.'));
    } finally {
      setResending(false);
      setBusy(false);
    }
  };
  const showRoleSelector = !compact && !invitationMode && !otpPending && !recovery && mode !== 'forgot' && !pricingReturnPath;
  const showCustomerBanner = !compact && !customerMode && !customer && !invitationMode && !otpPending && !recovery && mode !== 'forgot';
  const standardSignIn = !compact && !recovery && mode === 'signin' && !customer;
  const pageHeading = otpPending ? 'Verify your email address' : recovery ? 'Choose a new password' : mode === 'forgot' ? 'Reset your password' : signup ? customer ? 'Create your customer account' : 'Create your salon account' : standardSignIn ? 'Sign in to NEXORA Salon OS.' : 'Welcome back';
  const pageDescription = otpPending ? '' : recovery ? 'Enter and confirm your new password to securely update your account.' : mode === 'forgot' ? 'Enter your registered email. We will send you a link to choose a new password. Check your inbox and spam folder.' : customer ? 'Sign in to book appointments and manage your bookings.' : standardSignIn ? 'Sign in to access your existing salon website, team and business information, with your account data available across devices.' : 'Your website, team and business data stay with your account across devices.';
  return <>
    {showCustomerBanner && <div className="w-full min-w-0 border-b border-slate-200 bg-white px-4 py-2 text-center text-sm" data-testid="auth-customer-banner">
      <p className="text-slate-700">Looking for a salon appointment?</p>
      <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-2">
        <button type="button" data-testid="auth-customer-banner-switch" onClick={() => chooseRole('customer')} className="inline-flex min-h-11 items-center justify-center px-1 font-semibold text-violet-600 underline underline-offset-4">Sign in as a customer</button>
        <span aria-hidden="true" className="text-slate-400">or</span>
        <a className="inline-flex min-h-11 items-center justify-center px-1 font-semibold text-violet-600 underline underline-offset-4" href={CUSTOMER_APP_PATH}>open the Nexora Customer App →</a>
      </div>
    </div>}
  <main className={compact ? '' : 'min-h-screen bg-[#f9f9ff] px-4 py-12 flex items-center justify-center'}>
    <section className="workspace-card w-full max-w-lg">
      <p className="eyebrow">NEXORA · Salon OS</p><h1 className="text-3xl font-bold mb-2">{pageHeading}</h1>
      <p className="muted mb-5">{pageDescription}</p>
      {!recovery && mode !== 'forgot' && !mfaChallenge && !mfaEnrollment && <div className="flex gap-3 mb-5"><button data-testid="auth-mode-signin" disabled={busy} type="button" className={signup ? 'secondary-action' : 'primary-action'} onClick={() => { setMode('signin'); setMessage(''); }}>Sign in</button><button data-testid="auth-mode-signup" disabled={busy} type="button" className={signup ? 'primary-action' : 'secondary-action'} onClick={() => { setMode('signup'); setMessage(''); }}>Sign up</button></div>}
      {!recovery && loginParams.has('passwordUpdated') && <p role="status" className="mb-4 rounded-lg bg-green-50 p-3 text-green-900">Password updated successfully. Sign in with your new password.</p>}
      {!recovery && mode !== 'forgot' && !signup && !mfaChallenge && !mfaEnrollment && <>
      <p className="eyebrow">NEXORA · Salon OS</p>
      {otpPending && <div className="my-4 inline-flex size-12 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><MailCheck aria-hidden="true" size={24} /></div>}
      <h1 className="text-3xl font-bold mb-2">{pageHeading}</h1>
      {pageDescription && <p className="muted mb-5">{pageDescription}</p>}
      {showRoleSelector && <fieldset className="mb-5 min-w-0" data-testid="auth-role-selector">
        <legend className="mb-2 block text-sm font-semibold">Select your role</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {AUTH_ROLE_OPTIONS.map((option) => {
            const active = role === option.role;
            return (
              <label
                key={option.role}
                data-testid={`auth-role-${option.role}`}
                data-selected={active ? 'true' : 'false'}
                className={`flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${active ? 'border-violet-600 bg-violet-50' : 'border-slate-200 bg-white hover:border-slate-300'} ${busy ? 'opacity-70' : ''}`}
              >
                <input
                  type="radio"
                  name="auth-role"
                  value={option.role}
                  className="mt-1 h-4 w-4 accent-violet-600"
                  checked={active}
                  disabled={busy}
                  aria-describedby={`auth-role-${option.role}-hint`}
                  onChange={() => chooseRole(option.role)}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">{option.title}</span>
                  <span id={`auth-role-${option.role}-hint`} className="block text-xs text-slate-600">{option.subtitle}</span>
                </span>
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-slate-600" data-testid="auth-role-summary">
          {customer
            ? 'Customer accounts book appointments with salons and open the Nexora Customer App after sign-in.'
            : 'Salon owner accounts create and publish a salon website, then land in the owner workspace.'}
        </p>
      </fieldset>}
      {!otpPending && !recovery && mode !== 'forgot' && <div className="flex gap-3 mb-5"><button data-testid="auth-mode-signin" disabled={busy} type="button" className={signup ? 'secondary-action' : 'primary-action'} onClick={() => { setMode('signin'); closeVerification(); }}>Sign in</button><button data-testid="auth-mode-signup" disabled={busy} type="button" className={signup ? 'primary-action' : 'secondary-action'} onClick={() => { setMode('signup'); closeVerification(); }}>Sign up</button></div>}
      {!otpPending && !recovery && loginParams.has('passwordUpdated') && <p role="status" className="mb-4 rounded-lg bg-green-50 p-3 text-green-900">Password updated successfully. Sign in with your new password.</p>}
      {!otpPending && !recovery && mode !== 'forgot' && !signup && <>
        <button type="button" disabled={busy} onClick={() => void signInWithGoogle()} className="secondary-action w-full justify-center mb-3">
          <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.46 13.72 17.74 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.9c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.38 38.05 46.98 31.95 46.98 24.55Z"/><path fill="#FBBC05" d="M10.54 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.98-6.19Z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.73-6c-2.14 1.44-4.88 2.3-8.17 2.3-6.26 0-11.54-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/></svg>
          Continue with Google
        </button>
        <p className="text-center text-xs text-slate-500 mb-4">or use email</p>
      </>}
      <form
        onSubmit={submit}
        onInvalidCapture={(event) => {
          const target = event.target;
          const field = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
            ? target.name || target.id
            : 'unknown';
          trackNexoraFunnel('form_validation_error', {
            form_type: otpPending ? 'account_signup_verification' : signup ? 'account_signup' : mode === 'forgot' ? 'password_reset' : 'sign_in',
            field: field || 'unknown',
            error_code: 'native_constraint',
          });
        }}
        className="space-y-4"
        aria-busy={busy}
      >
        {otpPending ? <>
          <p className="break-words text-sm text-slate-700">Enter the six-digit code for <strong>{verificationEmail}</strong>.</p>
          <div>
            <label htmlFor={otpId} className="block font-semibold">Verification code</label>
            <input
              id={otpId}
              ref={otpInput}
              data-testid="auth-email-otp"
              className="workspace-input mt-2 text-center font-mono text-2xl font-semibold tracking-[0.4em]"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              pattern="[0-9]{6}"
              maxLength={6}
              required
              readOnly={busy}
              value={otpToken}
              onChange={e => updateOtp(e.target.value)}
              onPaste={e => {
                e.preventDefault();
                updateOtp(e.clipboardData.getData('text'));
              }}
              aria-invalid={verificationError}
              aria-describedby={message ? `${otpId}-help ${otpId}-message` : `${otpId}-help`}
            />
          </div>
          {message && <p id={`${otpId}-message`} data-testid="auth-message" role={verificationError || resendError ? 'alert' : 'status'} className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{message}</p>}
          <button data-testid="auth-submit" type="submit" disabled={busy || !/^\d{6}$/.test(otpToken)} className="primary-action min-h-11 w-full justify-center disabled:opacity-60">{busy && !resending ? 'Verifying…' : 'Verify email'}</button>
          <div className="space-y-1 border-t border-slate-200 pt-3">
            <p id={`${otpId}-help`} className="text-sm text-slate-600">No email yet? Check Inbox, Spam and Promotions for NEXORA SalonOS. Use the newest code or request another after the timer.</p>
            <div className="flex flex-wrap gap-x-5">
              <button type="button" disabled={busy || resendSeconds > 0} className="min-h-11 text-sm font-semibold text-violet-700 underline underline-offset-4 disabled:opacity-60" onClick={() => void resend()}>{resending ? 'Sending code…' : resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend verification code'}</button>
              <button type="button" disabled={busy} className="min-h-11 text-sm font-semibold text-slate-700 underline underline-offset-4 disabled:opacity-60" onClick={closeVerification}>Change email address</button>
            </div>
          </div>
        </> : <>
        {signup && !recovery && <>
          <label htmlFor={fullNameId} className="block">Full name
            <input id={fullNameId} data-testid="auth-full-name" className="workspace-input"
              autoComplete="name" maxLength={150} value={name} disabled={busy} required
              aria-invalid={ownerSignup && Boolean(nameIssues.fullName)}
              aria-describedby={ownerSignup && nameIssues.fullName ? fullNameId + '-error' : undefined}
              onChange={e => setName(e.target.value)} />
          </label>
          {ownerSignup && nameIssues.fullName && <p id={fullNameId + '-error'} role="alert" className="text-sm text-red-700">{nameIssues.fullName}</p>}
          {!customer && <>
            <label htmlFor={salonNameId} className="block">Salon name
              <input id={salonNameId} data-testid="auth-salon-name" className="workspace-input"
                maxLength={150} value={salon} disabled={busy} required
                aria-invalid={Boolean(nameIssues.salonName)}
                aria-describedby={nameIssues.salonName ? salonNameId + '-error' : undefined}
                onChange={e => setSalon(e.target.value)} />
            </label>
            {nameIssues.salonName && <p id={salonNameId + '-error'} role="alert" className="text-sm text-red-700">{nameIssues.salonName}</p>}
          </>}
        </>}
        {signup&&customer&&!recovery&&<label className="block">Date of Birth<input data-testid="auth-dob" className="workspace-input" type="date" required autoComplete="bday" min="1900-01-01" max={customerToday()} value={birthDate} onChange={e=>setBirthDate(e.target.value)}/><small>Your date of birth stays private and is not shared with your inviter.</small></label>}
        {signup&&customer&&!recovery&&<label className="block">WhatsApp number<div className="flex items-center gap-2"><span aria-label="India country code" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 font-semibold">+91</span><input data-testid="auth-whatsapp" className="workspace-input flex-1 min-w-0" type="tel" required minLength={10} pattern="[1-9][0-9]{9}" inputMode="numeric" autoComplete="tel-national" placeholder="10-digit WhatsApp number" aria-label="WhatsApp number" maxLength={16} value={whatsapp} onChange={e=>setWhatsapp(whatsappNational(e.target.value))}/></div><small>Your number stays private and is not shared with your inviter.</small></label>}
        {!recovery && !mfaChallenge && !mfaEnrollment && <label className="block">Email<input data-testid="auth-email" className="workspace-input" type="email" autoComplete="email" required value={email} onChange={e => { setEmail(e.target.value); setResetSent(false); }} /></label>}
        {!mfaChallenge && !mfaEnrollment && (recovery || mode !== 'forgot') && <div>
          <div className="flex items-center justify-between gap-3"><label htmlFor={passwordId}>{recovery ? 'New password' : 'Password'}</label>{!recovery && mode === 'signin' && <button type="button" disabled={busy} className="text-sm font-semibold text-violet-700 underline underline-offset-4 py-2" onClick={() => { setMode('forgot'); setMessage(''); setResetSent(false); }}>Forgot password?</button>}</div>
          <div className="relative"><input data-testid="auth-password" id={passwordId} className="workspace-input" style={{paddingRight:52}} type={visible ? 'text' : 'password'} minLength={signup || recovery ? 12 : 6} autoComplete={signup || recovery ? 'new-password' : 'current-password'} required value={password} onChange={e => setPassword(e.target.value)} /><button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} aria-controls={passwordId} title={visible ? 'Hide password' : 'Show password'} className="absolute right-1 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:text-violet-700 focus-visible:outline-2 focus-visible:outline-violet-600" onClick={() => setVisible(v => !v)}>{visible ? <EyeOff size={20} aria-hidden="true"/> : <Eye size={20} aria-hidden="true"/>}</button></div>
        </div>}
        {(signup || recovery) && <small className="block text-slate-500">Use at least 12 characters for a stronger password.</small>}
        {recovery && <div><label htmlFor={confirmId}>Confirm new password</label><div className="relative"><input id={confirmId} className="workspace-input" style={{paddingRight:52}} type={confirmVisible ? 'text' : 'password'} minLength={12} autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} /><button type="button" aria-label={confirmVisible ? 'Hide confirm password' : 'Show confirm password'} aria-pressed={confirmVisible} aria-controls={confirmId} title={confirmVisible ? 'Hide confirm password' : 'Show confirm password'} className="absolute right-1 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:text-violet-700 focus-visible:outline-2 focus-visible:outline-violet-600" onClick={() => setConfirmVisible(v => !v)}>{confirmVisible ? <EyeOff size={20} aria-hidden="true"/> : <Eye size={20} aria-hidden="true"/>}</button></div></div>}
        {signup && !recovery && <label className="block">Referral code <span className="text-gray-400">(optional)</span><input className="workspace-input" maxLength={32} value={ref} onChange={e => setRef(e.target.value.toUpperCase())} /><small>{customer?'Your name, join date and referral progress will be visible to your inviter. Email, phone and photos stay private.':'Referral attribution is saved after you sign in.'}</small></label>}
        {!recovery && <label className="block">Email<input data-testid="auth-email" className="workspace-input" type="email" autoComplete="email" required value={email} onChange={e => { setEmail(e.target.value); setResetSent(false); setResendAvailableAt(0); setResendSeconds(0); setMessage(''); }} /></label>}
        {(recovery || mode !== 'forgot') && <div>
          <div className="flex items-center justify-between gap-3"><label htmlFor={passwordId}>{recovery ? 'New password' : 'Password'}</label>{!recovery && mode === 'signin' && <button type="button" disabled={busy} className="text-sm font-semibold text-violet-700 underline underline-offset-4 py-2" onClick={() => { setMode('forgot'); setMessage(''); setResetSent(false); }}>Forgot password?</button>}</div>
          <div className="relative"><input data-testid="auth-password" id={passwordId} className="workspace-input" style={{paddingRight:52}} type={visible ? 'text' : 'password'} minLength={ownerSignup ? ownerPasswordMinimum : signup || recovery ? 12 : undefined} aria-describedby={ownerSignup ? passwordId + '-guide' + (showOwnerPasswordError ? ' ' + passwordId + '-error' : '') : undefined} aria-invalid={ownerSignup ? showOwnerPasswordError : undefined} autoComplete={signup || recovery ? 'new-password' : 'current-password'} required value={password} onChange={e => setPassword(e.target.value)} /><button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} aria-controls={passwordId} title={visible ? 'Hide password' : 'Show password'} className="absolute right-1 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:text-violet-700 focus-visible:outline-2 focus-visible:outline-violet-600" onClick={() => setVisible(v => !v)}>{visible ? <EyeOff size={20} aria-hidden="true"/> : <Eye size={20} aria-hidden="true"/>}</button></div>
          {ownerSignup && <div id={passwordId + '-guide'} className="mt-2 space-y-1 text-xs leading-relaxed text-slate-600">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="font-semibold text-slate-700">How to create a password</span>
              <span data-testid="auth-password-count">{passwordLength}/{ownerPasswordMinimum} characters minimum</span>
            </div>
            <p>Use 12 or more characters. Combine unrelated words with uppercase and lowercase letters, numbers, and a symbol.</p>
            <p>Examples only{ownerPasswordExamples.map(example => <code key={example} className="ml-2 inline-block rounded bg-slate-100 px-1">{example}</code>)}</p>
          </div>}
          {showOwnerPasswordError && <p id={passwordId + '-error'} data-testid="auth-password-error" className="mt-2 text-sm text-red-700">{ownerPasswordError}</p>}
        </div>}
        {recovery && <div><label htmlFor={confirmId}>Confirm new password</label><div className="relative"><input id={confirmId} className="workspace-input" style={{paddingRight:52}} type={confirmVisible ? 'text' : 'password'} minLength={12} autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} /><button type="button" aria-label={confirmVisible ? 'Hide confirm password' : 'Show confirm password'} aria-pressed={confirmVisible} aria-controls={confirmId} title={confirmVisible ? 'Hide confirm password' : 'Show confirm password'} className="absolute right-1 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:text-violet-700 focus-visible:outline-2 focus-visible:outline-violet-600" onClick={() => setConfirmVisible(v => !v)}>{confirmVisible ? <EyeOff size={20} aria-hidden="true"/> : <Eye size={20} aria-hidden="true"/>}</button></div></div>}
        {signup && !recovery && (!customer || Boolean(ref.trim())) && <label className="block">Referral code <span className="text-gray-400">(optional)</span><input className="workspace-input" maxLength={32} value={ref} onChange={e => setRef(e.target.value.toUpperCase())} /><small>{customer?'This inviter code stays attached to your account after you sign in.':'Referral attribution is saved after you sign in.'}</small></label>}
        {signup&&customer&&!recovery&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={welcomeWhatsApp} onChange={e=>setWelcomeWhatsApp(e.target.checked)} className="mt-1"/><span>Request my Nexora welcome message on WhatsApp after email confirmation, with my User ID, login link and referral link. My password will not be sent.</span></label>}
      {!recovery && mode !== 'forgot' && signup && !mfaChallenge && !mfaEnrollment && <>
        <button type="button" disabled={busy} onClick={() => void signInWithGoogle()} className="secondary-action w-full justify-center mb-3">
          <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.46 13.72 17.74 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.9c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.38 38.05 46.98 31.95 46.98 24.55Z"/><path fill="#FBBC05" d="M10.54 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.98-6.19Z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.73-6c-2.14 1.44-4.88 2.3-8.17 2.3-6.26 0-11.54-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/></svg>
          Continue with Google
        </button>
        <p className="text-center text-xs text-slate-500 mb-4">or use email</p>
      </>}
        {mfaEnrollment && <div className="space-y-2 rounded-lg border p-3"><p className="text-sm font-medium">Set up authenticator app</p><img data-testid="auth-mfa-qr" src={mfaEnrollment.qrCode} alt="Authenticator enrollment QR code" className="mx-auto h-44 w-44" /><p className="text-xs text-slate-500">Can't scan the QR? Enter this setup key manually:</p><code className="block break-all text-sm">{mfaEnrollment.secret}</code></div>}
        {(mfaChallenge || mfaEnrollment) && <label className="block">Authenticator code<input data-testid="auth-mfa-code" className="workspace-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" maxLength={8} required value={mfaCode} onChange={e => setMfaCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))} /><small>Enter the current code from your authenticator app.</small></label>}
        {message && <p data-testid="auth-message" role="status" className="text-sm p-3 rounded-lg bg-amber-50 text-amber-900">{message}</p>}
        <button data-testid="auth-submit" disabled={busy || (mode === 'forgot' && resetSent)} className="primary-action w-full justify-center disabled:opacity-60">{busy ? 'Please wait…' : (mfaChallenge || mfaEnrollment) ? 'Verify code' : recovery ? 'Save new password' : mode === 'forgot' ? resetSent ? 'Reset link requested — check email' : 'Send reset link' : signup ? 'Create account' : 'Sign in'}</button>
        {!recovery && mode === 'forgot' && <button type="button" disabled={busy} className="secondary-action w-full justify-center" onClick={() => { setMode('signin'); setMessage(''); setResetSent(false); }}>Back to sign in</button>}
        {confirmationPending && signup && <button type="button" disabled={busy} className="secondary-action" onClick={() => void resend()}>Resend confirmation email</button>}
        <button data-testid="auth-submit" disabled={busy || (mode === 'forgot' && (resetSent || resendSeconds > 0))} className="primary-action w-full justify-center disabled:opacity-60">{busy ? 'Please wait…' : recovery ? 'Save new password' : mode === 'forgot' ? resetSent ? 'Reset link requested' : resendSeconds > 0 ? `Try again in ${resendSeconds}s` : 'Send reset link' : signup ? 'Create account' : 'Sign in'}</button>
        {!recovery && mode === 'forgot' && !resetSent && resendSeconds > 0 && <p role="status" className="text-center text-sm text-slate-600">Email requests are temporarily limited. You can try again in {resendSeconds} seconds.</p>}
        {!recovery && mode === 'forgot' && resetSent && <div className="text-center text-sm text-slate-600">
          <p className="mb-2">Didn’t receive the email? Check Spam or Promotions, then resend after the timer. Use only the newest reset link.</p>
          <button type="button" data-testid="auth-reset-resend" disabled={busy || resendSeconds > 0} className="min-h-11 font-semibold text-violet-700 underline underline-offset-4 disabled:opacity-60" onClick={() => void resendPasswordReset()}>
            {busy ? 'Sending new link…' : resendSeconds > 0 ? `Resend link in ${resendSeconds}s` : 'Resend reset link'}
          </button>
        </div>}
        {!recovery && mode === 'forgot' && <button type="button" disabled={busy} className="secondary-action w-full justify-center" onClick={() => { setMode('signin'); setMessage(''); setResetSent(false); setResendAvailableAt(0); setResendSeconds(0); }}>Back to sign in</button>}
        </>}
      </form>
    </section>
  </main>
  </>;
}
