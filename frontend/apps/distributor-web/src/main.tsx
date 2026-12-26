import './lib/zod-config';
import { authSession, configureApiClient } from '@distributor/api-client';
import { createI18n } from '@distributor/ui/i18n';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { isDeliveryDevice } from './features/delivery/offline/device';
import { appMessages } from './i18n';
import { registerServiceWorker } from './pwa/register';
import './styles.css';

registerServiceWorker();

// Real-user Web Vitals: off unless the build sets VITE_RUM_ENDPOINT (FE-9.02).
if (import.meta.env.VITE_RUM_ENDPOINT) {
  void import('./rum').then((module) => module.startWebVitals());
}

const bootstrap = async () => {
  const i18n = await createI18n({ messages: appMessages });
  configureApiClient({ language: () => i18n.resolvedLanguage });
  // Silent refresh: restore the session from the refresh cookie (FE-1.02). Guards wait for it.
  void authSession.restore();
  // A phone that ran the delivery app may hold queued actions: send them when the session is up.
  if (isDeliveryDevice()) {
    void import('./features/delivery/offline/runtime').then((module) => module.startDeliverySync());
  }

  const root = document.getElementById('root');
  if (!root) throw new Error('Missing #root element');
  createRoot(root).render(
    <StrictMode>
      <App i18n={i18n} />
    </StrictMode>,
  );
};

void bootstrap();
