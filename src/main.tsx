import React, { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { AppRouter, requiresFullApplication, preparePublicRoute } from './AppRouter';
import { DebugBoundary } from './components/DebugBoundary';
import { installScreenRecovery } from './lib/loadScreen';
import { registerCustomerPwa } from './lib/customerPwa';
import { installClientErrorReporting } from './lib/reportError';
import './index.css';
import './styles/nexora-tactile.css';
import './styles/nexora-voice-ui.css';
import './components/LinkReveal.css';
import './components/StarBorder.css';
import './components/PeekRating.css';
import './components/FoldSend.css';
import './components/RubberSegment.css';
import './components/loaders/NexoraLoaders.css';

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
if (rootElement) {
  const hasPublishedSalonSsr = Boolean(document.getElementById('nexora-published-site-data'));
  const canHydrate = rootElement.hasChildNodes()
    && (!requiresFullApplication(window.location) || hasPublishedSalonSsr);

  const content = (
    <StrictMode>
      <DebugBoundary>
        <AppRouter />
      </DebugBoundary>
      <AppUpdateManagerAfterHydration />
    </StrictMode>
  );

  if (hasPublishedSalonSsr) {
    // Hydrate only the storefront component tree emitted by the server.
    // The default App adds global Suspense/referral wrappers that do not exist
    // in the SSR document and cause React to recover from a root mismatch.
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
              // Preserve the component tree in CI logs so a future SSR mismatch
              // can be fixed at its source rather than hidden or ignored.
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
        console.error('[NEXORA] Published salon hydration failed; mounting the client app.', error);
        if (rootElement.isConnected && document.getElementById('root') === rootElement) {
          rootElement.replaceChildren();
          createRoot(rootElement).render(content);
        }
      });
  } else if (canHydrate) {
    void preparePublicRoute(window.location.pathname, document.querySelector<HTMLMetaElement>('meta[name="nexora-route-module"]')?.content).then(() => {
      hydrateRoot(rootElement, content, {
        onRecoverableError(error) {
          console.error('[NEXORA] Recoverable public route hydration error', error);
        },
      });
    }).catch((error) => {
      console.error('[NEXORA] Public route hydration failed', error);
      rootElement.replaceChildren();
      createRoot(rootElement).render(content);
    });
  } else {
    if (rootElement.hasChildNodes()) rootElement.replaceChildren();
    createRoot(rootElement).render(content);
  }
}
