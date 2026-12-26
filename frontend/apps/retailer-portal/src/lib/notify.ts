import type * as Toaster from '@distributor/ui/toaster';

/**
 * Toasts load on demand: the toast library is not part of the first-load bundle (170 KB budget).
 * The host (`LazyToaster`) mounts the first time a toast is requested; critical messages are also
 * shown inline, so a toast that arrives a moment later loses nothing.
 */
type ToasterModule = typeof Toaster;

let requested = false;
let mounted: () => void = () => undefined;
const mountedPromise = new Promise<void>((resolve) => {
  mounted = resolve;
});
const listeners = new Set<() => void>();

export const toasterStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => requested,
};

export const markToasterMounted = (): void => mounted();

const show = (action: (module: ToasterModule) => void): void => {
  if (!requested) {
    requested = true;
    listeners.forEach((listener) => listener());
  }
  void Promise.all([import('@distributor/ui/toaster'), mountedPromise]).then(([module]) =>
    action(module),
  );
};

export const notifyError = (message: string, description?: string): void =>
  show((module) => module.notifyError(message, description));

export const notifySuccess = (message: string): void =>
  show((module) => module.notifySuccess(message));

export const notifyInfo = (message: string): void => show((module) => module.toast.info(message));
