import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  // Vitest compiles TSX itself; React 19 uses the automatic JSX runtime.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test/setup.ts"],
    restoreMocks: true,
    // Keep real credentials out of tests: every test sees these fixed values.
    env: {
      HOOKRELAY_API_URL: "http://api.test:8080",
      HOOKRELAY_API_KEY: "hr_TESTKEY0000000000000000000000000000000000000",
      DASHBOARD_PASSWORD: "correct horse battery staple",
      DASHBOARD_SESSION_SECRET: "test-session-secret-at-least-32-characters-long",
    },
  },
});
