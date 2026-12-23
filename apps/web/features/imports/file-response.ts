import "server-only";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { detectImageType } from "@/services/files/image-type";
import { getStorage } from "@/services/files/storage";
import { getImportFileLink, readImportPage } from "@/services/imports";

/** Sends the browser to a short-lived link to a file of an import, if the user may see it. */
export async function redirectToImportFile(importId: string, page?: string): Promise<Response> {
  const id = z.uuid().safeParse(importId);
  const number = z.coerce.number().int().min(1).max(1000).optional().safeParse(page);
  const user = await getCurrentUser();
  const storage = getStorage();
  const link =
    id.success && number.success && user && storage
      ? await getImportFileLink(getDatabase(), storage, user.claims, id.data, number.data)
      : null;
  if (!link) return new Response(null, { status: 404 });
  return new Response(null, {
    status: 302,
    // Shorter than the link lasts, and only in this person's browser.
    headers: { Location: link, "Cache-Control": "private, max-age=240" },
  });
}

export async function readImportPageFile(importId: string, page: string): Promise<Response> {
  const id = z.uuid().safeParse(importId);
  const number = z.coerce.number().int().min(1).max(1000).safeParse(page);
  const user = await getCurrentUser();
  const storage = getStorage();
  const bytes =
    id.success && number.success && user && storage
      ? await readImportPage(getDatabase(), storage, user.claims, id.data, number.data)
      : null;
  const type = bytes && detectImageType(bytes);
  if (!bytes || !type) return new Response(null, { status: 404 });
  return new Response(bytes, {
    headers: { "Content-Type": type, "Cache-Control": "private, max-age=240" },
  });
}
