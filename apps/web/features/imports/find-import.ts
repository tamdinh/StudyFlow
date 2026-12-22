import "server-only";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDatabase } from "@/lib/db";
import { getImport, type Import } from "@/services/imports";

/** The import in a page's address. The same 404 whether it does not exist or is someone else's. */
export async function findImport(claims: UserClaims, importId: string): Promise<Import> {
  const id = z.uuid().safeParse(importId);
  return (id.success && (await getImport(getDatabase(), claims, id.data))) || notFound();
}
