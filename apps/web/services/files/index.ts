import "server-only";
import { randomUUID } from "node:crypto";
import { withUserContext, type Database } from "@studyflow/database";
import {
  documentImportPages,
  documentImports,
  examAttemptQuestions,
  examAttempts,
  questionAssets,
} from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, arrayContains, eq, or, sql } from "drizzle-orm";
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
  if (asset) return storage.link(asset.storageKey);
  if (!(await isInVisibleAttempt(db, claims, id))) return null;
  const [shared] = await db
    .select({ storageKey: questionAssets.storageKey })
    .from(questionAssets)
    .where(eq(questionAssets.id, id));
  return shared ? storage.link(shared.storageKey) : null;
}

/** A picture of an answer key counts only once the student may see the answers. */
async function isInVisibleAttempt(db: Database, claims: UserClaims, id: string): Promise<boolean> {
  const found = await withUserContext(db, claims, (tx) =>
    tx
      .select({ id: examAttemptQuestions.id })
      .from(examAttemptQuestions)
      .innerJoin(examAttempts, eq(examAttempts.id, examAttemptQuestions.attemptId))
      .where(
        or(
          arrayContains(examAttemptQuestions.contentImageIds, [id]),
          and(
            arrayContains(examAttemptQuestions.answerImageIds, [id]),
            sql`${examAttempts.id} in (select app_private.released_attempt_ids())`,
            sql`(${examAttempts.settings} ->> 'allowReview')::boolean`,
          ),
        ),
      )
      .limit(1),
  );
  return found.length > 0;
}

/** The files of an account that is about to be deleted. The database knows them only until then. */
export async function listStoredFiles(db: Database, claims: UserClaims): Promise<string[]> {
  const keys = await withUserContext(db, claims, async (tx) => [
    ...(await tx.select({ key: questionAssets.storageKey }).from(questionAssets)),
    ...(await tx.select({ key: documentImports.storageKey }).from(documentImports)),
    ...(await tx.select({ key: documentImports.answersStorageKey }).from(documentImports)),
    ...(await tx.select({ key: documentImportPages.imageKey }).from(documentImportPages)),
  ]);
  return keys.flatMap(({ key }) => key ?? []);
}
