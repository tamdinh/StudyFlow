import "server-only";
import { httpUrlSchema, parseEnv, postgresUrlSchema } from "@studyflow/validation/env";
import { z } from "zod";
import { parseAdminEmails } from "@/lib/admin-emails";

const storageNames = [
  "R2_ENDPOINT",
  "R2_BUCKET",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
] as const;

const serverEnvSchema = z.object({
  DATABASE_URL: postgresUrlSchema,
  // Who may open the admin page. Optional: without it nobody can.
  ADMIN_EMAILS: z.string().optional(),
  // File storage. All four, or none: then questions cannot have pictures.
  R2_ENDPOINT: httpUrlSchema.optional(),
  R2_BUCKET: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
});

let cached: z.infer<typeof serverEnvSchema> | undefined;

/**
 * Read when first needed rather than on import, so that a production build needs no secrets.
 * `instrumentation.ts` calls this at startup, so a misconfigured server logs what is missing and
 * answers every request with an error, instead of failing later on the first use of a variable.
 */
export function getServerEnv() {
  if (cached) return cached;
  const env = parseEnv(serverEnvSchema, process.env);
  const missing = storageNames.filter((name) => !env[name]);
  if (missing.length > 0 && missing.length < storageNames.length) {
    throw new Error(`File storage is only partly set up. Missing: ${missing.join(", ")}`);
  }
  cached = env;
  return cached;
}

export const getAdminEmails = () => parseAdminEmails(getServerEnv().ADMIN_EMAILS);

/** Null when file storage is not set up. */
export function getStorageEnv() {
  const env = getServerEnv();
  const { R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env;
  if (!R2_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) return null;
  return {
    endpoint: R2_ENDPOINT,
    bucket: R2_BUCKET,
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  };
}
