import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { markToasterMounted, toasterStore } from '../lib/notify';

const Toaster = lazy(async () => {
  const module = await import('@distributor/ui/toaster');
  return { default: module.Toaster };
});

function Mounted() {
  useEffect(() => markToasterMounted(), []);
  return null;
}

/** The toast host is fetched the first time something needs a toast (see `lib/notify`). */
export function LazyToaster() {
  const requested = useSyncExternalStore(
    toasterStore.subscribe,
    toasterStore.getSnapshot,
    () => false,
  );
  if (!requested) return null;
  return (
    <Suspense fallback={null}>
      <Toaster />
      <Mounted />
    </Suspense>
  );
}
