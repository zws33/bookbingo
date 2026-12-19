import js from '@eslint/js';
import globals from 'globals';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    ignores: [
      '**/coverage/**',
      '**/dist/**',
      'functions/lib/**',
      '.gemini/**',
      '**/*.d.ts',
      '**/.claude/worktrees/**',
    ],
  },
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        // `projectService` discovers only files literally named tsconfig.json
        // by walking up from each linted file. app/web/tsconfig.node.json
        // covers vite.config.ts for `tsc`, but isn't auto-discovered under
        // that name — list it explicitly so lint doesn't silently drop it.
        projectService: {
          allowDefaultProject: [
            'app/web/vite.config.ts',
            'functions/vitest.config.ts',
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-deprecated': 'error',
    },
  },
  {
    // React hooks live only in the web app; lib/ and functions/ are framework-agnostic.
    files: ['app/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/exhaustive-deps': 'error',
      // The client owns no data-source access: every read and write goes
      // through a callable in src/data. The database is Postgres, reachable
      // only from functions/, so this import cannot work — the rule says why
      // instead of leaving a runtime failure.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'firebase/firestore',
              message:
                'The client does not talk to a database directly. Add a callable in functions/ and wrap it in src/data.',
            },
          ],
        },
      ],
      // Every size in Tailwind's stock scale that has an index.css equivalent
      // is banned, so the type scale stays canonical. text-3xl/4xl are absent
      // from the scale and still allowed — they size decorative emoji, not text.
      // Raw sizes are also a correctness trap: tailwind-merge classifies an
      // unknown text-* as a colour, so a stray one can evict a text-on-* token.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'Literal[value=/(^|\\s)text-(xs|sm|base|lg|xl|2xl|5xl)(\\s|$)/]',
          message:
            'Use the index.css type scale (text-body-xs/sm/md/lg, text-headline-sm/md/lg, text-display-lg, text-label-caps), not a raw Tailwind size.',
        },
        {
          selector:
            'TemplateElement[value.raw=/(^|\\s)text-(xs|sm|base|lg|xl|2xl|5xl)(\\s|$)/]',
          message:
            'Use the index.css type scale (text-body-xs/sm/md/lg, text-headline-sm/md/lg, text-display-lg, text-label-caps), not a raw Tailwind size.',
        },
      ],
    },
  },
  {
    // Enforces the lib/ boundary CLAUDE.md calls a first-class architectural
    // concern. lib/ is consumed by the browser and by Node scripts, so anything
    // environment-specific in here breaks at runtime in at least one of them.
    //
    // Anchored at the repo root, so this matches lib/{core,types,util}/ and
    // NOT app/web/src/lib/, which is app-internal and unrelated.
    //
    // pnpm's isolated node_modules already makes most of these imports fail to
    // resolve; the rule states the intent and gives a better error. The globals
    // are defence in depth: lib/**'s tsconfig extends @bookbingo/tsconfig/node,
    // which excludes DOM types, so `document.title` already fails to compile —
    // this rule catches the same misuse for editors/tools that skip typecheck.
    files: ['lib/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react/*', 'react-*'],
              message:
                'lib/ is framework-agnostic — keep React in app/web/. See CLAUDE.md "Architecture Guidance".',
            },
            {
              group: [
                'firebase',
                'firebase/*',
                'firebase-admin',
                'firebase-admin/*',
                'firebase-functions',
                'firebase-functions/*',
              ],
              message:
                'lib/ must not depend on Firebase — it runs in the browser, in Node scripts, and in Cloud Functions. Keep SDK calls in the consumer.',
            },
            {
              group: ['@bookbingo/web'],
              message:
                'Dependency direction is app/web -> lib, never the reverse.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        {
          name: 'window',
          message:
            'lib/ must not touch browser globals — it also runs in Node. Pass what you need in as an argument.',
        },
        {
          name: 'document',
          message:
            'lib/ must not touch browser globals — it also runs in Node. Pass what you need in as an argument.',
        },
        {
          name: 'localStorage',
          message:
            'lib/ must not touch browser globals — it also runs in Node.',
        },
        {
          name: 'sessionStorage',
          message:
            'lib/ must not touch browser globals — it also runs in Node.',
        },
        {
          name: 'navigator',
          message:
            'lib/ must not touch browser globals — it also runs in Node.',
        },
      ],
    },
  },
);
