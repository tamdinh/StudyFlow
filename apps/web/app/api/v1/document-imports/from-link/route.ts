import { getDatabase } from "@/lib/db";
import { linkRequestSchema } from "@/lib/import-schemas";
import { findImporter, refuse, respond } from "@/features/imports/import-request";
import { createImportFromLink } from "@/services/imports";

/** Fetches the document behind a link, queues it, and answers with the import's id. */
export async function POST(request: Request) {
  const importer = await findImporter(request, "application/json");
  if (importer instanceof Response) return importer;
  const input = linkRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return refuse(422);
  const { claims, storage } = importer;
  return respond(await createImportFromLink(getDatabase(), storage, claims, input.data));
}
