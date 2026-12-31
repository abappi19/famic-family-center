import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 30_000,
    environment: 'node',
    // Each worker is ~280 MB; the machine is shared.
    maxWorkers: 2,
    include: ['src/**/__tests__/**/*.test.ts'],
    // Each test file gets its own in-memory Postgres (PGlite), migrated like the real one.
    setupFiles: ['./src/__tests__/setup-db.ts'],
  },
});
