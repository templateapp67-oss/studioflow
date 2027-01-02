import React, { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { CustomerAppRoute } from './components/CustomerAppRoute';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { DebugBoundary } from './components/DebugBoundary';
import { installScreenRecovery } from './lib/loadScreen';
import { registerCustomerPwa } from './lib/customerPwa';
import { installClientErrorReporting } from './lib/reportError';
import './index.css';
import './components/loaders/NexoraLoaders.css';

const AppUpdateManager = lazy(() =>
  import('./components/AppUpdateManager').then(module => ({ default: module.AppUpdateManager })),
);

installScreenRecovery();
installClientErrorReporting();
registerCustomerPwa();

const root = document.getElementById('root');
if (!root) throw new Error('Customer App root missing');
createRoot(root).render(
  <StrictMode>
    <DebugBoundary>
      <AppErrorBoundary>
        <Suspense fallback={<main role="status">Opening Nexora…</main>}>
          <CustomerAppRoute />
        </Suspense>
      </AppErrorBoundary>
      <Suspense fallback={null}><AppUpdateManager /></Suspense>
    </DebugBoundary>
  </StrictMode>,
);
