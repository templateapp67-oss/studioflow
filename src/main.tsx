import React, { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { DebugBoundary } from './components/DebugBoundary';
import { installScreenRecovery } from './lib/loadScreen';
import { registerCustomerPwa } from './lib/customerPwa';
import { installClientErrorReporting } from './lib/reportError';
import './index.css';

const AppUpdateManager = lazy(() =>
  import('./components/AppUpdateManager').then((module) => ({ default: module.AppUpdateManager })),
);

/** Mount client-only update polling after hydration, without dropping it on public routes. */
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
async function mountApplicationRouter(rootElement: HTMLElement): Promise<void> {
  const { AppRouter, requiresFullApplication, preparePublicRoute } = await import('./AppRouter');
  const content = (
    <StrictMode>
      <DebugBoundary>
        <AppRouter />
      </DebugBoundary>
      <AppUpdateManagerAfterHydration />
    </StrictMode>
  );
  const canHydrate = rootElement.hasChildNodes()
    && (!requiresFullApplication(window.location));

  if (canHydrate) {
    try {
      await preparePublicRoute(
        window.location.pathname,
        document.querySelector<HTMLMetaElement>('meta[name="nexora-route-module"]')?.content,
      );
      if (!rootElement.isConnected || document.getElementById('root') !== rootElement) return;
      hydrateRoot(rootElement, content, {
        onRecoverableError(error) {
          console.error('[NEXORA] Recoverable public route hydration error', error);
        },
      });
    } catch (error) {
      console.error('[NEXORA] Public route hydration failed', error);
      if (!rootElement.isConnected || document.getElementById('root') !== rootElement) return;
      rootElement.replaceChildren();
      createRoot(rootElement).render(content);
    }
    return;
  }

  if (rootElement.hasChildNodes()) rootElement.replaceChildren();
  createRoot(rootElement).render(content);
}

if (rootElement) {
  const hasPublishedSalonSsr = Boolean(document.getElementById('nexora-published-site-data'));

  if (hasPublishedSalonSsr) {
    // A published storefront already has its own SSR markup and hydration entry.
    // Keep AppRouter and the platform homepage out of this route's critical path.
    void import('./PublishedSalonHydrationApp')
      .then(({ PublishedSalonHydrationApp }) => {
        if (!rootElement.isConnected || document.getElementById('root') !== rootElement) return;
        hydrateRoot(
          rootElement,
          <StrictMode>
            <DebugBoundary>
              <PublishedSalonHydrationApp />
            </DebugBoundary>
            <AppUpdateManagerAfterHydration />
          </StrictMode>,
          {
            onRecoverableError(error, errorInfo) {
              console.error('[NEXORA] Recoverable SSR hydration error', {
                message: error instanceof Error ? error.message : String(error),
                componentStack: errorInfo.componentStack || '',
                cause: error instanceof Error ? error.cause : undefined,
              });
            },
          },
        );
      })
      .catch((error) => {
        console.error('[NEXORA] Published salon hydration failed; mounting the platform app.', error);
        void mountApplicationRouter(rootElement).catch((fallbackError) => {
          console.error('[NEXORA] Platform app fallback failed', fallbackError);
        });
      });
  } else {
    // Non-storefront routes retain their existing router and hydration behavior.
    void mountApplicationRouter(rootElement).catch((error) => {
      console.error('[NEXORA] Application router failed to load', error);
    });
  }
}
