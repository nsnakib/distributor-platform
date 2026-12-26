import { createConfig } from '@distributor/config/eslint';

export default createConfig({
  tsconfigRootDir: import.meta.dirname,
  ignores: ['src/generated/**'],
});
