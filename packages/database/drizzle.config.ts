import { defineConfig } from "drizzle-kit";

// Used to generate and check migration files, neither of which needs a database connection.
// Migrations are applied by `pnpm db:migrate`; `drizzle-kit push` is deliberately not set up.
export default defineConfig({
  dialect: "postgresql",
  schema: "./schema/index.ts",
  out: "./migrations",
  entities: { roles: { provider: "supabase" } },
});
