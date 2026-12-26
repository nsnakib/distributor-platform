import { useEffect, useRef, type RefObject } from 'react';

export interface RouteAnnouncerOptions {
  /** The current path: a change means the user navigated. */
  pathname: string;
  /** The `<main tabIndex={-1}>` region of the frame. */
  mainRef: RefObject<HTMLElement | null>;
  /** Suffix of the page title, e.g. the app name. */
  appName: string;
  /** Give up waiting for a heading after this long (a lazy screen may still be loading). */
  headingTimeoutMs?: number;
}

const titleFor = (heading: string | null, appName: string): string =>
  heading ? `${heading} | ${appName}` : appName;

/**
 * Single-page apps do not reload, so a screen reader hears nothing when the screen changes
 * (WCAG 2.4.2, 2.4.3, 4.1.3). On every navigation this sets `document.title` from the page's
 * `<h1>` (waiting for a lazily loaded screen to render it) and, after the first render, moves
 * focus to `<main>` (unless the new screen already focused something inside it), whose heading
 * is then read out. The first load keeps the browser's own focus.
 */
export function useRouteAnnouncer({
  pathname,
  mainRef,
  appName,
  headingTimeoutMs = 5000,
}: RouteAnnouncerOptions): void {
  const first = useRef(true);
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return undefined;
    if (first.current) first.current = false;
    // A screen that put focus on its own field (the one-time code, say) keeps it.
    else if (!main.contains(document.activeElement)) main.focus({ preventScroll: true });

    const read = () => main.querySelector('h1')?.textContent?.trim() ?? null;
    const update = (): boolean => {
      const heading = read();
      document.title = titleFor(heading, appName);
      return heading !== null;
    };
    if (update()) return undefined;
    const observer = new MutationObserver(() => {
      if (update()) observer.disconnect();
    });
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    const timer = setTimeout(() => observer.disconnect(), headingTimeoutMs);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [pathname, mainRef, appName, headingTimeoutMs]);
}
