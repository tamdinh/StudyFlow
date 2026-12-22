import { parseEnv, postgresUrlSchema } from "@studyflow/validation/env";
import { z } from "zod";
import { runMigrations } from "../migrate.ts";

const env = parseEnv(
  z.object({
    DATABASE_URL: postgresUrlSchema,
    MIGRATION_DATABASE_URL: postgresUrlSchema.optional(),
  }),
  process.env,
);
const url = env.MIGRATION_DATABASE_URL ?? env.DATABASE_URL;

console.log(`Applying migrations to ${new URL(url).host}`);
await runMigrations(url);
console.log("The database is up to date.");
