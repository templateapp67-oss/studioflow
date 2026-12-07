import React from 'react';
import { CustomerApp } from './CustomerApp';
import { useAuthSession } from '../lib/useAuthSession';

/**
 * The standalone Customer App entry owns its customer auth session. Keeping
 * this adapter in a route-only lazy chunk prevents public marketing pages from
 * importing the customer Supabase session machinery or the owner workspace.
 */
export function CustomerAppRoute() {
  const { session, ready } = useAuthSession();

  if (!ready) {
    return (
      <main className="grid min-h-screen place-items-center bg-white px-6 text-center text-sm font-semibold text-slate-700" role="status">
        Opening Nexora…
      </main>
    );
  }

  return <CustomerApp session={session} />;
}
