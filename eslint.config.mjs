import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  globalIgnores([
    "**/node_modules/**",
    "**/.next/**",
    "**/.venv/**",
    "**/next-env.d.ts",
    "**/test-results/**",
    "**/playwright-report/**",
  ]),
  ...nextVitals,
  ...nextTypescript,
  {
    settings: { next: { rootDir: "apps/web" } },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    // Business logic and data access stay out of presentational components.
    files: ["apps/web/components/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: ["@/services/*", "@/lib/db", "@/lib/db/*", "@studyflow/database"] },
      ],
    },
  },
]);
