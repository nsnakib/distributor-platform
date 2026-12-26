import { createConfig } from '@distributor/config/eslint';

export default [
  ...createConfig({ tsconfigRootDir: import.meta.dirname, ignores: ['storybook-static/**'] }),
  // A component library exports hooks and components side by side.
  { rules: { 'react-refresh/only-export-components': 'off' } },
];
