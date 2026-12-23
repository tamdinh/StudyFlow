import { findImporter, refuse, respond } from "@/features/imports/import-request";
import { getDatabase } from "@/lib/db";
import { IMPORT_HEADER, importRequestSchema, MAX_DOCUMENT_BYTES } from "@/lib/import-schemas";
import { createImport } from "@/services/imports";

function readRequest(header: string | null) {
  try {
    return importRequestSchema.safeParse(JSON.parse(decodeURIComponent(header ?? "")));
  } catch {
    return { success: false } as const;
  }
}

/** Receives a document as the request body, queues it, and answers with the import's id. */
export async function POST(request: Request) {
  const importer = await findImporter(request, "application/octet-stream");
  if (importer instanceof Response) return importer;
  const declared = Number(request.headers.get("content-length"));
  if (!declared || declared > MAX_DOCUMENT_BYTES) return refuse(413, "size");
  const input = readRequest(request.headers.get(IMPORT_HEADER));
  if (!input.success) return refuse(422);
  const bytes = new Uint8Array(await request.arrayBuffer());
  const { claims, storage } = importer;
  return respond(await createImport(getDatabase(), storage, claims, input.data, bytes));
}
