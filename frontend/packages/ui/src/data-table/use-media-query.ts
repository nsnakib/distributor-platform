import { useSyncExternalStore } from 'react';

/**
 * Subscribe to a CSS media query. Environments without `matchMedia` (jsdom, server rendering)
 * report `fallback`, which is the desktop layout by default.
 */
export const useMediaQuery = (query: string, fallback = true): boolean => {
  const subscribe = (onChange: () => void) => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
    const list = window.matchMedia(query);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  };
  const getSnapshot = () =>
    typeof window === 'undefined' || typeof window.matchMedia !== 'function'
      ? fallback
      : window.matchMedia(query).matches;
  return useSyncExternalStore(subscribe, getSnapshot, () => fallback);
};

/** Tablet and desktop (`md` breakpoint); below it lists render as cards. */
export const useIsWide = (): boolean => useMediaQuery('(min-width: 48rem)');
