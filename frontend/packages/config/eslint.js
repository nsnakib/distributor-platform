// Shared ESLint flat config (FE-0.02): typescript-eslint (type-aware), react-hooks, jsx-a11y,
// react-refresh, Prettier compatibility, and a local rule that blocks physical CSS
// direction utilities so that only logical properties are used (FE-0.03, RTL-ready).
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Tailwind utilities that encode a physical direction. Use the logical equivalents instead:
 * ml/mr → ms/me, pl/pr → ps/pe, left/right → start/end, border-l/r → border-s/e,
 * rounded-l/r → rounded-s/e, text-left/right → text-start/end.
 */
const PHYSICAL_CLASS =
  /(?:^|[\s:"'`])-?(?:(?:m[lr]|p[lr]|left|right|border-[lr]|rounded-[lr]|rounded-[tb][lr]|scroll-[mp][lr]|inset-[lr])-|(?:text|float|clear)-(?:left|right)\b|(?:border|rounded)-[lr]\b)/;

const logicalPropertiesPlugin = {
  rules: {
    'no-physical-classes': {
      meta: {
        type: 'problem',
        docs: { description: 'Disallow physical direction utility classes; use logical ones.' },
        messages: {
          physical:
            'Physical direction class "{{match}}" found. Use logical utilities (ms/me, ps/pe, start/end, border-s/e, rounded-s/e, text-start/end).',
        },
        schema: [],
      },
      create(context) {
        const check = (node, value) => {
          if (typeof value !== 'string') return;
          const match = PHYSICAL_CLASS.exec(value);
          if (match) {
            context.report({ node, messageId: 'physical', data: { match: match[0].trim() } });
          }
        };
        return {
          JSXAttribute(node) {
            if (node.name.name !== 'className' || !node.value) return;
            if (node.value.type === 'Literal') check(node.value, node.value.value);
          },
          'CallExpression[callee.name=/^(cn|cva|clsx)$/] Literal'(node) {
            check(node, node.value);
          },
          'CallExpression[callee.name=/^(cn|cva|clsx)$/] TemplateElement'(node) {
            check(node, node.value.cooked);
          },
          'JSXAttribute[name.name="className"] TemplateElement'(node) {
            check(node, node.value.cooked);
          },
        };
      },
    },
  },
};

/**
 * @param {{ tsconfigRootDir: string, react?: boolean, ignores?: string[] }} options
 */
export function createConfig({ tsconfigRootDir, react = true, ignores = [] }) {
  return tseslint.config(
    { ignores: ['dist/**', 'coverage/**', 'node_modules/**', ...ignores] },
    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,
    {
      languageOptions: {
        ecmaVersion: 2023,
        sourceType: 'module',
        globals: { ...globals.browser, ...globals.node },
        parserOptions: {
          projectService: { allowDefaultProject: ['*.js'] },
          tsconfigRootDir,
        },
      },
      plugins: { logical: logicalPropertiesPlugin },
      rules: {
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/consistent-type-imports': [
          'error',
          { fixStyle: 'inline-type-imports' },
        ],
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
        // `() => {}` is the idiomatic no-op (callbacks, stubs); empty functions are not a smell.
        '@typescript-eslint/no-empty-function': ['error', { allow: ['arrowFunctions', 'methods'] }],
        '@typescript-eslint/no-misused-promises': [
          'error',
          { checksVoidReturn: { attributes: false } },
        ],
        'no-restricted-syntax': [
          'error',
          {
            selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
            message: 'dangerouslySetInnerHTML is not allowed (engineering standards §6).',
          },
          {
            selector: "MemberExpression[object.name='localStorage'][property.name=/token/i]",
            message: 'Tokens must never be stored in localStorage.',
          },
        ],
        'logical/no-physical-classes': 'error',
      },
    },
    ...(react
      ? [
          reactHooks.configs.flat['recommended-latest'] ?? reactHooks.configs.flat.recommended,
          jsxA11y.flatConfigs.recommended,
          {
            plugins: { 'react-refresh': reactRefresh },
            rules: {
              'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
            },
          },
        ]
      : []),
    {
      files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
      ...tseslint.configs.disableTypeChecked,
    },
    {
      files: ['**/*.test.ts', '**/*.test.tsx', '**/test/**'],
      rules: {
        '@typescript-eslint/no-non-null-assertion': 'off',
        ...(react ? { 'react-refresh/only-export-components': 'off' } : {}),
      },
    },
    prettier,
  );
}
