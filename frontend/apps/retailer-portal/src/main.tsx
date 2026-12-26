import { configureApiClient } from '@distributor/api-client';
import { createLazyI18n } from '@distributor/ui/i18n';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { startSession } from './auth/start-session';
import { appMessages } from './i18n';
import { registerServiceWorker } from './pwa/register';
import './styles.css';

registerServiceWorker();

// Real-user Web Vitals: off unless the build sets VITE_RUM_ENDPOINT (FE-9.02).
if (import.meta.env.VITE_RUM_ENDPOINT) {
  void import('./rum').then((module) => module.startWebVitals());
}

const bootstrap = async () => {
  const i18n = await createLazyI18n({ messages: appMessages });
  configureApiClient({ language: () => i18n.resolvedLanguage });
  startSession(); // guards wait for it

  const root = document.getElementById('root');
  if (!root) throw new Error('Missing #root element');
  createRoot(root).render(
    <StrictMode>
      <App i18n={i18n} />
    </StrictMode>,
  );
};

void bootstrap();
