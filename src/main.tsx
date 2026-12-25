import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { customerHomePath } from './lib/bookingDeepLink';
import './index.css';

// Preserve the existing landing/workspace entry while routing the standalone
// customer surface through its session-aware adapter. Never rewrite the URL:
// its validated booking and site hints are consumed by the customer app.
const AppRouter = lazy(() => import('./AppRouter').then(({ AppRouter }) => ({ default: AppRouter })));
const PublishedSalon = lazy(() => import('./PublishedSalonHydrationApp').then(({ PublishedSalonHydrationApp }) => ({ default: PublishedSalonHydrationApp })));
const customerPath = window.location.pathname.replace(/\/+$/, '') === '/customer-app';
const homePath = customerHomePath(window.location.search);
const salonSlug = window.location.pathname === '/' && homePath !== '/' ? new URLSearchParams(homePath.slice(2)).get('site') || '' : '';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {customerPath ? (
      <Suspense fallback={<p role="status">Opening Nexora…</p>}><AppRouter /></Suspense>
    ) : salonSlug ? (
      <Suspense fallback={<p role="status">Loading salon website…</p>}><PublishedSalon slugOverride={salonSlug} /></Suspense>
    ) : <App />}
  </React.StrictMode>
);
