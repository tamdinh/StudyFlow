import "server-only";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { getCurrentUser, isStudentAccount } from "@/lib/auth/current-user";
import type { UploadError } from "@/lib/import-schemas";
import { getStorage, type Storage } from "@/services/files/storage";

/* What the two ways of importing a document have in common. */

const statuses: Record<UploadError, number> = {
  size: 413,
  type: 422,
  answersType: 422,
  tooMany: 429,
  storage: 503,
  answersBusy: 409,
  notFound: 404,
  rereadTooMany: 429,
  linkFailed: 422,
  linkClosed: 422,
  webPage: 422,
  linkTooOften: 429,
};

export const refuse = (status: number, error = "refused") => Response.json({ error }, { status });

export const respond = (result: { id: string } | { error: UploadError }) =>
  "error" in result
    ? refuse(statuses[result.error], result.error)
    : Response.json(result, { status: 201 });

/** Who sent the request, or the answer when they may not import anything. */
export async function findImporter(
  request: Request,
  contentType: string,
): Promise<{ claims: UserClaims; storage: Storage } | Response> {
  // A form on another site cannot send these types, and a script there would need our permission.
  if (request.headers.get("content-type") !== contentType) return refuse(415);
  const user = await getCurrentUser();
  if (!user) return refuse(401);
  if (isStudentAccount(user) || user.studentMode) return refuse(403);
  const storage = getStorage();
  return storage ? { claims: user.claims, storage } : refuse(503, "storage");
}
