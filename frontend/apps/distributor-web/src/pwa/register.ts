/**
 * Register the service worker of the delivery app in production builds only (the dev server and
 * the unit tests must never be controlled by a worker). Failure is harmless: the app still works
 * online.
 */
export const registerServiceWorker = (): void => {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
};
