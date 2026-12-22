import { readSaves, refuse } from "@/features/attempts/read-saves";
import { getDatabase } from "@/lib/db";
import type { SubmitResponse } from "@/lib/exam-schemas";
import { submitAttempt } from "@/services/attempts";

/** Saves the last answers and hands the attempt in. Safe to repeat. */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/v1/exam-attempts/[attemptId]/submit">,
) {
  const input = await readSaves(request, (await params).attemptId);
  if (input instanceof Response) return input;
  const status = await submitAttempt(getDatabase(), input.claims, input.id, input.answers);
  if (status === "notFound" || status === "invalid")
    return refuse(status === "invalid" ? 422 : 404);
  return Response.json({ status } satisfies SubmitResponse);
}
