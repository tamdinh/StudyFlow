import "server-only";
import { randomUUID } from "node:crypto";
import {
  withOwnerRights,
  withUserContext,
  type Database,
  type UserTransaction,
} from "@studyflow/database";
import {
  documentImportPages,
  documentImports,
  extractedQuestions,
  importQuestionRereads,
  type PageRegion,
} from "@studyflow/database/schema";
import {
  carryOver,
  extractedQuestionSchema,
  findProblems,
  type ExtractedQuestion,
} from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, eq, gt, gte, isNull, sql } from "drizzle-orm";
import {
  MAX_FOUND_QUESTIONS,
  MAX_REREAD_PHOTO_BYTES,
  MAX_REREADS_PER_DAY,
  type Reread,
  type Rereads,
  type UploadError,
} from "@/lib/import-schemas";
import { questionInputSchema, totalScore, type QuestionInput } from "@/lib/question-schemas";
import { detectDocumentType, mimeTypes } from "@/services/files/document-type";
import type { Storage } from "@/services/files/storage";
import { inputOf, isWithinDailyLimit, levelOf, selectFound, type FoundRow } from ".";

/*
 * One question of an import that is read again, from a part of a page or from a photo, or one that the
 * first reading missed. The worker writes what it read beside the question; only its owner's choice,
 * here, puts it in the question's place.
 */

type Read = typeof importQuestionRereads.$inferSelect;

/**
 * The question as it would be once the new reading is taken over, with what the old one had and the
 * new one lacks. `edited` is null when that is just what was read.
 */
function merged(
  found: FoundRow,
  data: ExtractedQuestion,
  pageNumber: number,
): { input: QuestionInput; edited: QuestionInput | null } {
  const before = inputOf(found);
  const fresh = inputOf({ ...found, data, pageNumber, edited: null });
  const body = carryOver(before.body, fresh.body);
  const score = data.score === null ? before.details.score : fresh.details.score;
  const details = {
    // What the owner chose for this question stays.
    ...(found.edited === null ? fresh.details : before.details),
    score: totalScore(body, score),
  };
  const isAsRead =
    found.edited === null && body === fresh.body && details.score === fresh.details.score;
  const input = questionInputSchema.safeParse({ details, body });
  if (isAsRead || !input.success) return { input: fresh, edited: null };
  return { input: input.data, edited: input.data };
}

/** A row for a question that is not among those of the document yet. */
function rowFor(
  data: ExtractedQuestion,
  pageNumber: number,
  document: Pick<FoundRow, "fileName" | "details" | "importId" | "examId">,
): FoundRow {
  return {
    ...document,
    id: "",
    data,
    edited: null,
    pageNumber,
    region: null,
    confidence: 0,
    warnings: [],
    status: "pending",
    questionId: null,
    position: 0,
  };
}

const documentColumns = {
  fileName: documentImports.fileName,
  details: documentImports.details,
  importId: documentImports.id,
  examId: documentImports.examId,
};

/** Those of an import that wait for the worker or for their owner. */
export function getRereads(db: Database, claims: UserClaims, importId: string): Promise<Rereads> {
  return withUserContext(db, claims, async (tx) => {
    const reads = await tx
      .select()
      .from(importQuestionRereads)
      .where(eq(importQuestionRereads.importId, importId))
      .orderBy(asc(importQuestionRereads.createdAt));
    const rereads: Rereads = { byQuestion: {}, added: null };
    if (reads.length === 0) return rereads;
    const rows = await selectFound(tx).where(eq(extractedQuestions.importId, importId));
    const [document] = await tx
      .select(documentColumns)
      .from(documentImports)
      .where(eq(documentImports.id, importId));
    for (const read of reads) {
      const found = rows.find(({ id }) => id === read.foundId);
      // A question that was decided on meanwhile has no use for it any more.
      if (read.foundId ? found?.status !== "pending" : !document) continue;
      const reread = toReread(read, found, document!);
      if (found) rereads.byQuestion[found.id] = reread;
      else rereads.added = reread;
    }
    return rereads;
  });
}

function toReread(
  { id, status, errorCode, createdAt, data, confidence, warnings, pageNumber }: Read,
  found: FoundRow | undefined,
  document: Parameters<typeof rowFor>[2],
): Reread {
  const reread = { id, status, errorCode, createdAt, result: null };
  if (status !== "ready") return reread;
  const read = extractedQuestionSchema.parse(data);
  const page = pageNumber ?? found?.pageNumber ?? 1;
  const input = found ? merged(found, read, page).input : inputOf(rowFor(read, page, document));
  return {
    ...reread,
    result: {
      number: read.number,
      input,
      confidence: levelOf(confidence ?? 0),
      warnings: warnings ?? [],
      problems: findProblems(input.body),
    },
  };
}

/** A part of a page of the document, or a photo of the question. */
export type RereadSource =
  { page: number; region: PageRegion } | { photo: Uint8Array<ArrayBuffer> };

const sameTarget = (importId: string, foundId: string | null) =>
  and(
    eq(importQuestionRereads.importId, importId),
    foundId ? eq(importQuestionRereads.foundId, foundId) : isNull(importQuestionRereads.foundId),
  );

/** Whether the user may see what the reading is asked about, and it is there to be read. */
async function mayAsk(
  tx: UserTransaction,
  importId: string,
  foundId: string | null,
  source: RereadSource,
): Promise<boolean> {
  const [document] = await tx
    .select({ id: documentImports.id })
    .from(documentImports)
    .where(and(eq(documentImports.id, importId), eq(documentImports.status, "ready")));
  if (!document) return false;
  if (foundId) {
    const [found] = await selectFound(tx).where(
      and(eq(extractedQuestions.id, foundId), eq(extractedQuestions.importId, importId)),
    );
    if (found?.status !== "pending") return false;
  }
  if ("photo" in source) return true;
  const [page] = await tx
    .select({ key: documentImportPages.imageKey })
    .from(documentImportPages)
    .where(
      and(eq(documentImportPages.importId, importId), eq(documentImportPages.number, source.page)),
    );
  // A Word file has no pictures of its pages, so nothing to draw a frame on.
  return Boolean(page?.key);
}

const removeFiles = async (storage: Storage | null, keys: (string | null)[]) => {
  const stored = keys.flatMap((key) => key ?? []);
  const results = await Promise.allSettled(stored.map((key) => storage?.delete(key)));
  const left = stored.filter((_, index) => results[index]?.status === "rejected");
  if (left.length > 0) console.error("Photos of questions remain in storage:", left);
};

/**
 * Queues one question for the worker: `foundId` to read it again, null for one that was missed. An
 * earlier request for the same one is dropped.
 */
export async function requestReread(
  db: Database,
  storage: Storage | null,
  claims: UserClaims,
  importId: string,
  foundId: string | null,
  source: RereadSource,
): Promise<{ id: string } | { error: UploadError }> {
  if (!(await withUserContext(db, claims, (tx) => mayAsk(tx, importId, foundId, source)))) {
    return { error: "notFound" };
  }
  const id = randomUUID();
  let file: { storageKey: string; fileType: "png" | "jpeg" } | undefined;
  if ("photo" in source) {
    if (source.photo.byteLength > MAX_REREAD_PHOTO_BYTES) return { error: "size" };
    const fileType = detectDocumentType(source.photo);
    if (fileType !== "png" && fileType !== "jpeg") return { error: "type" };
    if (!storage) return { error: "storage" };
    file = { storageKey: `document-imports/${claims.sub}/${importId}/reread-${id}`, fileType };
    await storage.put(file.storageKey, source.photo, mimeTypes[fileType]);
  }
  let replaced: (string | null)[] | null = null;
  try {
    // Users have no right to insert, because the worker trusts the storage key.
    replaced = await withOwnerRights(db, claims, async (tx) => {
      // The same lock as for imports, so that parallel requests cannot pass the limit together.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${claims.sub}, 5))`);
      const within = await isWithinDailyLimit(
        tx,
        claims,
        "import_question_rereads",
        MAX_REREADS_PER_DAY,
      );
      if (!within) return null;
      const earlier = await tx
        .delete(importQuestionRereads)
        .where(sameTarget(importId, foundId))
        .returning({ key: importQuestionRereads.storageKey });
      await tx.insert(importQuestionRereads).values({
        id,
        importId,
        ownerId: claims.sub,
        foundId,
        ...("photo" in source ? file : { pageNumber: source.page, region: source.region }),
      });
      return earlier.map(({ key }) => key);
    });
  } finally {
    if (!replaced && file) await removeFiles(storage, [file.storageKey]);
  }
  if (!replaced) return { error: "rereadTooMany" };
  await removeFiles(storage, replaced);
  return { id };
}

/** The import of a request that the user can see, which student mode and a locked account cannot. */
async function visibleImport(db: Database, claims: UserClaims, id: string): Promise<string | null> {
  const [found] = await withUserContext(db, claims, (tx) =>
    tx
      .select({ importId: importQuestionRereads.importId })
      .from(importQuestionRereads)
      .where(eq(importQuestionRereads.id, id)),
  );
  return found?.importId ?? null;
}

const isOwn = (claims: UserClaims, id: string) =>
  and(eq(importQuestionRereads.id, id), eq(importQuestionRereads.ownerId, claims.sub));

/** The question stays as it is. */
export async function discardReread(
  db: Database,
  storage: Storage | null,
  claims: UserClaims,
  id: string,
): Promise<boolean> {
  if (!(await visibleImport(db, claims, id))) return false;
  const deleted = await withOwnerRights(db, claims, (tx) =>
    tx
      .delete(importQuestionRereads)
      .where(isOwn(claims, id))
      .returning({ key: importQuestionRereads.storageKey }),
  );
  await removeFiles(
    storage,
    deleted.map(({ key }) => key),
  );
  return deleted.length > 0;
}

/** Room for a new question after those before it, by its page and its number. */
async function insertMissed(
  tx: UserTransaction,
  ownerId: string,
  read: Read,
  data: ExtractedQuestion,
): Promise<string | null> {
  const rows = await tx
    .select({
      position: extractedQuestions.position,
      number: sql<string | null>`${extractedQuestions.data} ->> 'number'`,
      pageNumber: extractedQuestions.pageNumber,
    })
    .from(extractedQuestions)
    .where(eq(extractedQuestions.importId, read.importId))
    .orderBy(asc(extractedQuestions.position))
    .for("update");
  if (rows.length >= MAX_FOUND_QUESTIONS) return null;
  const wanted = Number.parseInt(data.number ?? "", 10);
  const page = read.pageNumber ?? Infinity;
  const previous = rows.findLast(
    (row) =>
      row.pageNumber <= page &&
      (Number.isNaN(wanted) || Number.parseInt(row.number ?? "", 10) < wanted),
  );
  const following = rows.find((row) => !previous || row.position > previous.position);
  const position = following?.position ?? (previous?.position ?? 0) + 1;
  if (following) {
    // In two steps, so that no two questions have the same position in between.
    const inImport = eq(extractedQuestions.importId, read.importId);
    await tx
      .update(extractedQuestions)
      .set({ position: sql`${extractedQuestions.position} + 1000` })
      .where(and(inImport, gte(extractedQuestions.position, position)));
    await tx
      .update(extractedQuestions)
      .set({ position: sql`${extractedQuestions.position} - 999` })
      .where(and(inImport, gt(extractedQuestions.position, 1000)));
  }
  const [added] = await tx
    .insert(extractedQuestions)
    .values({
      importId: read.importId,
      ownerId,
      position,
      pageNumber: read.pageNumber ?? previous?.pageNumber ?? 1,
      region: read.region,
      data,
      confidence: read.confidence!,
      warnings: read.warnings!,
    })
    .returning({ id: extractedQuestions.id });
  return added!.id;
}

/**
 * Takes over what was read: in place of its question, which still waits for review, or as a new one.
 * Only a person calls this. Null when there is nothing to take over any more.
 */
export async function applyReread(
  db: Database,
  storage: Storage | null,
  claims: UserClaims,
  id: string,
): Promise<{ foundId: string } | null> {
  if (!(await visibleImport(db, claims, id))) return null;
  const done = await withOwnerRights(db, claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${claims.sub}, 5))`);
    const [read] = await tx
      .select()
      .from(importQuestionRereads)
      .where(and(isOwn(claims, id), eq(importQuestionRereads.status, "ready")))
      .for("update");
    if (!read) return null;
    const data = extractedQuestionSchema.parse(read.data);
    let foundId = read.foundId;
    if (foundId) {
      const [found] = await selectFound(tx)
        .where(
          and(
            eq(extractedQuestions.id, foundId),
            eq(extractedQuestions.importId, read.importId),
            eq(extractedQuestions.status, "pending"),
          ),
        )
        .for("update", { of: extractedQuestions });
      if (!found) return null;
      const pageNumber = read.pageNumber ?? found.pageNumber;
      await tx
        .update(extractedQuestions)
        .set({
          data,
          edited: merged(found, data, pageNumber).edited,
          confidence: read.confidence!,
          warnings: read.warnings!,
          pageNumber,
          // A photo says nothing about where the question is in the document.
          region: read.region ?? found.region,
        })
        .where(eq(extractedQuestions.id, foundId));
    } else {
      foundId = await insertMissed(tx, claims.sub, read, data);
      if (!foundId) return null;
    }
    await tx.delete(importQuestionRereads).where(eq(importQuestionRereads.id, id));
    return { foundId, key: read.storageKey };
  });
  if (!done) return null;
  await removeFiles(storage, [done.key]);
  return { foundId: done.foundId };
}
