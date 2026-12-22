import { z } from "zod";

/**
 * Validates environment variables and reports every problem at once.
 *
 * The error names the variables and never includes their values, so it is safe to log.
 * Empty strings count as missing, because `.env` files and hosting dashboards produce them.
 */
export function parseEnv<Schema extends z.ZodObject>(
  schema: Schema,
  source: Record<string, string | undefined>,
): z.infer<Schema> {
  const present = Object.fromEntries(
    Object.keys(schema.shape).map((name) => [name, source[name]?.trim() || undefined]),
  );
  const result = schema.safeParse(present);
  if (result.success) return result.data;

  const problems = result.error.issues.map((issue) => {
    const name = String(issue.path[0]);
    return `  - ${name}: ${present[name] === undefined ? "is missing" : issue.message}`;
  });
  throw new Error(`Invalid environment variables:\n${problems.join("\n")}`);
}

export const httpUrlSchema = z.url({
  protocol: /^https?$/,
  error: "must be an http(s) URL",
});

export const postgresUrlSchema = z.url({
  protocol: /^postgres(ql)?$/,
  error: "must be a postgresql:// URL",
});

/**
 * A Supabase key that may reach the browser: a publishable key, or the legacy `anon` JWT.
 * Rejecting everything else stops a secret or service-role key from being published by mistake.
 */
export const supabasePublishableKeySchema = z.string().refine(isPublicSupabaseKey, {
  error: "must be a publishable (or legacy anon) key, never a secret or service-role key",
});

function isPublicSupabaseKey(key: string): boolean {
  if (key.startsWith("sb_publishable_")) return true;
  const payload = key.split(".")[1];
  if (!payload) return false;
  try {
    const json = atob(payload.replaceAll("-", "+").replaceAll("_", "/"));
    return (JSON.parse(json) as { role?: unknown } | null)?.role === "anon";
  } catch {
    return false;
  }
}
