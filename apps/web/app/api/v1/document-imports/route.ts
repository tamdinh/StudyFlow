import { getCurrentUser, isStudentAccount } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { IMPORT_HEADER, importRequestSchema, MAX_DOCUMENT_BYTES } from "@/lib/import-schemas";
import { createImport } from "@/services/imports";
import { getStorage } from "@/services/files/storage";

const refuse = (status: number, error = "refused") => Response.json({ error }, { status });
const statuses = { size: 413, type: 422, tooMany: 429, storage: 503 };

function readRequest(header: string | null) {
  try {
    return importRequestSchema.safeParse(JSON.parse(decodeURIComponent(header ?? "")));
  } catch {
    return { success: false } as const;
  }
}

/** Receives a document as the request body, queues it, and answers with the import's id. */
export async function POST(request: Request) {
  // A form on another site cannot send this type, and a script there would need our permission.
  if (request.headers.get("content-type") !== "application/octet-stream") return refuse(415);
  const user = await getCurrentUser();
  if (!user) return refuse(401);
  if (isStudentAccount(user) || user.studentMode) return refuse(403);
  const storage = getStorage();
  if (!storage) return refuse(503, "storage");
  const declared = Number(request.headers.get("content-length"));
  if (!declared || declared > MAX_DOCUMENT_BYTES) return refuse(413, "size");
  const input = readRequest(request.headers.get(IMPORT_HEADER));
  if (!input.success) return refuse(422);
  const bytes = new Uint8Array(await request.arrayBuffer());
  const result = await createImport(getDatabase(), storage, user.claims, input.data, bytes);
  if ("error" in result) return refuse(statuses[result.error], result.error);
  return Response.json(result, { status: 201 });
}
