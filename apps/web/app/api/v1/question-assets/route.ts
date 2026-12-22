import { getCurrentUser, isStudentAccount } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { MAX_IMAGE_BYTES } from "@/lib/question-image";
import { addQuestionImage } from "@/services/files";
import { getStorage } from "@/services/files/storage";

const refuse = (status: number) => Response.json({ error: "refused" }, { status });

/** Receives one picture as the request body, and answers with its id. */
export async function POST(request: Request) {
  // A form on another site cannot send this type, and a script there would need our permission.
  if (request.headers.get("content-type") !== "application/octet-stream") return refuse(415);
  const user = await getCurrentUser();
  if (!user) return refuse(401);
  if (isStudentAccount(user) || user.studentMode) return refuse(403);
  const storage = getStorage();
  if (!storage) return refuse(503);
  const declared = Number(request.headers.get("content-length"));
  if (!declared || declared > MAX_IMAGE_BYTES) return refuse(413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  const id = await addQuestionImage(getDatabase(), storage, user.claims, bytes);
  return id ? Response.json({ id }, { status: 201 }) : refuse(422);
}
