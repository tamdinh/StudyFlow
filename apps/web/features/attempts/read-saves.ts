import "server-only";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { saveRequestSchema, type AnswerSave } from "@/lib/exam-schemas";

/** Far more than anyone writes in one exam. */
const MAX_BYTES = 4_000_000;

export const refuse = (status: number) => Response.json({ error: "refused" }, { status });

/** What both endpoints of an attempt receive, or the response that refuses it. */
export async function readSaves(
  request: Request,
  attemptId: string,
): Promise<{ claims: UserClaims; id: string; answers: AnswerSave[] } | Response> {
  // A form on another site cannot send this type, and a script there would need our permission.
  if (request.headers.get("content-type") !== "application/json") return refuse(415);
  const user = await getCurrentUser();
  if (!user) return refuse(401);
  const id = z.uuid().safeParse(attemptId);
  if (!id.success) return refuse(404);
  const declared = Number(request.headers.get("content-length"));
  if (!declared || declared > MAX_BYTES) return refuse(413);
  const body = saveRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return refuse(422);
  return { claims: user.claims, id: id.data, answers: body.data.answers };
}
