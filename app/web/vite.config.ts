import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tsconfigPaths from 'vite-tsconfig-paths';
import tailwindcss from '@tailwindcss/vite';

/** `measurementId` is deliberately absent — analytics is optional. */
const REQUIRED_FIREBASE_ENV = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
];

// Rollup bundles firebase.ts without executing it, so a missing config only
// fails in the browser after deploy. `apply: 'build'` keeps Vitest (which runs
// this config in serve mode) and dev from requiring one.
function requireFirebaseEnv(): Plugin {
  return {
    name: 'bookbingo:require-firebase-env',
    apply: 'build',
    config(_config, { mode }) {
      // Covers local .env.<mode> and CI secrets alike.
      const env = loadEnv(mode, process.cwd(), 'VITE_');
      const missing = REQUIRED_FIREBASE_ENV.filter((key) => !env[key]);
      if (missing.length > 0) {
        throw new Error(
          `Refusing to build mode "${mode}" — missing Firebase config: ${missing.join(', ')}.\n` +
            'Local builds read app/web/.env.<mode>; CI reads GitHub secrets. See app/web/.env.example.',
        );
      }
    },
  };
}

export default defineConfig({
  plugins: [requireFirebaseEnv(), tailwindcss(), react(), tsconfigPaths()],
  build: {
    rolldownOptions: {
      output: {
        // Vendor code changes less often than app code, so it gets its own
        // long-cached chunks. Rolldown replaced `manualChunks` with
        // `codeSplitting`.
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
            },
            {
              name: 'vendor-firebase',
              test: /node_modules[\\/](firebase|@firebase)[\\/]/,
            },
            {
              name: 'vendor-query',
              test: /node_modules[\\/]@tanstack[\\/]/,
            },
            {
              name: 'vendor-ui',
              test: /node_modules[\\/](@radix-ui|radix-ui|lucide-react)[\\/]/,
            },
            {
              name: 'vendor-zod',
              test: /node_modules[\\/]zod[\\/]/,
            },
          ],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/testing/setup-tests.ts'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.{idea,git,cache,output,temp}/**',
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/testing/**', 'src/main.tsx'],
    },
  },
});
