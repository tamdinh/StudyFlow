import "server-only";
import { randomUUID } from "node:crypto";
import { withUserContext, type Database } from "@studyflow/database";
import { questionAssets } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq } from "drizzle-orm";
import { MAX_IMAGE_BYTES } from "@/lib/question-image";
import { detectImageType } from "./image-type";
import type { Storage } from "./storage";

/** Stores a picture and returns its id, or null when it is not one that questions can use. */
export async function addQuestionImage(
  db: Database,
  storage: Storage,
  claims: UserClaims,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<string | null> {
  const mimeType = detectImageType(bytes);
  if (!mimeType || bytes.byteLength > MAX_IMAGE_BYTES) return null;
  const id = randomUUID();
  const storageKey = `question-assets/${claims.sub}/${id}`;
  await storage.put(storageKey, bytes, mimeType);
  try {
    await withUserContext(db, claims, (tx) =>
      tx
        .insert(questionAssets)
        .values({ id, ownerId: claims.sub, storageKey, mimeType, byteSize: bytes.byteLength }),
    );
  } catch (error) {
    await storage.delete(storageKey);
    throw error;
  }
  return id;
}

/** A short-lived link, or null when there is no such picture or the user may not see it. */
export async function getQuestionImageLink(
  db: Database,
  storage: Storage,
  claims: UserClaims,
  id: string,
): Promise<string | null> {
  const [asset] = await withUserContext(db, claims, (tx) =>
    tx
      .select({ storageKey: questionAssets.storageKey })
      .from(questionAssets)
      .where(eq(questionAssets.id, id)),
  );
  return asset ? storage.link(asset.storageKey) : null;
}

/** The files of an account that is about to be deleted. The database knows them only until then. */
export async function listStoredFiles(db: Database, claims: UserClaims): Promise<string[]> {
  const rows = await withUserContext(db, claims, (tx) =>
    tx.select({ storageKey: questionAssets.storageKey }).from(questionAssets),
  );
  return rows.map(({ storageKey }) => storageKey);
}
