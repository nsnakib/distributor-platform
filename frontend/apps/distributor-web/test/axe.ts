import axeCore from 'axe-core';

/**
 * axe-core on the whole rendered document (page-level rules such as landmarks and the page
 * heading included). jsdom has no layout engine, so colour contrast cannot be computed here:
 * the design tokens are checked for AA contrast in packages/ui (tokens.contrast.test.ts) and the
 * built pages by Lighthouse CI (pnpm lighthouse).
 *
 * `landmark-unique` is off: jsdom ignores Tailwind's `md:hidden`, so the desktop sidebar and the
 * phone bottom bar (both "Main") are both exposed here, while a real browser shows only one.
 */
export const violations = async (): Promise<string[]> =>
  (
    await axeCore.run(document.documentElement, {
      rules: { 'color-contrast': { enabled: false }, 'landmark-unique': { enabled: false } },
    })
  ).violations
    .map((violation) => ({
      ...violation,
      // Radix portals menus and popovers to <body>, outside every landmark by design; the
      // content of a dialog or menu is a landmark of its own to a screen reader user.
      nodes: violation.nodes.filter(
        (node) =>
          !(violation.id === 'region' && node.target.join(' ').includes('data-radix-popper')),
      ),
    }))
    .filter((violation) => violation.nodes.length > 0)
    .map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
    );
