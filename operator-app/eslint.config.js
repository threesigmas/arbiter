// @ts-check
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'src-tauri/**',
      // 3sigmas brand assets; never edited here.
      'src/brand/**',
      // Generated: TanStack Router route tree and tauri-specta bindings.
      'src/routeTree.gen.ts',
      'src/bindings.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  reactHooks.configs.flat.recommended,
  {
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      // src/lib/log.ts (redacting, warn+ in production) is the only console path.
      'no-console': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@tauri-apps/api/core',
              message:
                'Call the daemon through the generated src/bindings.ts (tauri-specta), never invoke() directly.',
            },
            {
              name: '@tauri-apps/api',
              importNames: ['core'],
              message:
                'Call the daemon through the generated src/bindings.ts (tauri-specta), never invoke() directly.',
            },
            {
              name: '@tauri-apps/api/event',
              message: 'Listen through the generated events.* in src/bindings.ts (tauri-specta), never listen() directly.',
            },
            {
              name: '@tauri-apps/api/mocks',
              message: 'Tests mock @/bindings (src/test/bindings-mock.ts), not the Tauri IPC.',
            },
            {
              name: '@tauri-apps/api',
              importNames: ['event', 'mocks'],
              message: 'Use the generated src/bindings.ts (tauri-specta); tests mock @/bindings.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.js', 'scripts/**/*.ts', 'vite.config.ts'],
    languageOptions: { globals: { ...globals.node } },
    // Node build tools, not shipped in the app.
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/*.js'],
    ...tseslint.configs.disableTypeChecked,
  },
);
