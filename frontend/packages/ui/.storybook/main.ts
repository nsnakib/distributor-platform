import tailwindcss from '@tailwindcss/vite';
import type { StorybookConfig } from '@storybook/react-vite';
import type { Alias } from 'vite';

/**
 * Storybook 9 for the shared patterns (FE-2.02). The addon-a11y panel runs axe in the browser; the
 * same stories run through axe in CI by `src/stories.a11y.test.tsx` (Vitest, no browser download).
 */
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-a11y'],
  framework: { name: '@storybook/react-vite', options: {} },
  core: { disableTelemetry: true },
  viteFinal: (viteConfig) => {
    const existing = viteConfig.resolve?.alias;
    const aliases: Alias[] = Array.isArray(existing)
      ? (existing as Alias[])
      : Object.entries(existing ?? {}).map(([find, replacement]) => ({
          find,
          replacement: String(replacement),
        }));
    return {
      ...viteConfig,
      plugins: [...(viteConfig.plugins ?? []), tailwindcss()],
      resolve: {
        ...viteConfig.resolve,
        // Storybook's bundled @vitest/mocker (3.x) imports msw 2's `msw/core/http`, a path that msw 3
        // (used by our tests) no longer exports. The import sits in module-mocking code that
        // Storybook never runs for us; point it at the public entry so the bundle resolves.
        alias: [{ find: 'msw/core/http', replacement: 'msw/http' }, ...aliases],
      },
    };
  },
};

export default config;
