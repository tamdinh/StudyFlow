import { readSaves, refuse } from "@/features/attempts/read-saves";
import { getDatabase } from "@/lib/db";
import type { SaveResponse } from "@/lib/exam-schemas";
import { saveAnswers } from "@/services/attempts";

const statuses = { notFound: 404, invalid: 422, tooMany: 429 };

/** Saves answers of an attempt in progress. Safe to repeat: see `sequence`. */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/v1/exam-attempts/[attemptId]/answers">,
) {
  const input = await readSaves(request, (await params).attemptId);
  if (input instanceof Response) return input;
  const status = await saveAnswers(getDatabase(), input.claims, input.id, input.answers);
  if (status === "notFound" || status === "invalid" || status === "tooMany") {
    return refuse(statuses[status]);
  }
  return Response.json({ status, now: Date.now() } satisfies SaveResponse);
}
