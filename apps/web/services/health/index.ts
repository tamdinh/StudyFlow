import "server-only";
import type { HealthResponse } from "@studyflow/validation/health";

/**
 * Reports whether the application can do its work. `pingDatabase` is given a deadline, so an
 * unreachable database gives a clear answer rather than a request that hangs.
 */
export async function checkHealth(
  pingDatabase: () => Promise<unknown>,
  timeoutMs = 3000,
): Promise<HealthResponse> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${timeoutMs} ms`)), timeoutMs);
  });
  try {
    await Promise.race([pingDatabase(), deadline]);
    return { status: "ok", checks: { database: "ok" } };
  } catch (error) {
    // The cause goes to the server log only: this endpoint is public.
    console.error("Health check: the database is unavailable.", error);
    return { status: "unavailable", checks: { database: "unavailable" } };
  } finally {
    clearTimeout(timer);
  }
}
