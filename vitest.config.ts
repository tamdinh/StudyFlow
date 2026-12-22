import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const web = fileURLToPath(new URL("./apps/web", import.meta.url));

const resolve = {
  alias: [
    { find: /^@\//, replacement: `${web}/` },
    // Next.js resolves this marker itself; outside Next.js the real module always throws.
    { find: /^server-only$/, replacement: `${web}/test/server-only.ts` },
  ],
};

export default defineConfig({
  test: {
    projects: [
      {
        resolve,
        test: {
          name: "unit",
          include: ["{apps,packages}/**/*.test.{ts,tsx}"],
          exclude: ["**/node_modules/**", "**/*.integration.test.ts", "apps/web/e2e/**"],
        },
      },
      {
        resolve,
        test: {
          name: "integration",
          include: ["{apps,packages}/**/*.integration.test.ts"],
          exclude: ["**/node_modules/**"],
          globalSetup: ["packages/database/test/global-setup.ts"],
          // The files share one database.
          fileParallelism: false,
        },
      },
    ],
  },
});
