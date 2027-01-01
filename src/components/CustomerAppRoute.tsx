import React, {useCallback, useState} from 'react';
import { AuthPage } from './AuthPage';
import { customerBookingReturnPath } from '../lib/bookingDeepLink';
import { CustomerApp } from './CustomerApp';
import { useAuthSession } from '../lib/useAuthSession';
import { AuthMfaChallenge } from './AuthMfa';
import {SkeletonDashboard} from './loaders/NexoraLoaders';

/**
 * The standalone Customer App entry owns its customer auth session. Keeping
 * this adapter in a route-only lazy chunk prevents public marketing pages from
 * importing the customer Supabase session machinery or the owner workspace.
 */
export function CustomerAppRoute() {
  const [recovery, setRecovery] = useState(() => {
    try { return sessionStorage.getItem('studioflow_customer_recovery') === '1'
      || new URLSearchParams(location.search).has('recovery')
      || new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery'; }
    catch { return false; }
  });
  const onRecovery = useCallback(() => {
    try { sessionStorage.setItem('studioflow_customer_recovery', '1'); } catch { /* storage may be unavailable */ }
    setRecovery(true);
  }, []);
  const { session, ready, mfa, retryMfa } = useAuthSession(onRecovery);

  if (mfa) return <AuthMfaChallenge error={mfa.error} retry={retryMfa} customerMode />;

  if (!ready) {
    return (
      <main className="min-h-screen bg-white px-4 py-8 text-slate-700">
        <SkeletonDashboard label="Opening Nexora Customer App" />
      </main>
    );
  }

  if (recovery && session) return <AuthPage recovery customerMode
    redirectPathOverride={customerBookingReturnPath(location.search) || '/customer-app'}
    onRecovered={() => { try { sessionStorage.removeItem('studioflow_customer_recovery'); } catch { /* storage may be unavailable */ } setRecovery(false); }} />;
  return <CustomerApp session={session} />;
}
