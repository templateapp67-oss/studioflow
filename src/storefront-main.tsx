import React, { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { PublishedSalonHydrationApp } from './PublishedSalonHydrationApp';
import { DebugBoundary } from './components/DebugBoundary';
import { installScreenRecovery } from './lib/loadScreen';
import { registerCustomerPwa } from './lib/customerPwa';
import { installClientErrorReporting } from './lib/reportError';
import './index.css';

const AppUpdateManager = lazy(() =>
  import('./components/AppUpdateManager').then((module) => ({ default: module.AppUpdateManager })),
);

function AppUpdateManagerAfterHydration() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  return ready ? (
    <Suspense fallback={null}>
      <AppUpdateManager />
    </Suspense>
  ) : null;
}

installScreenRecovery();
installClientErrorReporting();
registerCustomerPwa();

const rootElement = document.getElementById('root');
if (rootElement) {
  const hasPublishedSalonSsr = Boolean(document.getElementById('nexora-published-site-data'));
  const app = (
    <StrictMode>
      <DebugBoundary>
        <PublishedSalonHydrationApp />
      </DebugBoundary>
      <AppUpdateManagerAfterHydration />
    </StrictMode>
  );

  if (hasPublishedSalonSsr && rootElement.hasChildNodes()) {
    hydrateRoot(rootElement, app, {
      onRecoverableError(error, errorInfo) {
        console.error('[NEXORA] Recoverable published storefront hydration error', {
          message: error instanceof Error ? error.message : String(error),
          componentStack: errorInfo.componentStack || '',
          cause: error instanceof Error ? error.cause : undefined,
        });
      },
    });
  } else {
    // The storefront shell is emitted only by the published SSR handler. Keep
    // a graceful failure state rather than importing the platform router into
    // this entry's normal dependency graph.
    console.error('[NEXORA] Published storefront hydration payload is missing.');
    if (rootElement.hasChildNodes()) rootElement.replaceChildren();
    createRoot(rootElement).render(
      <main role="status" className="min-h-screen p-6">
        This salon website could not be loaded. Please refresh the page.
      </main>,
    );
  }
}
