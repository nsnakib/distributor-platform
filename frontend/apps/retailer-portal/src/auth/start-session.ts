import { authSession } from '@distributor/api-client';

/**
 * Silent refresh on page load restores the session from the refresh cookie (FE-1.02). A phone that
 * starts the portal without a connection must not be treated as signed out: it waits and restores
 * the session when the network is back (the guards show "no connection" meanwhile).
 */
export const startSession = (): void => {
  if (navigator.onLine) {
    void authSession.restore();
    return;
  }
  window.addEventListener('online', () => void authSession.restore(), { once: true });
};
