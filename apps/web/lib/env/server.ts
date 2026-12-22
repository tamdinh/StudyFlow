import "server-only";
import { parseEnv, postgresUrlSchema } from "@studyflow/validation/env";
import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: postgresUrlSchema,
});

let cached: z.infer<typeof serverEnvSchema> | undefined;

/**
 * Read when first needed rather than on import, so that a production build needs no secrets.
 * `instrumentation.ts` calls this at startup, so a misconfigured server logs what is missing and
 * answers every request with an error, instead of failing later on the first use of a variable.
 */
export function getServerEnv() {
  cached ??= parseEnv(serverEnvSchema, process.env);
  return cached;
}
