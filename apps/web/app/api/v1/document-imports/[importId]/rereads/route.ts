import { z } from "zod";
import { findImporter, refuse, respond } from "@/features/imports/import-request";
import { getDatabase } from "@/lib/db";
import { FOUND_ID_HEADER, MAX_REREAD_PHOTO_BYTES } from "@/lib/import-schemas";
import { requestReread } from "@/services/imports/rereads";

type Context = RouteContext<"/api/v1/document-imports/[importId]/rereads">;

/** Receives a photo of one question as the request body, and queues it. */
export async function POST(request: Request, { params }: Context) {
  const importer = await findImporter(request, "application/octet-stream");
  if (importer instanceof Response) return importer;
  const declared = Number(request.headers.get("content-length"));
  if (!declared || declared > MAX_REREAD_PHOTO_BYTES) return refuse(413, "size");
  const importId = z.uuid().safeParse((await params).importId);
  const foundId = z.uuid().nullable().safeParse(request.headers.get(FOUND_ID_HEADER));
  if (!importId.success || !foundId.success) return refuse(404, "notFound");
  const photo = new Uint8Array(await request.arrayBuffer());
  const { claims, storage } = importer;
  return respond(
    await requestReread(getDatabase(), storage, claims, importId.data, foundId.data, { photo }),
  );
}
