// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Packages src/core must never import (it is pure TypeScript: see docs/ARCHITECTURE.md).
 * The allowlist-based scanner in test/architecture/ is the second line of defence.
 */
const CORE_FORBIDDEN_PACKAGES = [
  'react',
  'react-dom',
  'react/*',
  'react-dom/*',
  'trystero',
  'trystero/*',
  '@trystero-p2p/*',
  'dexie',
  'dexie/*',
  'motion',
  'motion/*',
  'framer-motion',
  'zustand',
  'zustand/*',
  'uqr',
  'workbox-window',
  'virtual:*',
  'node:*',
];

const CORE_FORBIDDEN_LAYERS = ['ui', 'net', 'data', 'store', 'i18n'].flatMap((layer) => [
  `**/${layer}`,
  `**/${layer}/**`,
]);

const BROWSER_GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'location',
  'history',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'RTCPeerConnection',
  'self',
  'globalThis',
  'crypto',
  'performance',
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
].map((name) => ({
  name,
  message: 'src/core is pure: pass values in from the caller instead of using browser globals.',
}));

export default defineConfig(
  {
    ignores: ['dist', 'dev-dist', 'coverage', 'playwright-report', 'test-results', 'node_modules'],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-definitions': 'off',
      // `!` is banned (no-non-null-assertion); an explicit `as T` documents the invariant instead.
      '@typescript-eslint/non-nullable-type-assertion-style': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest'], reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
    rules: {
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: CORE_FORBIDDEN_PACKAGES,
              message: 'src/core is pure TypeScript: no UI, network, storage or Node imports.',
            },
            {
              group: CORE_FORBIDDEN_LAYERS,
              message: 'src/core must not depend on outer layers (ui, net, data, store, i18n).',
            },
          ],
        },
      ],
      'no-restricted-globals': ['error', ...BROWSER_GLOBALS],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Pass the time in (events carry `at`).' },
        { object: 'Math', property: 'random', message: 'Pass a RandomSource in.' },
      ],
    },
  },
  {
    files: ['src/core/**/*.ts'],
    ignores: ['src/core/**/*.test.ts'],
    languageOptions: { globals: {} },
  },
  {
    files: ['*.{js,mjs,ts}', 'scripts/**', 'vite-plugins/**', 'e2e/**', 'test/**'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['e2e/**/*.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['**/*.test.{ts,tsx}', 'e2e/**', 'test/**'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  prettier,
);
