import { z } from "zod";
import { findImporter, refuse, respond } from "@/features/imports/import-request";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { FILE_NAME_HEADER, MAX_DOCUMENT_BYTES } from "@/lib/import-schemas";
import { getStorage } from "@/services/files/storage";
import { addAnswerFile, getAnswerFileLink } from "@/services/imports/answers";

type Context = RouteContext<"/api/v1/document-imports/[importId]/answers">;

function fileNameOf(header: string | null): string {
  try {
    return decodeURIComponent(header ?? "");
  } catch {
    return "";
  }
}

/** Receives a file of answers as the request body, and queues it. */
export async function POST(request: Request, { params }: Context) {
  const importer = await findImporter(request, "application/octet-stream");
  if (importer instanceof Response) return importer;
  const declared = Number(request.headers.get("content-length"));
  if (!declared || declared > MAX_DOCUMENT_BYTES) return refuse(413, "size");
  const importId = z.uuid().safeParse((await params).importId);
  if (!importId.success) return refuse(404, "notFound");
  const bytes = new Uint8Array(await request.arrayBuffer());
  const name = fileNameOf(request.headers.get(FILE_NAME_HEADER));
  const { claims, storage } = importer;
  return respond(await addAnswerFile(getDatabase(), storage, claims, importId.data, name, bytes));
}

/** Sends the browser to a short-lived link to the newest file of answers. */
export async function GET(_: Request, { params }: Context) {
  const id = z.uuid().safeParse((await params).importId);
  const user = await getCurrentUser();
  const storage = getStorage();
  const link =
    id.success && user && storage
      ? await getAnswerFileLink(getDatabase(), storage, user.claims, id.data)
      : null;
  if (!link) return new Response(null, { status: 404 });
  return new Response(null, {
    status: 302,
    // Shorter than the link lasts, and only in this person's browser.
    headers: { Location: link, "Cache-Control": "no-store" },
  });
}
