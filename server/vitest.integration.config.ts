import { defineConfig } from "vitest/config";

/**
 * Integration/concurrency suite. It requires an explicit disposable PostgreSQL
 * `DATABASE_URL`; the tests abort unless the target looks local/test-scoped.
 *
 * Run with:
 *   DATABASE_URL=postgresql://.../kmj_tx_test npx vitest run \
 *     --config vitest.integration.config.ts
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    env: { NODE_ENV: "test" },
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 60_000,
  },
});
