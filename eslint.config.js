import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'tools', 'tests/e2e'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      // Diálogos nativos são proibidos (seção 4): bloqueados em alguns ambientes. Use os modais próprios.
      'no-alert': 'error',
      'no-restricted-globals': ['error', 'alert', 'confirm', 'prompt'],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
);
