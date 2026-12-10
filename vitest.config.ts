import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    // Eigene Testdatenbank, wird bei jedem Test geleert
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://app:app@localhost:5432/linkedin_test" },
    globalSetup: ["test/global-setup.ts"],
    fileParallelism: false,
  },
});
