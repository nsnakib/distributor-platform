import type { Page } from '@playwright/test';

export interface SmallTarget {
  what: string;
  width: number;
  height: number;
}

/**
 * Interactive elements smaller than `min` px in either direction (WCAG 2.5.5 level AAA target of
 * 44 px, the portal's house rule), measured in the real layout. Not counted: hidden or disabled
 * controls, links that sit inside a sentence (WCAG 2.5.8 exempts inline links), skip links that
 * only show on focus, and native inputs that the label around them enlarges.
 */
export const smallTargets = (page: Page, min = 44): Promise<SmallTarget[]> =>
  page.evaluate(async (limit) => {
    // Measure at rest: a dialog that is still zooming in (scale .95) would read 5 % too small.
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    );
    const selector =
      'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=checkbox], [role=menuitem], summary';
    const found: { what: string; width: number; height: number }[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      const style = getComputedStyle(element);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      if ((element as HTMLButtonElement).disabled) continue;
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      // The pixel-sized "sr-only" skip link and visually hidden controls.
      if (box.width <= 1 || box.height <= 1) continue;
      const label = element.closest('label');
      const target = label ? label.getBoundingClientRect() : box;
      const inline =
        element.tagName === 'A' &&
        style.display === 'inline' &&
        (element.parentElement?.textContent?.trim().length ?? 0) >
          (element.textContent?.trim().length ?? 0) + 8;
      if (inline) continue;
      if (target.width + 0.5 < limit || target.height + 0.5 < limit) {
        const name =
          element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40) ?? '';
        found.push({
          what: `${element.tagName.toLowerCase()} "${name}"`,
          width: Math.round(target.width),
          height: Math.round(target.height),
        });
      }
    }
    return found;
  }, min);
