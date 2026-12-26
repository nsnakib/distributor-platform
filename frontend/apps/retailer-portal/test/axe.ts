import axeCore from 'axe-core';

/**
 * axe-core on the whole rendered document (landmarks, page heading and title included). jsdom has
 * no layout engine, so colour contrast cannot be computed here: the design tokens are checked in
 * packages/ui (tokens.contrast.test.ts) and the built pages by Lighthouse CI (pnpm lighthouse).
 */
export const documentViolations = async (): Promise<string[]> =>
  (
    await axeCore.run(document.documentElement, {
      rules: { 'color-contrast': { enabled: false } },
    })
  ).violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
