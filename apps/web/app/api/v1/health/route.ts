import { healthResponseSchema } from "@studyflow/validation/health";
import { sql } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { checkHealth } from "@/services/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const health = await checkHealth(() => getDatabase().execute(sql`select 1`));
  return Response.json(healthResponseSchema.parse(health), {
    status: health.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
